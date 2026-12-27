"""Bank scoring pass — CLIP ViT-L/14 aesthetic + NSFW classifier + style
embeddings, run in the DEDICATED "bank scoring" ML interpreter (torch/open_clip/
transformers are not in the Flask venv). Same subprocess family as
face_embed_infer.py; CUDA when available, else CPU.

CLIP scores and optional Kaloscope style embeddings share one pass. A mixed dump can be triaged by
"nice vs ugly", "SFW vs NSFW" and "grouped by visual style" from a single pass:

  * aesthetic — the LAION improved-aesthetic MLP head on the (L2-normed) CLIP
    ViT-L/14 image embedding → ~1..10 (higher = nicer). The head weights download
    once from the public LAION repo and cache under `models_root` (or the HF cache).
  * nsfw      — Marqo/nsfw-image-detection-384 (a small self-contained timm/
    transformers classifier) → P(NSFW) in 0..1. A SEPARATE tiny model load, kept in
    the same subprocess so the pass stays one queued job.
  * style     — Kaloscope spherical k-means, or CLIP threshold/k-means
    for legacy requests, explicit CLIP selection and fallback.

Protocol (same shape as face_embed_infer.py):
  stdin  : {"images": [abs paths], "models_root": path|null,
            "cache": abs path to a .npz|null, "style_threshold": 0.6,
            "style_kmeans_k": 0, "rescore": false}
  stdout : ONE JSON line {"ok": bool,
            "results": {path: {state, aesthetic?, nsfw?}},
            "clusters": {path: int}|null, "computed": int, "reused": int,
            "error"?: str}
  stderr : "[score] i/N <state>" progress lines the parent streams to the UI, and
           "[phase] <sentence>" lines for the steps that have no per-image
           counter (cache write, style grouping) — the parent shows those
           verbatim instead of leaving a full bar and a stale count behind.

Each of the three heads degrades independently: if the aesthetic weights can't be
fetched the pass still returns nsfw + style (aesthetic omitted), and vice-versa —
a broken single head never sinks the whole pass. Embeddings + scores are cached in
the .npz and written at most every CACHE_SAVE_SECONDS (and at least CACHE_EVERY
images apart), so killing the pass mid-way loses at most that slice.

RESUMING is what the cache is for, and it has two halves:
  * a successfully cached path (and unchanged on disk) is never embedded again — that
    is the cheap half, and it is why the payload stays the WHOLE bank instead of
    "the unscored rows". The clustering below needs every embedding, so shrinking
    the payload would not save inference, it would only make the style partition
    wrong. Failed entries are retried on the next run;
  * a path cached while a head was DOWN carries a hole (aesthetic or nsfw None)
    and state 'ok'. Those used to be cached forever: the entry existed, so the
    image was skipped, so the missing score never came back — a permanent gap
    from a transient download failure. They are now retried whenever the head
    that was missing is available again, and only then (a head that is still
    down leaves them exactly as they are, so no run ever churns).

``rescore: true`` ignores the cache entirely — the explicit "recompute everything"
lane (new model, thresholds you no longer trust). The normal pass never does this.

Style clustering is NOT near-instant: measured 7.6 s over 5 000 images and 181 s
over 23 000 (n² cosine + a Python pass over every pair above the threshold). It is
therefore skipped on the cancel path — a stopped pass has 15 s to answer before the
parent kills it, and spending three minutes there would throw away the scores it
was trying to save."""
from __future__ import annotations
import hashlib
import io
import json
import os
import sys
import time
from collections import deque
from concurrent.futures import ThreadPoolExecutor
# A ._pth-pinned interpreter (ComfyUI portable's python_embeded) does not put
# this script's directory on sys.path — restore it or the import below dies
# there. See _harness.py for the whole story.
_HERE = os.path.dirname(os.path.abspath(__file__))
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)
from _harness import _cancel_requested, _log, _write_count
from clip_local_weights import MODEL_NAME, resolve_clip_checkpoint
from local_hub_cache import cached_snapshots, hub_repo_dirs, main_snapshot
from model_memo import memo
from score_pipeline import native_thread_limits, predict_adaptive, score_plan
from pass_resources import CACHE_SAVE_SECONDS

CACHE_EVERY = 50
# The shared interval also limits how often the whole cache is rewritten.
# JPEGs decode at a reduced DCT scale no smaller than this per side. Both
# models see 384 px at most; measured on 120 large JPEGs of a real bank, CLIP
# cosine to the full decode was 1.0000 median, 0.9956 at the 1st percentile,
# and no NSFW call flipped (at 448 px one did — hence 768).
JPEG_DRAFT_SIDE = 768

# LAION improved-aesthetic-predictor (the canonical 7-layer MLP over a
# L2-normalized CLIP ViT-L/14 image embedding). Public, ~13 MB, downloaded once.
_AESTHETIC_URL = ('https://github.com/christophschuhmann/improved-aesthetic-predictor/'
                  'raw/main/sac+logos+ava1-l14-linearMSE.pth')
_AESTHETIC_FILE = 'sac+logos+ava1-l14-linearMSE.pth'
# The `l14` in that filename is ViT-L/14 AS OPENAI RELEASED IT, not a family:
# the MLP was fitted on that one embedding space. Any other 768-d CLIP feeds it
# without error and yields a plausible, meaningless score — so the pair lives
# here, beside the checkpoint that requires it, and
# tests/test_clip_text_model_contract.py fails if the scoring pass drifts off it.
_AESTHETIC_EXPECTS = ('ViT-L-14', 'openai')
_NSFW_MODEL = 'Marqo/nsfw-image-detection-384'


sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import import_report  # noqa: E402
from bank_image_guard import read_validated_bank_image  # noqa: E402
import npz_atomic  # noqa: E402

# Library banners belong on the progress channel, not the result one: a bare
# print() from a dependency used to land on stdout ahead of the JSON line and
# cost a completed pass its results. _OUT is the REAL stdout; sys.stdout now
# points at stderr, so anything a library prints is progress output.
from infer_io import claim_result_stream  # noqa: E402
_OUT = claim_result_stream(__name__)


def _phase(sentence):
    """Announce a step that has NO per-image counter, in words the UI shows as-is.

    The parent forwards any ``[phase] …`` line straight into the job's detail and
    clears the counter with it (see _PHASE_RE in image_bank_service). So this
    sentence is user-facing English, and it states what a Stop would cost RIGHT
    HERE when that differs from the rest of the pass — the whole point being that
    the Stop button stays offered through steps where it destroys different
    things."""
    _log(f'[phase] {sentence}')


def _file_sig(path):
    """A cheap identity signature for a file — size + mtime (ns). A cached entry
    whose signature no longer matches the file on disk is STALE (the image was
    edited/replaced at the same path) and must be re-scored, so a stale embedding
    never lingers behind a semantic near-duplicate group. '' when the file is
    unreachable (leaves the entry as-is rather than churning it every run)."""
    try:
        st = os.stat(path)
        return f'{st.st_size}:{st.st_mtime_ns}'
    except OSError:
        return ''


def _file_hash(path):
    """Raw SHA-256 of the live path, or ``b''`` when it cannot be read."""
    try:
        before = _file_sig(path)
        if not before:
            return b''
        digest = hashlib.sha256()
        with open(path, 'rb') as fh:
            while True:
                chunk = fh.read(1024 * 1024)
                if not chunk:
                    break
                digest.update(chunk)
        return digest.digest() if _file_sig(path) == before else b''
    except OSError:
        return b''


# --- caching (parallel-array .npz, same idea as the face cache) ----------------
# Cache tuple: (state, aesthetic|None, nsfw|None, emb, sig, sha256). ``sig`` is
# the cheap runtime invalidator; the raw 32-byte digest is transfer authority.
def _load_cache(path):
    import numpy as np
    out = {}
    if not path or not os.path.isfile(path):
        return out
    try:
        with np.load(path, allow_pickle=False) as z:
            paths, states = z['paths'], z['states']
            aes, nsfw, embs = z['aes'], z['nsfw'], z['embs']
            # 'sigs' is additive — a cache written before signatures shipped has
            # none, so those entries carry an empty sig (never treated as stale).
            sigs = z['sigs'] if 'sigs' in z.files else [''] * len(paths)
            hashes = z['hashes'] if 'hashes' in z.files else None
            if (hashes is not None
                    and (hashes.shape != (len(paths), 32)
                         or hashes.dtype != np.dtype('uint8'))):
                raise ValueError('invalid cache hash shape')
        for i, p in enumerate(paths):
            a = float(aes[i])
            n = float(nsfw[i])
            digest = hashes[i].tobytes() \
                if hashes is not None else b''
            if digest == b'\0' * 32:
                digest = b''
            out[str(p)] = (str(states[i]),
                           None if a != a else a,      # NaN sentinel = "not scored"
                           None if n != n else n,
                           embs[i], str(sigs[i]), digest)
    except Exception as e:  # noqa: BLE001 — a corrupt cache = recompute, never fatal
        _log(f'[score] cache unreadable, recomputing: {e}')
        return {}
    return out


def _cache_sig(entry):
    """The signature of a cache tuple, tolerant of a legacy 4-tuple (no sig)."""
    return entry[4] if len(entry) > 4 else ''


def _cache_hash(entry):
    value = entry[5] if len(entry) > 5 else b''
    return value if isinstance(value, bytes) and len(value) == 32 else b''


def _is_stale(path, entry):
    """True when the file at ``path`` differs from what the cache recorded — a
    same-path edit. An empty stored/current sig (unreadable then or now) is never
    called stale, so we never thrash a file we cannot stat."""
    stored = _cache_sig(entry)
    digest = _cache_hash(entry)
    # A legacy entry remains readable, but a deliberate Score pass re-computes
    # it once so every result written back can carry cryptographic byte
    # authority.  Stat equality alone cannot distinguish a same-size/mtime edit.
    if not stored or not digest:
        return True
    current = _file_sig(path)
    return not current or current != stored or _file_hash(path) != digest


def _save_cache(path, cache):
    import numpy as np
    if not path:
        return
    if not cache:
        try:
            os.remove(path)
        except FileNotFoundError:
            pass
        return
    paths = list(cache)
    nan = float('nan')
    npz_atomic.save_npz_atomic(path, dict(
        paths=np.array(paths),
        states=np.array([cache[p][0] for p in paths]),
        aes=np.array([nan if cache[p][1] is None else cache[p][1] for p in paths],
                     dtype='float32'),
        nsfw=np.array([nan if cache[p][2] is None else cache[p][2] for p in paths],
                      dtype='float32'),
        embs=np.stack([cache[p][3] for p in paths]).astype('float32'),
        sigs=np.array([_cache_sig(cache[p]) for p in paths]),
        hashes=np.frombuffer(b''.join(
            _cache_hash(cache[p]) or (b'\0' * 32) for p in paths),
            dtype='uint8').reshape(len(paths), 32)))


