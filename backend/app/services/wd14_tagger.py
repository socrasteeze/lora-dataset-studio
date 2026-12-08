"""🏷️ WD14 tagger — the image bank's Tags pass.

WHAT IT IS, AND WHAT IT DELIBERATELY IS NOT.

This is a CLASSIFIER, not a captioner. It runs a SmilingWolf WD14 ONNX model
and answers one question per image: which of ~10 000 booru tags apply,
each with a confidence. `blonde_hair 0.98, shirt 0.91, outdoors 0.72`. It does
not write a sentence, it has no opinion about a trigger word, and it never
touches a caption directly. The Bank stores its output in BankImage.tags;
the dataset caption engine can format that output as a booru caption.

That separation is the whole point. Captioning a 9 000-image dump with JoyCaption
or an Ollama vision model costs hours of GPU time, and you have to do it BEFORE
you can tell which images you even want to keep. This pass costs a fraction of
that, runs on a CPU-only machine, and exists to answer the triage question — show
me the blonde ones, drop the ones in a hat — so the expensive captioner only ever
runs on the keepers. The Bank Tags pass remains separate from captioning.

Runs in the ML interpreter, never in-process: onnxruntime is an optional extra
(requirements-ml.txt) and the Flask venv is not guaranteed to have it. Same
subprocess contract as face_mask.py / face_similarity.py — JSON on stdin, one
JSON line on stdout, progress on stderr.
"""
from __future__ import annotations
import json
import logging
import os
import re
import sys
from dataclasses import dataclass

from .. import config as cfg
from .infer_stream import run_infer_script, stderr_tail

logger = logging.getLogger(__name__)

_SCRIPT = str(cfg.BACKEND_DIR / 'infer' / 'wd14_infer.py')

# --- The model ------------------------------------------------------------------
MODEL_ID = 'wd-eva02-large-tagger-v3'
CONCEPT_REFUSAL = 'WD14 Tagger does not caption concept datasets.'
PROSE_REFUSAL = (
    'WD14 Tagger only writes booru tag captions. '
    'Select booru mode, or use JoyCaption or the local LLM for prose.'
)
NOT_INSTALLED = 'WD14 Tagger is not ready. Install it in Setup > Quality tools, then retry.'
BANK_REFUSAL = (
    'WD14 Tagger writes booru dataset captions only. Use the Bank Tags pass for bank images.'
)


@dataclass(frozen=True)
class ModelSpec:
    id: str
    subfolder: str
    files: dict[str, tuple[str, int]]

    @property
    def directory(self) -> str:
        root = models_dir()
        return os.path.join(root, self.subfolder) if self.subfolder else root

    def missing_files(self, directory: str) -> list[str]:
        missing = []
        for name, (_url, min_bytes) in self.files.items():
            path = os.path.join(directory, name)
            try:
                if not os.path.isfile(path) or os.path.getsize(path) < min_bytes:
                    missing.append(name)
            except OSError:
                missing.append(name)
        return missing


def _model_spec(model_id, subfolder, min_onnx_mb):
    base = f'https://huggingface.co/SmilingWolf/{model_id}/resolve/main'
    return ModelSpec(model_id, subfolder, {
        'model.onnx': (f'{base}/model.onnx', min_onnx_mb * 1024 * 1024),
        'selected_tags.csv': (f'{base}/selected_tags.csv', 100 * 1024),
    })


MODEL_SPECS = (
    _model_spec(MODEL_ID, 'eva02-large-v3', 1000),
    _model_spec('wd-swinv2-tagger-v3', '', 300),
)

# Confidence bounds. Clamped SERVER-side for the same reason face_mask clamps its
# knobs: a hand-edited config.json or a stale UI must degrade to a usable value,
# never silently tag nothing (threshold 1.0) or everything (threshold 0.0).
THRESHOLD_MIN, THRESHOLD_MAX = 0.05, 0.95

# The four stderr shapes the child prints. Named phases, not just a counter: the
# per-image count lies about the wait when a ~400 MB download and an ONNX session
# load both happen before image 1, and a bar frozen at 0/N reads as a hang.
_PHASE_RE = re.compile(r'\[wd14\] phase=([a-z_]+)')
_COUNT_RE = re.compile(r'\[wd14\] (\d+)/(\d+)')

PHASES = ('starting', 'downloading', 'loading', 'tagging')