def _flush_cache(path, cache):
    """Save, and NEVER let a held cache file kill the pass.

    Losing this write costs a re-score; dying here costs the whole run. The
    finished archive stays on disk under its temporary name and the next pass
    salvages it (``_salvage_cache``), so the honest thing is to tell the user
    what happened and keep going."""
    try:
        _save_cache(path, cache)
    except npz_atomic.NpzReplaceLocked as error:
        _phase(str(error))


def _salvage_cache(path):
    """Promote a temporary left by an interrupted run, if it reads back clean.

    ``_load_cache`` is the validator on purpose: it is exactly the parsing a real
    read applies, and it touches every array, so a file truncated by a kill
    mid-write fails it instead of being promoted."""
    if not path:
        return
    npz_atomic.salvage_orphan_tmp(path, lambda p: len(_load_cache(p)), _log)


def _prepare(path, preprocess, nsfw_proc):
    """The CPU half of scoring one image, run on a worker thread.

    Never raises: the loop that consumes this decides what a failure means, so
    it gets the failure back as data together with the signature it needs to
    tell "broken file" from "file replaced under us". An NSFW preprocessing
    failure is a HEAD failure (the image still gets its embedding), so it
    travels separately from the image error."""
    from PIL import Image
    out = {'sig': '', 'hash': b'', 'changed': False, 'error': None,
           'clip': None, 'nsfw': None, 'nsfw_error': None}
    try:
        # The bytes were validated from the open descriptor immediately before
        # this decode.  Never re-open the mutable Bank path.
        out['sig'] = _file_sig(path)
        payload = read_validated_bank_image(path)
        out['hash'] = hashlib.sha256(payload).digest()
        if not out['sig'] or _file_sig(path) != out['sig']:
            out['changed'] = True
            raise RuntimeError('image changed while it was read')
        with Image.open(io.BytesIO(payload)) as im:
            if im.format == 'JPEG':
                im.draft('RGB', (JPEG_DRAFT_SIDE, JPEG_DRAFT_SIDE))
            im = im.convert('RGB')
            out['clip'] = preprocess(im)
            if nsfw_proc is not None:
                try:
                    out['nsfw'] = nsfw_proc(images=im, return_tensors='pt')
                except Exception as e:  # noqa: BLE001 — a head failure, not the image's
                    out['nsfw_error'] = e
    except Exception as e:  # noqa: BLE001 — handed to the loop, see above
        out['error'] = e
    return out


# --- style clustering (union-find over cosine, testable without torch) ---------
def _cluster_style(order, cache, threshold, should_stop=None):
    """{path: 1-based style-cluster id} over the embeddings of the SCORED images of
    ``order`` (state 'ok' and a non-zero embedding). Biggest cluster first; a style
    seen once is still a cluster of one — same contract as the face clustering.

    ``should_stop`` is polled between blocks and makes this return None: the ids are
    a PARTITION of the bank, so a half-finished one is not "some clusters", it is a
    wrong answer. None means "write nothing", which leaves the previous partition
    intact. It matters because this is the slow tail of the pass (181 s over 23 000
    images), so a Stop very often lands right here."""
    import numpy as np
    usable = [p for p in order
              if p in cache and cache[p][0] == 'ok' and cache[p][3] is not None
              and float(np.abs(cache[p][3]).sum()) > 0]
    if not usable:
        return {}
    E = np.stack([cache[p][3] for p in usable]).astype('float32')
    E /= (np.linalg.norm(E, axis=1, keepdims=True) + 1e-8)
    n = len(usable)
    parent = list(range(n))
    components = n

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    def union(a, b):
        nonlocal components
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra
            components -= 1

    chunk = 512
    for i0 in range(0, n, chunk):
        if should_stop is not None and should_stop():
            return None
        if components == 1:
            break
        sims = E[i0:i0 + chunk] @ E.T
        # Visit exactly the original upper-triangle edges in row-major order.
        # A dense block formerly allocated an N-by-2 array for every match,
        # including self/lower-triangle edges that were immediately discarded.
        for offset, similarities in enumerate(sims):
            if should_stop is not None and should_stop():
                return None
            a = i0 + offset
            for b in np.flatnonzero(similarities[a + 1:] >= threshold):
                union(a, int(b) + a + 1)
                if components == 1:
                    break
            if components == 1:
                break
    groups = {}
    for i in range(n):
        groups.setdefault(find(i), []).append(i)
    return _number_groups(usable, groups.values())


def _number_groups(usable, groups):
    """{path: 1-based id}, biggest group first — the one numbering both style
    methods hand back."""
    ordered = sorted(groups, key=lambda m: (-len(m), m[0]))
    out = {}
    for cid, members in enumerate(ordered, start=1):
        for i in members:
            out[usable[i]] = cid
    return out