def parse_progress_line(line: str) -> dict | None:
    """One stderr line -> a progress record, or None if it says nothing about
    progress. PURE, so the grammar is testable without a subprocess."""
    m = _PHASE_RE.search(line or '')
    if m and m.group(1) in PHASES:
        return {'phase': m.group(1)}
    m = _COUNT_RE.search(line or '')
    if m:
        # Reaching image 1 proves the model is loaded whatever phase line was last
        # seen, so the counter carries the phase — a dropped `phase=tagging` can
        # never leave the UI stuck on "Loading…".
        return {'phase': 'tagging', 'done': int(m.group(1)), 'total': int(m.group(2))}
    return None


def _clamp(value, low, high, fallback):
    try:
        v = float(value)
    except (TypeError, ValueError):
        return fallback
    if v != v:  # NaN
        return fallback
    return max(low, min(high, v))


def threshold() -> float:
    """Configured confidence cut, clamped. 0.35 is the tagger's own default."""
    return _clamp(cfg.get('wd14.threshold'), THRESHOLD_MIN, THRESHOLD_MAX,
                  cfg.defaults()['wd14']['threshold'])


def wd14_python() -> str:
    """Interpreter the tagger runs in: wd14.python > masks.python > sys.executable.

    The masks fallback is not laziness — this capability needs onnxruntime and
    nothing else, which is a strict subset of what rembg and insightface already
    pull in. A user who put those in a dedicated 3.10–3.12 env has a working
    tagger interpreter already, and resolving to sys.executable instead would
    make the app install a second copy of onnxruntime into an env that cannot use
    it. setup_installer._capability_python('wd14') calls THIS function, so the
    install target and the later import cannot drift (issue #24's failure mode)."""
    return cfg.get('wd14.python') or cfg.get('masks.python') or sys.executable


# One import that proves an interpreter can run THIS pass on the card: the CUDA
# provider plus the two other modules the child needs. Shared with
# capabilities.wd14_gpu_available so the gate and the run cannot disagree.
GPU_IMPORT = ("import sys, cv2, numpy, onnxruntime; "
              "sys.exit(0 if 'CUDAExecutionProvider' in "
              "onnxruntime.get_available_providers() else 1)")

_auto_noted: set = set()


def candidate_pythons() -> list[str]:
    """Interpreters that may carry a CUDA onnxruntime, in preference order: the
    tagger's own chain, the other ML extras' configured interpreters, the
    app-managed envs under data/envs, then the app's own Python.

    WHY THIS EXISTS. The tagger used to run only in ``wd14_python()``. When that
    interpreter lost its CUDA build (a rebuilt ``.venv`` reinstalls the CPU
    onnxruntime that requirements-ml.txt pins), every GPU tag pass refused,
    while a perfectly good CUDA env sat next to it serving the masks pass."""
    names = [cfg.get('wd14.python'), cfg.get('masks.python'),
             cfg.get('face_scoring.python'), cfg.get('bank_scoring.python')]
    envs = []
    try:
        root = cfg.envs_dir()
        for env in sorted(root.iterdir()) if root.is_dir() else []:
            for rel in (('Scripts', 'python.exe'), ('bin', 'python')):
                envs.append(str(env.joinpath(*rel)))
    except OSError:
        pass
    out, seen = [], set()
    for path in [*names, *envs, sys.executable]:
        if not path:
            continue
        key = os.path.normcase(os.path.abspath(str(path)))
        if key in seen or not os.path.isfile(str(path)):
            continue
        seen.add(key)
        out.append(str(path))
    return out


def run_python() -> str:
    """Interpreter a tag pass RUNS in. ``wd14_python()`` unless the GPU is wanted
    (device auto/cuda) and that interpreter has no CUDA onnxruntime; then the
    first candidate that does. ``wd14_python()`` stays the Setup install target,
    so this never redirects a pip install into another feature's env."""
    base = wd14_python()
    if device() == 'cpu':
        return base
    from ..capabilities import _cached_import
    if _cached_import('wd14_gpu', base, GPU_IMPORT):
        return base
    for python in candidate_pythons():
        if python == base:
            continue
        if _cached_import('wd14_gpu', python, GPU_IMPORT):
            if python not in _auto_noted:
                _auto_noted.add(python)
                logger.info('wd14: the configured tagger Python has no CUDA '
                            'onnxruntime; GPU tagging uses %s instead', python)
            return python
    return base


def models_dir() -> str:
    """Root of the tagger's model folders. `wd14.models_root` overrides it; the
    default sits under the app's data dir next to the other cached weights."""
    root = (cfg.get('wd14.models_root') or '').strip()
    if root:
        return os.path.join(root, 'wd14')
    return str(cfg.models_dir() / 'wd14')