def _kmeans_style(order, cache, k, should_stop=None, iters=50, seed=0):
    """Same contract as ``_cluster_style``, but spherical k-means into ``k``
    groups instead of union-find over a threshold.

    Union-find is transitive: on a bank of near-neighbours a chain of similar
    pairs merges everything into one group (measured: 25 056 of 25 058 at 0.6).
    k-means has no chains — every image joins the centroid it is closest to — so
    the bank always splits into k groups of mutually similar images. Seeded
    k-means++ keeps the partition reproducible across runs over the same cache."""
    import numpy as np
    usable = [p for p in order
              if p in cache and cache[p][0] == 'ok' and cache[p][3] is not None
              and float(np.abs(cache[p][3]).sum()) > 0]
    if not usable:
        return {}
    E = np.stack([cache[p][3] for p in usable]).astype('float32')
    E /= (np.linalg.norm(E, axis=1, keepdims=True) + 1e-8)
    n = len(usable)
    k = max(1, min(int(k), n))
    rng = np.random.default_rng(seed)
    # k-means++ on cosine distance (1 - sim), so seeds start spread over styles.
    C = np.empty((k, E.shape[1]), dtype='float32')
    C[0] = E[rng.integers(n)]
    dist = np.clip(1.0 - E @ C[0], 0.0, None)
    for j in range(1, k):
        if should_stop is not None and should_stop():
            return None
        total = float(dist.sum())
        pick = (rng.choice(n, p=dist / total) if total > 0
                else int(rng.integers(n)))
        C[j] = E[pick]
        dist = np.minimum(dist, np.clip(1.0 - E @ C[j], 0.0, None))
    labels = None
    for _ in range(iters):
        if should_stop is not None and should_stop():
            return None
        sims = E @ C.T
        new = sims.argmax(axis=1)
        if labels is not None and np.array_equal(new, labels):
            break
        labels = new
        best = sims[np.arange(n), labels]
        for j in range(k):
            members = labels == j
            if members.any():
                c = E[members].sum(axis=0)
            else:
                # An empty centroid restarts on the image worst served by its own.
                far = int(best.argmin())
                c = E[far]
                best[far] = 1.0
            C[j] = c / (np.linalg.norm(c) + 1e-8)
    groups = {}
    for i, j in enumerate(labels.tolist()):
        groups.setdefault(j, []).append(i)
    return _number_groups(usable, groups.values())


# --- model heads ---------------------------------------------------------------
def _aesthetic_mlp():
    """The improved-aesthetic-predictor MLP (768→1) as an nn.Module."""
    import torch.nn as nn

    class _MLP(nn.Module):
        def __init__(self):
            super().__init__()
            self.layers = nn.Sequential(
                nn.Linear(768, 1024), nn.Dropout(0.2),
                nn.Linear(1024, 128), nn.Dropout(0.2),
                nn.Linear(128, 64), nn.Dropout(0.1),
                nn.Linear(64, 16), nn.Linear(16, 1))

        def forward(self, x):
            return self.layers(x)

    return _MLP()


def _load_aesthetic_head(models_root, device):
    """(module, ok, reason). Downloads the LAION head weights once (cached under
    models_root or the default HF hub cache), returns (None, False, why) on any
    failure so the pass still yields nsfw + style. `why` is a one-line
    "<ExcType>: <message>" the parent puts in front of the user: this fetch is the
    first network call of a pass, so on a machine with no egress it is also the
    reason every score comes back empty — and "unavailable" alone left the user
    with a completed pass, no scores, and nothing to act on."""
    import torch
    try:
        cache_dir = os.path.join(models_root or _default_cache(), 'bank_scoring')
        os.makedirs(cache_dir, exist_ok=True)
        dest = os.path.join(cache_dir, _AESTHETIC_FILE)
        if not os.path.isfile(dest):
            _log('[score] fetching aesthetic head weights (once)')
            import urllib.request
            urllib.request.urlretrieve(_AESTHETIC_URL, dest + '.part')
            os.replace(dest + '.part', dest)
        head = _aesthetic_mlp()
        # weights_only: the head is a plain tensor state_dict — never unpickle
        # arbitrary objects from a downloaded file.
        state = torch.load(dest, map_location='cpu', weights_only=True)
        head.load_state_dict(state)
        head.to(device).eval()
        return head, True, None
    except Exception as e:  # noqa: BLE001
        reason = _reason(e)
        _log(f'[score] aesthetic head unavailable ({reason}) — '
             'aesthetic scores skipped')
        return None, False, reason


def _reason(exc) -> str:
    """One short "<ExcType>: <message>" line, safe to show in the UI. Trimmed
    because some hub/urllib errors carry a multi-line body with a URL and a
    traceback hint, and this ends up inside a one-line activity sentence."""
    msg = ' '.join(str(exc).split())
    if len(msg) > 160:
        msg = msg[:157] + '…'
    return f'{type(exc).__name__}: {msg}' if msg else type(exc).__name__


def _has_nsfw_files(snapshot):
    # Real Marqo snapshots are a timm layout: config.json + weights, no
    # preprocessor_config.json (huggingface_hub even records that file as
    # missing under .no_exist).
    try:
        return ((snapshot / 'config.json').is_file()
                and any((snapshot / name).is_file()
                        for name in ('model.safetensors', 'pytorch_model.bin')))
    except OSError:
        return False


def _resolve_nsfw_hub_cache():
    """Hub cache directory that already has the Marqo snapshot, if any."""
    repo_name = 'models--' + _NSFW_MODEL.replace('/', '--')
    for repo in hub_repo_dirs(repo_name):
        preferred = main_snapshot(repo)
        snapshots = [preferred] if preferred is not None else []
        snapshots.extend(snapshot for snapshot in cached_snapshots(repo)
                         if snapshot != preferred)
        if any(_has_nsfw_files(snapshot) for snapshot in snapshots if snapshot is not None):
            return str(repo.parent)
    raise FileNotFoundError(f'No local {_NSFW_MODEL} snapshot has the model files. '
                            'Inference is offline.')


def _load_nsfw(device):
    """((model, processor, nsfw_index), ok, reason). Marqo NSFW classifier;
    degrades to (None, False, why) so a missing snapshot or load failure only drops the nsfw
    column — while still saying why (see _load_aesthetic_head)."""
    try:
        cache_dir = _resolve_nsfw_hub_cache()
        from transformers import AutoImageProcessor, AutoModelForImageClassification
        proc = AutoImageProcessor.from_pretrained(
            _NSFW_MODEL, cache_dir=cache_dir, local_files_only=True)
        model = AutoModelForImageClassification.from_pretrained(
            _NSFW_MODEL, cache_dir=cache_dir, local_files_only=True)
        model.to(device).eval()
        # Find the NSFW label index robustly (id2label wording varies by revision).
        id2label = getattr(model.config, 'id2label', {}) or {}
        nsfw_idx = 0
        for idx, label in id2label.items():
            if 'nsfw' in str(label).lower():
                nsfw_idx = int(idx)
                break
        return (model, proc, nsfw_idx), True, None
    except Exception as e:  # noqa: BLE001
        reason = _reason(e)
        _log(f'[score] NSFW model unavailable ({reason}) — nsfw scores skipped')
        return None, False, reason


def _default_cache():
    from pathlib import Path
    return str(Path.home() / '.cache' / 'lds')


def _results_from_cache(images, cache, cached_only=False):
    """{path: {state, aesthetic?, nsfw?}} for the parent's write-back.

    ``cached_only`` drops the paths this run never reached — the cancel payload
    must describe the work that was PAID for and nothing else, so the parent can
    write it without blanking rows it knows nothing about."""
    out = {}
    for p in images:
        entry = cache.get(p)
        if entry is None:
            if cached_only:
                continue
            entry = ('error', None, None, None, '')
        digest = _cache_hash(entry)
        row = {'state': str(entry[0]),
               'fingerprint': digest.hex() if digest else None}
        if entry[1] is not None:
            row['aesthetic'] = float(entry[1])
        if entry[2] is not None:
            row['nsfw'] = float(entry[2])
        out[p] = row
    return out


def _incomplete(cache, path):
    """True when the cached entry scored fine but is MISSING a head's value — the
    signature of an image embedded while that head could not be downloaded."""
    entry = cache.get(path)
    return bool(entry) and entry[0] == 'ok' and (entry[1] is None or entry[2] is None)


KALOSCOPE_CACHE = 'kaloscope_cache.npz'


def _style_count(n, requested):
    return requested or min(40, max(4, round(n ** .5)))


def _valid_style(entry):
    import numpy as np
    return (entry is not None and entry[0] == 'ok' and entry[3].shape == (256,)
            and np.isfinite(entry[3]).all() and entry[3].any())


def _score_cache(path, images, peer):
    cache = _load_cache(path)
    if peer:
        # The hub verified these entries before shipping. Only missing images
        # have a downloaded path instead of their artifact name.
        return {p: cache[os.path.basename(p)] for p in images if os.path.basename(p) in cache}
    return cache


def _kaloscope_groups(images, clip, cache_path, root, count, stop, rescore, peer):
    import kaloscope
    path = os.path.join(os.path.dirname(cache_path), KALOSCOPE_CACHE)
    _salvage_cache(path)
    cache = {} if rescore else _score_cache(path, images, peer)
    order = [p for p in images if p in clip and clip[p][0] == 'ok']
    # Score has already checked the live signatures and hashes for these rows.
    todo = [p for p in order if not _valid_style(cache.get(p))
            or cache[p][4:] != clip[p][4:]]
    if todo and not stop():
        _phase(f'Loading Kaloscope · {len(todo)} images')
        prepare, embed = memo(('kaloscope', root), lambda: kaloscope.load(root))

        def decode(p):
            payload = read_validated_bank_image(p)
            if hashlib.sha256(payload).digest() != _cache_hash(clip[p]):
                raise ValueError('Image changed during scoring')
            return prepare(payload)

        batch_size = 8
        pool = ThreadPoolExecutor(max_workers=batch_size)
        pending = deque()
        dirty = False
        last = time.monotonic()
        try:
            for start in range(0, len(todo), batch_size):
                if stop():
                    return None
                batch = todo[start:start + batch_size]
                # Queue one batch ahead and consume futures in image order.
                for p in todo[start + len(pending):start + 2 * batch_size]:
                    pending.append(pool.submit(decode, p))
                prepared = [pending.popleft().result() for _ in batch]
                for p, vector in zip(batch, embed(prepared), strict=True):
                    entry = ('ok', None, None, vector, _cache_sig(clip[p]), _cache_hash(clip[p]))
                    if not _valid_style(entry):
                        raise ValueError('Invalid Kaloscope embedding')
                    cache[p] = entry
                    dirty = True
                _phase(f'Kaloscope · {start + len(batch)}/{len(todo)}')
                if time.monotonic() - last >= CACHE_SAVE_SECONDS:
                    _flush_cache(path, cache)
                    last = time.monotonic()
                    dirty = False
        finally:
            pool.shutdown(cancel_futures=True)
            if dirty:
                _flush_cache(path, cache)
    if stop():
        return None
    return _kmeans_style(order, cache, _style_count(len(order), count), stop)