def selected_model() -> ModelSpec:
    """Prefer the first complete model. Default to EVA02 for a fresh download."""
    for model in MODEL_SPECS:
        if not model.missing_files(model.directory):
            return model
    return MODEL_SPECS[0]


def model_id() -> str:
    return selected_model().id


def model_path(name: str) -> str:
    return os.path.join(selected_model().directory, name)


def missing_model_files() -> list[str]:
    """Missing or undersized files. Empty means a model is ready to run offline."""
    model = selected_model()
    return model.missing_files(model.directory)


def is_available() -> bool:
    """Delegated to the probe, never re-derived — the same rule face_mask follows,
    so there is exactly one definition of "the tagger is installed"."""
    from ..capabilities import probe_wd14
    return probe_wd14()['ok']


DEVICES = ('auto', 'cuda', 'cpu')


def device() -> str:
    """`wd14.device`: auto | cuda | cpu. Unknown values read as auto."""
    d = str(cfg.get('wd14.device') or 'auto').strip().lower()
    return d if d in DEVICES else 'auto'


def uses_gpu() -> bool:
    """Whether a run would take the CUDA execution provider. The CALLER needs this
    before starting: a CUDA run must hold the GPU-exclusive window (unloading
    ComfyUI, blocking a training start) and a CPU run must never hold one. False
    is the common, healthy answer — see capabilities.wd14_gpu_available."""
    if device() == 'cpu':
        return False
    from ..capabilities import wd14_gpu_available
    return bool(wd14_gpu_available())


def gpu_refusal() -> str | None:
    """Why a tag run must not start, when the operator requires the GPU and the
    tagger's interpreter cannot provide CUDA. None otherwise."""
    if device() != 'cuda':
        return None
    from ..capabilities import wd14_gpu_available
    if wd14_gpu_available():
        return None
    return ('GPU tagging is selected, but no Python on this machine has a CUDA '
            'onnxruntime (checked the tagger, masks, face scoring and bank scoring '
            'interpreters and data/envs). Install onnxruntime-gpu into one of '
            'them, or set Tagging device to Auto or CPU (Settings ▸ Captioning)')


def gpu_warning() -> str | None:
    """What the Settings card and the Tags button say about the device, or None
    when tagging will run where the operator asked. A blocking reason for GPU
    only; a slow-path notice for Auto, which falls back to the CPU."""
    refusal = gpu_refusal()
    if refusal:
        return refusal
    if device() != 'auto':
        return None
    from ..capabilities import wd14_gpu_available
    if wd14_gpu_available():
        return None
    return ('No Python on this machine has a CUDA onnxruntime, so tagging runs '
            'on the CPU (much slower). Install onnxruntime-gpu into an ML '
            'environment to tag on the GPU.')


def default_timeout(n_images: int) -> int:
    """Budget for one batch. Scaled with the set for the reason face_similarity
    documents: a timeout returns NO partial results, so a fixed ceiling would
    throw away an hour of work on a big bank. The floor covers the worst first
    run — a ~400 MB download plus a cold ONNX session load — and ~1.5 s/image is
    the honest CPU figure (a CUDA run finishes far inside it)."""
    return max(1800, 600 + int(2 * max(0, n_images)))