def _main() -> int:
    raw = sys.stdin.read()
    try:
        req = json.loads(raw) if raw.strip() else {}
    except json.JSONDecodeError as e:
        print(json.dumps({'ok': False, 'results': {}, 'clusters': {},
                          'error': f'bad json: {e}'}), file=_OUT)
        return 1
    images = [str(p) for p in (req.get('images') or [])]
    if not images:
        print(json.dumps({'ok': False, 'results': {}, 'clusters': {},
                          'error': 'no images'}), file=_OUT)
        return 1
    models_root = req.get('models_root') or None
    cache_path = req.get('cache') or None
    cancel_file = req.get('cancel_file') or None
    style_threshold = float(req.get('style_threshold') or 0.6)
    # > 0 → k-means into this many style groups instead of the threshold.
    style_kmeans_k = int(req.get('style_kmeans_k') or 0)
    # The explicit "recompute everything" lane. Never the normal pass: the normal
    # pass resumes, and a button that silently ignored the cache would make every
    # relaunch cost the full bank again.
    rescore = bool(req.get('rescore'))

    # Before anything else: a previous run may have finished a cache write and
    # then lost the rename to a file lock (or been killed mid-flush). That work
    # is paid GPU time sitting in a temporary; claim it before deciding what is
    # left to do. Done even on the rescore lane, which is also where leftover
    # temporaries get swept instead of accumulating forever.
    _salvage_cache(cache_path)
    peer = bool(req.get('style_cache'))
    cache = {} if rescore else _score_cache(cache_path, images, peer)
    # A cached error is a failed attempt, not completed work. Retrying it must
    # not require throwing away the successful embeddings from the same run.
    todo = [p for p in images if p not in cache or cache[p][0] != 'ok'
            or (not peer and _is_stale(p, cache[p]))]
    todo_set = set(todo)
    # Cached entries with a hole a head could not fill last time. Whether they are
    # really worth re-running depends on which heads load THIS time, so the list is
    # only a candidate list here (see ``retry`` below).
    holed = [p for p in images if p not in todo_set and _incomplete(cache, p)]
    reused = len(images) - len(todo)
    _write_count(cache_path, reused)
    _log(f'[score] {len(images)} image(s), {reused} cached')

    computed = fresh = 0
    # Why a head produced nothing, per head. Empty when every head loaded — and
    # when no work ran at all, since heads are only loaded for real work.
    head_errors = {}
    image_errors = []
    runtime = None
    if todo or holed:
        try:
            import torch
            device = 'cuda' if torch.cuda.is_available() else 'cpu'
            runtime = score_plan(os.cpu_count(), device == 'cuda')
            runtime['torch_threads'] = min(runtime['torch_threads'], int(os.environ['OMP_NUM_THREADS']))
            torch.set_num_threads(runtime['torch_threads'])
            try:
                torch.set_num_interop_threads(1)
            except RuntimeError:
                pass   # a resident worker already set it on an earlier request
            import numpy as np  # noqa: F401
            import open_clip
            from PIL import Image  # noqa: F401 — fail fast here, not once per image
        except Exception as e:  # noqa: BLE001 — clean JSON, never a mute traceback
            print(json.dumps({'ok': False, 'results': {}, 'clusters': {},
                              'error': import_report.import_failure(e)}), file=_OUT)
            return 1
        # Heads BEFORE CLIP, on purpose: whether a holed entry is worth re-running
        # is exactly "did the head that was missing come back?", and the answer
        # decides whether the ~1 GB CLIP load is needed at all. Loading CLIP first
        # would charge that load to every relaunch of a bank whose head is
        # permanently unavailable, for zero work.
        aes_head, aes_ok, aes_why = memo(
            ('aesthetic', models_root, device),
            lambda: _load_aesthetic_head(models_root, device), keep=lambda r: r[1])
        nsfw_bundle, nsfw_ok, nsfw_why = memo(
            ('nsfw', device), lambda: _load_nsfw(device), keep=lambda r: r[1])
        head_errors = {k: v for k, v in (('aesthetic', aes_why),
                                         ('nsfw', nsfw_why)) if v}
        retry = [p for p in holed
                 if (aes_ok and cache[p][1] is None)
                 or (nsfw_ok and cache[p][2] is None)]
        retry_set = set(retry)
        work = todo + retry
        if retry:
            _log(f'[score] {len(retry)} cached image(s) missing a head that is '
                 f'available again — re-scoring those too')
        if not work:
            _log('[score] nothing to compute — every image is cached and complete')
    else:
        work = []

    if work:
        def _load_clip():
            model, _, transform = open_clip.create_model_and_transforms(
                MODEL_NAME, pretrained=resolve_clip_checkpoint(models_root))
            model.to(device).eval()
            return model, transform

        try:
            clip_model, preprocess = memo(('clip', models_root, device), _load_clip)
        except Exception as e:  # noqa: BLE001
            print(json.dumps({'ok': False, 'results': {}, 'clusters': {},
                              'error': f'CLIP load failed: {type(e).__name__}: {e}'}), file=_OUT)
            return 1
        zero = np.zeros(768, dtype='float32')
        done_since_save = 0
        last_save = time.monotonic()
        if _cancel_requested(cancel_file):   # cancelled during the model load
            _write_count(cache_path, reused)
            payload = {'ok': True, 'cancelled': True,
                      'cached': reused, 'remaining': len(images) - reused,
                      'computed': 0, 'reused': reused,
                      'results': _results_from_cache(images, cache, True),
                      'clusters': None}
            print(json.dumps(payload), file=_OUT)
            return 0
        if device == 'cuda':
            try:
                free_bytes, _ = torch.cuda.mem_get_info()
                runtime['batch_size'] = score_plan(os.cpu_count(), True, free_bytes)['batch_size']
            except RuntimeError:
                _log('[phase] CUDA memory reading unavailable; scoring with batch 1')
        _phase(f"scoring on {device.upper()}: batch {runtime['batch_size']}, "
               f"{runtime['prepare_workers']} preparation worker(s), "
               f"{runtime['torch_threads']} CPU thread(s) per Torch operation")
        # Keep decoding ahead of inference without multiplying Torch's native
        # thread pool by every preparation worker. Publish in input order, and
        # finish the current prepared batch before honoring Stop.
        nsfw_proc = nsfw_bundle[1] if nsfw_ok else None
        pool = ThreadPoolExecutor(max_workers=runtime['prepare_workers'])
        pending = deque()
        prepared = deque()
        queue = iter(work)

        def _fill():
            while len(pending) < runtime['prefetch']:
                nxt = next(queue, None)
                if nxt is None:
                    return
                pending.append((nxt, pool.submit(_prepare, nxt, preprocess, nsfw_proc)))

        try:
            _fill()
            i = 0
            while pending or prepared:
                if not prepared:
                    entries = []
                    for _ in range(min(runtime['batch_size'], len(pending))):
                        p, future = pending.popleft()
                        entries.append((p, future.result()))
                        _fill()
                    predictions = (predict_adaptive(
                        entries, runtime, torch, clip_model, aes_head if aes_ok else None,
                        nsfw_bundle if nsfw_ok else None, _reason, _log)
                        if device == 'cuda' else [None] * len(entries))
                    prepared.extend((p, prep, prediction, j == len(entries) - 1)
                                    for j, ((p, prep), prediction) in enumerate(zip(entries, predictions)))
                p, prep, prediction, batch_end = prepared.popleft()
                i += 1
                # A retried entry keeps the value of any head that is STILL down —
                # overwriting a good aesthetic score with None because the nsfw
                # model came back would trade one hole for another.
                keep = cache.get(p) if p in retry_set else None
                signature = prep['sig']
                payload_hash = prep['hash']
                changed_while_scoring = prep['changed']
                try:
                    if prep['error'] is not None:
                        raise prep['error']
                    if prediction is not None:
                        if prediction['error'] is not None:
                            raise prediction['error']
                        emb_np = prediction['embedding']
                        if not np.isfinite(emb_np).all() or not np.any(emb_np):
                            raise ValueError('CLIP produced an invalid image embedding')
                        aesthetic = prediction['aesthetic']
                        if aesthetic is None and keep:
                            aesthetic = keep[1]
                        nsfw = prediction['nsfw']
                        if nsfw is None and keep:
                            nsfw = keep[2]
                        for head, error in prediction['heads'].items():
                            head_errors.setdefault(head, error)
                    else:
                        with torch.no_grad():
                            tens = prep['clip'].unsqueeze(0).to(device)
                            emb = clip_model.encode_image(tens)
                            emb = emb / emb.norm(dim=-1, keepdim=True)
                            emb_np = emb.cpu().numpy()[0].astype('float32')
                            if not np.isfinite(emb_np).all() or not np.any(emb_np):
                                raise ValueError('CLIP produced an invalid image embedding')
                            aesthetic = keep[1] if keep else None
                            if aes_ok:
                                try:
                                    aesthetic = round(float(aes_head(emb)[0][0].item()), 3)
                                except Exception as e:  # noqa: BLE001 — preserve CLIP and NSFW
                                    head_errors.setdefault('aesthetic', _reason(e))
                            nsfw = keep[2] if keep else None
                            if nsfw_ok:
                                try:
                                    if prep['nsfw_error'] is not None:
                                        raise prep['nsfw_error']
                                    model, _proc, nsfw_idx = nsfw_bundle
                                    logits = model(**prep['nsfw'].to(device)).logits
                                    probs = torch.softmax(logits, dim=-1)[0]
                                    nsfw = round(float(probs[nsfw_idx].item()), 4)
                                except Exception as e:  # noqa: BLE001 — preserve CLIP and aesthetic
                                    head_errors.setdefault('nsfw', _reason(e))
                    result = ('ok', aesthetic, nsfw, emb_np, signature, payload_hash)
                    # CLIP and the heads can take long enough for a live Bank path
                    # to be replaced.  Publish only while it still identifies the
                    # validated bytes that produced ``result``.
                    if _file_sig(p) != signature:
                        changed_while_scoring = True
                        raise RuntimeError('image changed while it was scored')
                    cache[p] = result
                except Exception as e:  # noqa: BLE001 — one broken file never sinks the pass
                    reason = _reason(e)
                    if reason not in image_errors and len(image_errors) < 3:
                        image_errors.append(reason)
                    if not signature or _file_sig(p) != signature:
                        changed_while_scoring = True
                    # A hole-retry that fails KEEPS its entry: the embedding in it
                    # is good work, and downgrading it to ('error', zero) because
                    # the file is momentarily unreadable would drop the image out
                    # of the style partition to fix nothing.
                    if changed_while_scoring:
                        cache.pop(p, None)
                        if p in retry_set:
                            reused = max(reused - 1, 0)
                    elif keep is None:
                        cache[p] = ('error', None, None, zero, signature, payload_hash)
                    _log(f'[score] {i}/{len(work)} ERROR {e}')
                finally:
                    if p in todo_set and p in cache:
                        fresh += 1
                    computed += 1
                    done_since_save += 1
                    # Every save rewrites the WHOLE compressed cache, so a fixed
                    # every-N schedule grows quadratically: 3.5 s per save at 30 000
                    # images, every 50 images, halved the pass rate by mid-bank.
                    # A clock bounds both the cost and what a crash can lose.
                    if (cache_path and done_since_save >= CACHE_EVERY
                            and time.monotonic() - last_save >= CACHE_SAVE_SECONDS):
                        _flush_cache(cache_path, cache)
                        _write_count(cache_path, reused + fresh)
                        done_since_save = 0
                        last_save = time.monotonic()
                _log(f"[score] {i}/{len(work)} {cache.get(p, ('error',))[0]}")
                if batch_end and _cancel_requested(cancel_file):
                    if cache_path:
                        _flush_cache(cache_path, cache)
                    _write_count(cache_path, reused + fresh)
                    # results, NOT clusters. The scores here are paid GPU work and
                    # the parent writes them; the style partition is 181 s of n²
                    # away and the parent kills us after 15 s, so asking for it
                    # would lose both.
                    payload = {
                        'ok': True, 'cancelled': True,
                        'cached': reused + fresh,
                        'remaining': len(images) - reused - fresh,
                        'computed': computed, 'reused': reused,
                        'results': _results_from_cache(images, cache, True),
                        'clusters': None, 'runtime': runtime}
                    print(json.dumps(payload), file=_OUT)
                    return 0
        finally:
            # A stop must not wait for images nobody will score.
            pool.shutdown(wait=False, cancel_futures=True)
        if cache_path:
            _phase('Saving score cache')
            _flush_cache(cache_path, cache)
            _write_count(cache_path, reused + fresh)

    results = _results_from_cache(images, cache)
    # EVERYTHING BELOW IS MUTE WORK, and that is what these phase lines are for.
    # The per-image counter stopped at N/N when the last image was scored, and
    # the two steps after it (a compressed 70 MB cache write, then an n² pass over
    # every embedding) take MINUTES on a large bank with the bar sitting at 100 %.
    # A pass that says nothing while it works reads as a hung one — measured on a
    # 21 000-image bank: ~4 minutes of silence behind a full bar.
    count = len(images)
    _phase(f"Grouping styles · {count} {'image' if count == 1 else 'images'}")
    stop = lambda: _cancel_requested(cancel_file)  # noqa: E731
    engine = req.get('style_engine', 'clip')
    style_fallback_reason = None
    if engine == 'kaloscope':
        from kaloscope import CheckpointError

        try:
            clusters = _kaloscope_groups(images, cache, cache_path, models_root,
                                         req.get('kaloscope_k', 0), stop, rescore, peer)
        except Exception as exc:
            _log(f'[score] Kaloscope unavailable ({type(exc).__name__}), using CLIP')
            style_fallback_reason = (str(exc) if isinstance(exc, CheckpointError)
                                     else 'Kaloscope failed, used CLIP for styles')
            engine = 'clip'
    if engine != 'kaloscope':
        clusters = (_kmeans_style(images, cache, style_kmeans_k, stop)
                    if style_kmeans_k > 0
                    else _cluster_style(images, cache, style_threshold, stop))
    if clusters is None:
        # Stopped inside the clustering — everything is scored and cached, only the
        # partition is missing. Say so instead of dying under the watchdog kill.
        payload = {'ok': True, 'cancelled': True,
                  'cached': len(images), 'remaining': 0,
                  'computed': computed, 'reused': reused,
                  'results': _results_from_cache(images, cache, True),
                  'clusters': None, 'runtime': runtime}
        print(json.dumps(payload), file=_OUT)
        return 0
    # One more mute step worth naming: this JSON carries a line per image, and
    # building it over tens of thousands of them is not instant either.
    _phase(f'handing {len(results)} result(s) back to the app…')
    print(json.dumps({'ok': True, 'results': results, 'clusters': clusters,
                      'computed': computed, 'reused': reused,
                      'style_engine': engine, 'style_fallback_reason': style_fallback_reason,
                      'head_errors': head_errors,
                      'image_errors': image_errors, 'runtime': runtime}), file=_OUT)
    return 0


def main() -> int:
    with native_thread_limits():
        return _main()


if __name__ == '__main__':
    sys.exit(main())