def tag_images(image_paths, threshold_value=None, timeout=None,
               on_progress=None, *, force_cpu=False, include_character=True) -> dict:
    """Tag `image_paths`. Returns a dict carrying `ok`; on failure it also carries
    a human `error` and an `error_kind` in {unavailable, failed, timeout}.

    The reason is KEPT, not swallowed. face_mask's generation path throws it away
    on purpose because a training export must never be blocked by a missing
    optional model — but this pass has no such fallback: a tag pass that quietly
    yields nothing is indistinguishable from a bank where nothing matched, which
    is exactly how a broken scorer once looked like a green "0/14 done".

    On success: {'ok': True, 'results': {path: {tag: confidence}}, 'model': ...}.
    Character names are included unless include_character=False.
    The FULL selected-category model output above the threshold is returned — the caller stores all
    of it so re-thresholding later costs no inference at all.
    """
    model = selected_model()
    images = [p for p in (image_paths or []) if p and os.path.isfile(p)]
    if not images:
        return {'ok': True, 'results': {}, 'model': model.id}
    thr = _clamp(threshold_value, THRESHOLD_MIN, THRESHOLD_MAX, threshold())
    payload = json.dumps({
        'images': images,
        'threshold': thr,
        'include_character': include_character,
        'model': model.id,
        'models_dir': model.directory,
        'device': 'cpu' if force_cpu else device(),
        # The child does the fetching, so it is handed the whole spec rather than
        # a hardcoded copy of it: one place defines which model this is.
        'model_files': {name: {'url': url, 'min_bytes': min_bytes}
                        for name, (url, min_bytes) in model.files.items()},
    })
    budget = int(timeout) if timeout else default_timeout(len(images))

    def _on_line(line):
        if line.startswith('[wd14] provider='):
            # Which device actually ran: CPU tagging used to be invisible in app.log.
            logger.info('wd14: %s', line[len('[wd14] '):].strip())
        rec = parse_progress_line(line)
        if rec and on_progress:
            on_progress(rec)

    try:
        stdout, stderr_lines, rc, timed_out = run_infer_script(
            wd14_python() if force_cpu else run_python(), _SCRIPT, payload,
            budget, _on_line)
    except OSError as e:
        logger.warning('wd14: could not start the tagger: %s', e)
        return {'ok': False, 'error_kind': 'unavailable',
                'error': f'could not start the tagger: {e}'}
    if timed_out:
        return {'ok': False, 'error_kind': 'timeout',
                'error': f'tagging timed out after {budget}s'}
    line = next((ln for ln in reversed((stdout or '').splitlines())
                 if ln.strip().startswith('{')), '')
    if not line:
        tail = stderr_tail(stderr_lines)
        logger.warning('wd14: no JSON on stdout (rc=%s) stderr=%s', rc, tail)
        return {'ok': False, 'error_kind': 'failed',
                'error': f'the tagger stopped unexpectedly (exit {rc})'
                         + (f': {tail}' if tail else '')}
    try:
        data = json.loads(line)
    except json.JSONDecodeError as e:
        logger.warning('wd14: unreadable output: %s', e)
        return {'ok': False, 'error_kind': 'failed',
                'error': f'unreadable tagger output: {e}'}
    if not data.get('ok'):
        logger.warning('wd14: failed: %s', data.get('error'))
        return {'ok': False, 'error_kind': 'failed',
                'error': str(data.get('error') or 'tagging failed')}
    data.setdefault('model', model.id)
    data.setdefault('threshold', thr)
    return data


# --- Persistence helpers --------------------------------------------------------
# Pure string/JSON math, no session and no ORM import: the bank pass calls these
# from its worker loop, and the tests exercise them without a database.

def tags_blob(tag_scores: dict, model: str | None = None,
              threshold_value: float | None = None) -> str:
    """The JSON stored in BankImage.tags. Keeps the FULL scored output, so moving
    the threshold re-filters an already-tagged bank with zero new inference —
    the same read-time-thresholds contract the bank's quality scores follow."""
    scores = {str(k): round(float(v), 4)
              for k, v in sorted((tag_scores or {}).items(),
                                 key=lambda kv: -float(kv[1]))}
    return json.dumps({'model': model or model_id(),
                       'threshold': float(threshold_value if threshold_value
                                          is not None else threshold()),
                       'tags': scores})


def caption_text(scores) -> str:
    """One booru caption, ordered by score then tag name."""
    if not isinstance(scores, dict):
        return ''
    ranked = []
    for key, value in scores.items():
        name = str(key).strip()
        if not name:
            continue
        try:
            score = float(value)
        except (TypeError, ValueError):
            score = 0.0
        ranked.append((-score, name))
    ranked.sort()
    return ', '.join(dict.fromkeys(name for _score, name in ranked))


def tags_text(tag_scores) -> str:
    """The denormalised column the tag FILTER reads, as `,tag_a,tag_b,`.

    The leading and trailing commas are load-bearing, not decoration. The filter
    is a SQL `LIKE '%,blonde_hair,%'`, and without the sentinels a search for
    `blonde_hair` would also match `blonde_hair_ribbon` — the exact
    whole-tag-only semantics frontend/src/utils/tagFilter.js already promises for
    booru captions, kept identical here so one word means one thing in both
    places. Empty stays EMPTY (not ',,'): an untagged row must match no filter.
    """
    names = list(tag_scores or {})
    if not names:
        return ''
    return ',' + ','.join(str(n) for n in names) + ','


def parse_tags_blob(blob) -> dict:
    """Stored JSON -> {tag: confidence}. Tolerant by design: a row written by a
    future build, a truncated string or NULL yields {} rather than raising into
    a listing that would otherwise render a whole bank."""
    if not blob:
        return {}
    try:
        data = json.loads(blob)
    except (TypeError, ValueError):
        return {}
    tags = data.get('tags') if isinstance(data, dict) else None
    if not isinstance(tags, dict):
        return {}
    out = {}
    for k, v in tags.items():
        try:
            out[str(k)] = float(v)
        except (TypeError, ValueError):
            continue
    return out
