"""✨ Score — resuming, stopping, and the explicit re-score lane.

These tests measure the PROPERTY, not the plumbing: every child-side test counts
how many images CLIP was actually asked to embed, and every parent-side test
reads the rows back out of the database. "A filter is applied" would prove
nothing about whether a relaunch is cheap or whether stopping keeps its work.

The child is exercised in-process against stub torch/open_clip modules — that is
what makes "how many images were embedded" observable at all, and it keeps the
suite free of a 1 GB model download.
"""
import hashlib
import importlib.util
import io
import json
import os
import pathlib
import sys
import threading
import types

import pytest
from PIL import Image

np = pytest.importorskip('numpy')

INFER = (pathlib.Path(__file__).resolve().parents[1] / 'infer'
         / 'bank_score_infer.py')


def _load_child():
    spec = importlib.util.spec_from_file_location('bank_score_infer_test', INFER)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_style_groups_keep_transitive_bridges_and_global_numbering():
    mod = _load_child()
    order = ['input-a', 'input-b', 'input-c', 'input-d']
    vectors = [(1., 0.), (.8, .6), (.28, .96), (-1., 0.)]
    cache = {p: ('ok', None, None, np.asarray(v, dtype='float32'))
             for p, v in zip(order, vectors)}
    assert mod._cluster_style(order, cache, .75) == {
        'input-a': 1, 'input-b': 1, 'input-c': 1, 'input-d': 2}


def test_dense_style_groups_and_cancel_never_return_a_partial_partition():
    mod = _load_child()
    order = [f'input-{i}' for i in range(600)]
    cache = {p: ('ok', None, None, np.ones(3, dtype='float32')) for p in order}
    assert mod._cluster_style(order, cache, .7) == dict.fromkeys(order, 1)
    assert mod._cluster_style(order, cache, .7, should_stop=lambda: True) is None


# --- stub ML stack (the only way to count real embedding work) ---------------
class _Val:
    def __init__(self, v):
        self.v = float(v)

    def item(self):
        return self.v


class _Tensor:
    """Just enough of a torch tensor for the child's four operations."""

    def __init__(self, arr):
        self.arr = np.asarray(arr, dtype='float32')

    def norm(self, dim=None, keepdim=False):
        return _Tensor(np.linalg.norm(self.arr, axis=-1, keepdims=True))

    def __truediv__(self, other):
        return _Tensor(self.arr / other.arr)

    def cpu(self):
        return self

    def numpy(self):
        return self.arr


class _Token:
    def __init__(self, value):
        self.value = value

    def unsqueeze(self, _dim):
        return self

    def to(self, _device):
        return self


class _Clip:
    """Counts every image it is asked to embed — the number under test."""

    def __init__(self, calls):
        self.calls = calls

    def to(self, _device):
        return self

    def eval(self):
        return self

    def encode_image(self, token):
        self.calls.append(token.value)
        # Two directions, chosen by brightness: dark images share a style, bright
        # ones share another. Deterministic, so clusters are assertable.
        vec = np.zeros(768, dtype='float32')
        vec[0 if token.value < 128 else 1] = 1.0
        return _Tensor(vec[None, :])


def _install_stubs(monkeypatch, mod, calls, aes_ok=True, nsfw_ok=True,
                   fail_heads=()):
    torch = types.ModuleType('torch')
    torch.cuda = types.SimpleNamespace(is_available=lambda: False)
    torch.set_num_threads = lambda count: None
    torch.set_num_interop_threads = lambda count: None

    class _NoGrad:
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    torch.no_grad = _NoGrad
    torch.softmax = lambda t, dim=None: t
    open_clip = types.ModuleType('open_clip')

    def _preprocess(im):
        return _Token(float(np.asarray(im.convert('L')).mean()))

    clip = _Clip(calls)
    open_clip.create_model_and_transforms = \
        lambda *a, **k: (clip, None, _preprocess)
    monkeypatch.setitem(sys.modules, 'torch', torch)
    monkeypatch.setitem(sys.modules, 'open_clip', open_clip)
    monkeypatch.setattr(mod, 'resolve_clip_checkpoint', lambda _root: 'fake.safetensors')

    def _aesthetic(emb):
        if 'aesthetic' in fail_heads:
            raise RuntimeError('transient aesthetic inference failure')
        return [[_Val(7.25)]]

    head = _aesthetic if aes_ok else None
    monkeypatch.setattr(mod, '_load_aesthetic_head',
                        lambda *a, **k: (head, aes_ok,
                                         None if aes_ok else 'URLError: unreachable'))

    class _Model:
        def __call__(self, **kw):
            if 'nsfw' in fail_heads:
                raise RuntimeError('transient NSFW inference failure')
            return types.SimpleNamespace(logits=[[_Val(0.1), _Val(0.9)]])

    class _Proc:
        def __call__(self, images=None, return_tensors=None):
            return self

        def to(self, _device):
            return {}

    bundle = (_Model(), _Proc(), 1) if nsfw_ok else None
    monkeypatch.setattr(mod, '_load_nsfw',
                        lambda *a, **k: (bundle, nsfw_ok,
                                         None if nsfw_ok else 'OSError: unreachable'))


def _run_child(mod, monkeypatch, request):
    monkeypatch.setattr('sys.stdin', io.StringIO(json.dumps(request)))
    out = io.StringIO()
    monkeypatch.setattr('sys.stdout', out)
    rc = mod.main()
    lines = [ln for ln in out.getvalue().splitlines() if ln.strip()]
    return rc, json.loads(lines[-1])


def _install_cuda_batches(monkeypatch, mod, calls, after_predict=None):
    _install_stubs(monkeypatch, mod, calls)
    sys.modules['torch'].cuda = types.SimpleNamespace(
        is_available=lambda: True, mem_get_info=lambda: (24 * 1024 ** 3, 32 * 1024 ** 3))
    monkeypatch.setattr(mod.os, 'cpu_count', lambda: 24)

    def predict(entries, _plan, *_args):
        results = []
        for _path, prep in entries:
            if prep['error'] is not None:
                results.append({'error': prep['error']})
                continue
            value = prep['clip'].value
            calls.append(value)
            vector = np.zeros(768, dtype='float32')
            vector[0 if value < 128 else 1] = 1.0
            results.append({'error': None, 'embedding': vector,
                            'aesthetic': 7.25, 'nsfw': 0.9, 'heads': {}})
        if after_predict:
            after_predict(entries)
        return results

    monkeypatch.setattr(mod, 'predict_adaptive', predict)


def _images(tmp_path, spec):
    """{name: grey level} -> [abs paths], written as real decodable JPEGs."""
    paths = []
    for name, level in spec.items():
        p = tmp_path / name
        Image.new('RGB', (64, 64), (level, level, level)).save(str(p), 'JPEG')
        paths.append(str(p))
    return paths


@pytest.mark.parametrize('prefix', ['layer.', 'model.layer.'])
def test_kaloscope_backbone_matches_dinov3_layout(prefix):
    from infer import kaloscope

    state = {'backbone.blocks.0.norm1.weight': 1, 'backbone.blocks.1.attn.proj.weight': 2,
             'backbone.cls_token': 3}
    expected = {prefix + '0.norm1.weight': 1, prefix + '1.attention.o_proj.weight': 2,
                'embeddings.cls_token': 3}
    assert kaloscope._backbone(state, expected.keys()) == expected


def test_kaloscope_prefetch_keeps_order(tmp_path, monkeypatch):
    mod = _load_child()
    import kaloscope
    paths = [str(i) for i in range(17)]
    clip = {p: ('ok', None, None, None, '', hashlib.sha256(p.encode()).digest())
            for p in paths}
    next_batch = threading.Event()
    batches = []

    def prepare(payload):
        if payload == b'0':
            assert next_batch.wait(5)
        if payload == b'8':
            next_batch.set()
        return int(payload)

    def embed(items):
        batches.append(items)
        return np.eye(256, dtype='float32')[items]

    monkeypatch.setattr(mod, 'read_validated_bank_image', str.encode)
    monkeypatch.setattr(kaloscope, 'load', lambda root: (prepare, embed))
    mod._kaloscope_groups(paths, clip, str(tmp_path / 'score.npz'), None, 2,
                          lambda: False, True, False)
    assert batches == [list(range(8)), list(range(8, 16)), [16]]
    cache = mod._load_cache(tmp_path / mod.KALOSCOPE_CACHE)
    assert [cache[p][3].argmax() for p in paths] == list(range(17))


def test_kaloscope_resident_retries_load_and_rechecks_hash(tmp_path, monkeypatch):
    mod = _load_child()
    import kaloscope
    import model_memo
    monkeypatch.setattr(model_memo, 'ENABLED', True)
    monkeypatch.setattr(model_memo, '_MODELS', {})
    loads = []

    def load(root):
        loads.append(root)
        if len(loads) == 1:
            raise OSError('offline')
        return pytest.fail, pytest.fail

    def score(root):
        clip = {'0': ('ok', None, None, None, '', hashlib.sha256(b'old').digest())}
        mod._kaloscope_groups(['0'], clip, str(tmp_path / 'score.npz'), root, 2,
                              lambda: False, True, False)

    monkeypatch.setattr(kaloscope, 'load', load)
    monkeypatch.setattr(mod, 'read_validated_bank_image', lambda p: b'changed')
    with pytest.raises(OSError, match='offline'):
        score('a')
    for root in ('a', 'a', 'b'):
        with pytest.raises(ValueError, match='Image changed during scoring'):
            score(root)
    assert loads == ['a', 'a', 'b']


def test_kaloscope_backfill_reuse_and_fallback(tmp_path, monkeypatch):
    mod = _load_child()
    import kaloscope
    paths = _images(tmp_path, {'one.jpg': 40, 'two.jpg': 80})
    req = {'images': paths, 'cache': str(tmp_path / 'score_cache.npz')}
    calls = []
    _install_stubs(monkeypatch, mod, calls)
    _, original = _run_child(mod, monkeypatch, req)
    assert len(calls) == 2
    req['style_engine'] = 'kaloscope'
    batches = []

    def embed(payloads):
        batches.append(len(payloads))
        return np.eye(len(payloads), 256, dtype='float32')

    monkeypatch.setattr(kaloscope, 'load', lambda root: (bytes, embed))
    for _ in range(2):
        _, data = _run_child(mod, monkeypatch, req)
        assert data['style_engine'] == 'kaloscope' and data['computed'] == 0
        assert len(set(data['clusters'].values())) == 2
    assert batches == [2] and len(calls) == 2
    assert [mod._style_count(n, 0) for n in (1, 80, 2000)] == [4, 9, 40]
    assert mod._style_count(100, 55) == 55

    def fail(root):
        raise OSError('offline')

    monkeypatch.setattr(kaloscope, 'load', fail)
    mod._save_cache(str(tmp_path / mod.KALOSCOPE_CACHE), {
        paths[0]: mod._load_cache(tmp_path / mod.KALOSCOPE_CACHE)[paths[0]]})
    _, data = _run_child(mod, monkeypatch, req)
    assert data['ok'] and data['style_engine'] == 'clip'
    assert data['style_fallback_reason'] == 'Kaloscope failed, used CLIP for styles'
    assert data['clusters'] == original['clusters'] and len(calls) == 2
    monkeypatch.setattr(kaloscope, 'load', lambda root: (bytes, embed))
    _run_child(mod, monkeypatch, req)
    assert batches == [2, 1]


@pytest.mark.parametrize('checkpoint', [None, b'bad'])
def test_kaloscope_worker_falls_back_offline(tmp_path, monkeypatch, checkpoint):
    mod = _load_child()
    import kaloscope

    root = tmp_path / 'models'
    if checkpoint is not None:
        path = kaloscope.checkpoint_path(root)
        path.parent.mkdir(parents=True)
        path.write_bytes(checkpoint)
        monkeypatch.setattr(kaloscope, 'CHECKPOINT_BYTES', len(checkpoint))
    calls = []

    def refuse(*args, **kwargs):
        calls.append('network')
        raise AssertionError('Kaloscope must load only local weights')

    monkeypatch.setattr('urllib.request.urlopen', refuse)
    monkeypatch.setattr('requests.get', refuse)
    _install_stubs(monkeypatch, mod, [])
    rc, result = _run_child(mod, monkeypatch, {
        'images': _images(tmp_path, {'one.jpg': 40}),
        'cache': str(tmp_path / 'score_cache.npz'),
        'models_root': str(root),
        'style_engine': 'kaloscope',
    })
    assert rc == 0 and result['style_engine'] == 'clip'
    reason = 'missing' if checkpoint is None else 'is damaged'
    assert result['style_fallback_reason'] == f'Kaloscope model {reason}, run Setup'
    assert not calls
    if checkpoint is None:
        assert not root.exists()


def test_peer_backfills_only_missing_styles(tmp_path, monkeypatch):
    from app.services import bank_remote
    mod = _load_child()
    import kaloscope
    paths = _images(tmp_path, {'first.jpg': 40, 'second.jpg': 80})
    clip = tmp_path / 'score_cache.npz'
    styles = tmp_path / mod.KALOSCOPE_CACHE
    calls = []
    _install_stubs(monkeypatch, mod, calls)
    _run_child(mod, monkeypatch, {'images': paths, 'cache': str(clip)})
    first = mod._load_cache(clip)[paths[0]]
    mod._save_cache(str(styles), {paths[0]: ('ok', None, None, np.ones(256), *first[4:])})
    folder = tmp_path / 'peer'
    folder.mkdir()
    names = {os.path.basename(p): p for p in paths}
    cache, style, covered = bank_remote._ship_score_pair(clip, styles, names, folder, False)
    assert covered == {'first.jpg'}
    batches = []

    def embed(payloads):
        batches.append(len(payloads))
        return np.eye(len(payloads), 256, dtype='float32')

    monkeypatch.setattr(kaloscope, 'load', lambda root: (bytes, embed))
    _, result = _run_child(mod, monkeypatch, {
        'images': ['first.jpg', paths[1]], 'cache': cache, 'style_cache': style,
        'style_engine': 'kaloscope'})
    assert result['style_engine'] == 'kaloscope' and len(result['clusters']) == 2
    assert result['computed'] == 0 and batches == [1]


# --- 1. a relaunch computes only what is missing ------------------------------
def test_relaunch_embeds_only_the_images_that_have_no_score(tmp_path, monkeypatch):
    mod = _load_child()
    paths = _images(tmp_path, {f'i{i}.jpg': 20 + i for i in range(5)})
    cache = str(tmp_path / 'score_cache.npz')
    req = {'images': paths, 'cache': cache, 'style_threshold': 0.6}

    first_calls = []
    _install_stubs(monkeypatch, mod, first_calls)
    rc, data = _run_child(mod, monkeypatch, {**req, 'images': paths[:3]})
    assert rc == 0 and data['ok']
    assert len(first_calls) == 3            # nothing cached yet

    # Relaunch over the WHOLE bank: the three already done must not be re-embedded.
    second_calls = []
    mod2 = _load_child()
    _install_stubs(monkeypatch, mod2, second_calls)
    rc, data = _run_child(mod2, monkeypatch, req)
    assert rc == 0 and data['ok']
    assert len(second_calls) == 2, 'only the two missing images may be embedded'
    assert data['computed'] == 2 and data['reused'] == 3
    assert set(data['results']) == set(paths)
    assert all(r['state'] == 'ok' for r in data['results'].values())

    # And a third run over a complete cache embeds nothing at all.
    third_calls = []
    mod3 = _load_child()
    _install_stubs(monkeypatch, mod3, third_calls)
    rc, data = _run_child(mod3, monkeypatch, req)
    assert third_calls == []
    assert data['computed'] == 0 and data['reused'] == 5
    assert len(data['clusters']) == 5       # the partition still covers everything


def test_relaunch_retries_failed_embeddings_without_recomputing_successes(
        tmp_path, monkeypatch):
    mod = _load_child()
    paths = _images(tmp_path, {'good.jpg': 30, 'retry.jpg': 200})
    good, failed = paths
    cache = str(tmp_path / 'score_cache.npz')
    req = {'images': paths, 'cache': cache, 'style_threshold': 0.6}
    calls = []
    _install_stubs(monkeypatch, mod, calls)
    encode_image = _Clip.encode_image

    def _fail_bright_once(self, token):
        if token.value > 128:
            self.calls.append(token.value)
            raise RuntimeError('transient CLIP inference failure')
        return encode_image(self, token)

    with monkeypatch.context() as transient:
        transient.setattr(_Clip, 'encode_image', _fail_bright_once)
        rc, first = _run_child(mod, monkeypatch, req)
    assert rc == 0 and first['ok']
    assert calls == [30, 200]
    assert first['results'][good]['state'] == 'ok'
    assert first['results'][failed]['state'] == 'error'
    assert set(first['clusters']) == {good}
    saved = mod._load_cache(cache)[good]

    calls = []
    mod2 = _load_child()
    _install_stubs(monkeypatch, mod2, calls)
    rc, recovered = _run_child(mod2, monkeypatch, req)
    assert rc == 0 and recovered['ok']
    assert calls == [200], 'retry the error entry without discarding paid work'
    assert recovered['computed'] == 1 and recovered['reused'] == 1
    assert all(row['state'] == 'ok' for row in recovered['results'].values())
    assert set(recovered['clusters']) == set(paths)
    preserved = mod2._load_cache(cache)[good]
    assert preserved[:3] == saved[:3] and preserved[4:] == saved[4:]
    np.testing.assert_array_equal(preserved[3], saved[3])

    calls = []
    mod3 = _load_child()
    _install_stubs(monkeypatch, mod3, calls)
    rc, complete = _run_child(mod3, monkeypatch, req)
    assert rc == 0 and complete['ok']
    assert calls == []
    assert complete['computed'] == 0 and complete['reused'] == 2


def test_style_cluster_ids_stay_one_partition_across_a_resume(tmp_path, monkeypatch):
    """The whole reason the pool is never filtered: ids are renumbered globally,
    so a resumed pass must still hand back ONE numbering covering every image."""
    mod = _load_child()
    dark = _images(tmp_path, {'d1.jpg': 20, 'd2.jpg': 22, 'd3.jpg': 24})
    bright = _images(tmp_path, {'b1.jpg': 200, 'b2.jpg': 210})
    cache = str(tmp_path / 'score_cache.npz')

    _install_stubs(monkeypatch, mod, [])
    _run_child(mod, monkeypatch,
               {'images': dark, 'cache': cache, 'style_threshold': 0.6})

    mod2 = _load_child()
    calls = []
    _install_stubs(monkeypatch, mod2, calls)
    _rc, data = _run_child(mod2, monkeypatch,
                           {'images': dark + bright, 'cache': cache,
                            'style_threshold': 0.6})
    assert len(calls) == 2
    clusters = data['clusters']
    assert set(clusters) == set(dark + bright)
    assert len({clusters[p] for p in dark}) == 1
    assert len({clusters[p] for p in bright}) == 1
    assert clusters[dark[0]] != clusters[bright[0]]
    # Biggest first, contiguous from 1 — a partition, not two numberings.
    assert sorted(set(clusters.values())) == [1, 2]
    assert clusters[dark[0]] == 1


# --- 2. holes left by a head that was down are filled on the next run ---------
def test_a_head_that_was_down_is_retried_and_never_churns(tmp_path, monkeypatch):
    mod = _load_child()
    paths = _images(tmp_path, {'a.jpg': 30, 'b.jpg': 40})
    cache = str(tmp_path / 'score_cache.npz')
    req = {'images': paths, 'cache': cache, 'style_threshold': 0.6}

    _install_stubs(monkeypatch, mod, [], nsfw_ok=False)
    _rc, data = _run_child(mod, monkeypatch, req)
    assert all('nsfw' not in r for r in data['results'].values())
    assert all('aesthetic' in r for r in data['results'].values())

    # Still down: nothing is recomputed. A permanently missing model must not
    # turn every relaunch into a full re-score.
    calls = []
    mod2 = _load_child()
    _install_stubs(monkeypatch, mod2, calls, nsfw_ok=False)
    _run_child(mod2, monkeypatch, req)
    assert calls == []

    # Back up: exactly the holed images are re-scored, and the aesthetic value
    # they already had survives.
    calls = []
    mod3 = _load_child()
    _install_stubs(monkeypatch, mod3, calls, nsfw_ok=True)
    _rc, data = _run_child(mod3, monkeypatch, req)
    assert len(calls) == 2
    assert all(r['nsfw'] == pytest.approx(0.9) for r in data['results'].values())
    assert all(r['aesthetic'] == pytest.approx(7.25)
               for r in data['results'].values())


@pytest.mark.parametrize('failed_head', ['aesthetic', 'nsfw'])
def test_head_inference_failure_keeps_embedding_and_other_score_then_recovers(
        tmp_path, monkeypatch, failed_head):
    paths = _images(tmp_path, {'cached.jpg': 30, 'new.jpg': 200})
    cached, new = paths
    cache = str(tmp_path / 'score_cache.npz')
    req = {'images': paths, 'cache': cache, 'style_threshold': 0.6}
    other_head = 'nsfw' if failed_head == 'aesthetic' else 'aesthetic'
    expected = {'aesthetic': 7.25, 'nsfw': 0.9}

    mod = _load_child()
    _install_stubs(monkeypatch, mod, [])
    _run_child(mod, monkeypatch, {**req, 'images': [cached]})
    saved = mod._load_cache(cache)[cached]

    mod2 = _load_child()
    calls = []
    _install_stubs(monkeypatch, mod2, calls, fail_heads=(failed_head,))
    rc, partial = _run_child(mod2, monkeypatch, req)
    assert rc == 0 and partial['ok']
    assert calls == [200]
    assert partial['results'][new]['state'] == 'ok', \
        'a score head must not discard the successful CLIP embedding'
    assert failed_head not in partial['results'][new]
    assert partial['results'][new][other_head] == pytest.approx(expected[other_head])
    assert set(partial['clusters']) == set(paths)
    partial_entry = mod2._load_cache(cache)[new]
    assert np.linalg.norm(partial_entry[3]) == pytest.approx(1.0)

    mod3 = _load_child()
    calls = []
    _install_stubs(monkeypatch, mod3, calls)
    rc, recovered = _run_child(mod3, monkeypatch, req)
    assert rc == 0 and recovered['ok']
    assert calls == [200], 'only the image missing a score should be retried'
    for head, value in expected.items():
        assert recovered['results'][new][head] == pytest.approx(value)
    recovered_cache = mod3._load_cache(cache)
    np.testing.assert_array_equal(recovered_cache[new][3], partial_entry[3])
    preserved = recovered_cache[cached]
    assert preserved[:3] == saved[:3] and preserved[4:] == saved[4:]
    np.testing.assert_array_equal(preserved[3], saved[3])

    mod4 = _load_child()
    calls = []
    _install_stubs(monkeypatch, mod4, calls)
    rc, complete = _run_child(mod4, monkeypatch, req)
    assert rc == 0 and complete['ok']
    assert calls == []
    assert complete['computed'] == 0 and complete['reused'] == 2


# --- 3. the explicit re-score lane -------------------------------------------
def test_rescore_recomputes_everything(tmp_path, monkeypatch):
    mod = _load_child()
    paths = _images(tmp_path, {'a.jpg': 30, 'b.jpg': 40, 'c.jpg': 50})
    cache = str(tmp_path / 'score_cache.npz')
    req = {'images': paths, 'cache': cache, 'style_threshold': 0.6}
    _install_stubs(monkeypatch, mod, [])
    _run_child(mod, monkeypatch, req)

    calls = []
    mod2 = _load_child()
    _install_stubs(monkeypatch, mod2, calls)
    _rc, data = _run_child(mod2, monkeypatch, {**req, 'rescore': True})
    assert len(calls) == 3, 'rescore must ignore the cache entirely'
    assert data['computed'] == 3 and data['reused'] == 0
    assert len(data['clusters']) == 3


# --- 4. stopping mid-compute hands back the paid work, minus the partition ----
def test_cancelling_returns_the_computed_scores_and_no_half_partition(
        tmp_path, monkeypatch):
    mod = _load_child()
    paths = _images(tmp_path, {f'i{i}.jpg': 30 + i for i in range(4)})
    cache = str(tmp_path / 'score_cache.npz')
    sentinel = str(tmp_path / 'stop.flag')

    # Drop the sentinel after the first image, exactly like the parent's Stop.
    real_sig = mod._file_sig
    seen = {'n': 0}

    def _sig(path):
        seen['n'] += 1
        if seen['n'] == 1:
            with open(sentinel, 'w', encoding='utf-8') as f:
                f.write('1')
        return real_sig(path)

    monkeypatch.setattr(mod, '_file_sig', _sig)
    _install_stubs(monkeypatch, mod, [])
    _rc, data = _run_child(mod, monkeypatch,
                           {'images': paths, 'cache': cache,
                            'cancel_file': sentinel, 'style_threshold': 0.6})
    assert data['cancelled'] is True
    assert data['clusters'] is None, 'a half partition is worse than none'
    assert len(data['results']) == 1, 'only what was actually computed'
    assert data['results'][paths[0]]['aesthetic'] == pytest.approx(7.25)
    assert data['cached'] == 1 and data['remaining'] == 3


# ---------------------------------------------------------------------------
# Parent side: what reaches the database.
# ---------------------------------------------------------------------------
def _flat(level=128):
    return Image.new('RGB', (128, 128), (level, level, level))


def _mkbank(client, tmp_path, files, name='B'):
    src = tmp_path / 'src'
    for rel, im in files.items():
        os.makedirs(os.path.dirname(str(src / rel)), exist_ok=True)
        im.save(str(src / rel), 'JPEG', quality=92)
    r = client.post('/api/bank/create', json={'name': name, 'folder': str(src)})
    assert r.status_code == 200, r.get_json()
    return r.get_json()['id']


def _fake_child(tmp_path, body, name='fake_score.py'):
    """A stand-in scoring child: reads the payload, writes ``body(req)``'s JSON.

    ``body`` is literal source pasted into the generated script (``req`` and
    ``images`` are in scope there), so a test can answer with results derived
    from the paths the parent really handed over. No eval anywhere.
    """
    script = tmp_path / name
    script.write_text(
        'import hashlib, json, sys\n'
        'req = json.loads(sys.stdin.read())\n'
        'images = req["images"]\n'
        'with open(req["cache"] + ".seen", "w", encoding="utf-8") as f:\n'
        '    json.dump(req, f)\n'
        f'{body}\n'
        '# Mirror the real child contract: every result is bound to the exact\n'
        '# bytes it measured, including synthetic results used by these tests.\n'
        'for path, result in (out.get("results") or {}).items():\n'
        '    if isinstance(result, dict) and "fingerprint" not in result:\n'
        '        try:\n'
        '            with open(path, "rb") as source:\n'
        '                result["fingerprint"] = hashlib.sha256(source.read()).hexdigest()\n'
        '        except OSError:\n'
        '            result["fingerprint"] = None\n'
        'print(json.dumps(out))\n', encoding='utf-8')
    return str(script)


def _rows(app, bank_id):
    with app.app_context():
        from app.models import BankImage
        return {os.path.basename(r.relpath): r
                for r in BankImage.query.filter_by(bank_id=bank_id).all()}


@pytest.fixture
def scoring_available(monkeypatch):
    from app import capabilities
    monkeypatch.setattr(capabilities, 'probe_bank_scoring',
                        lambda: {'ok': True, 'detail': ''})
    monkeypatch.setattr(capabilities, 'bank_scoring_gpu_available', lambda: False)


def test_score_report_includes_kaloscope_fallback(client, tmp_path, monkeypatch, scoring_available):
    from app.services import image_bank_service as banks

    bank_id = _mkbank(client, tmp_path, {'one.jpg': _flat(30)})
    script = _fake_child(
        tmp_path,
        'out = {"ok": True, "computed": 1, "reused": 0, "style_engine": "clip",\n'
        '       "style_fallback_reason": "Kaloscope model missing, run Setup",\n'
        '       "results": {p: {"state": "ok", "aesthetic": 5.0, "nsfw": 0.2} for p in images},\n'
        '       "clusters": {p: 1 for p in images}}')
    monkeypatch.setattr(banks, '_SCORE_SCRIPT', script)
    assert client.post(f'/api/bank/{bank_id}/score', json={}).status_code == 202
    detail = client.get(f'/api/bank/{bank_id}').get_json()['activity']['detail']
    assert 'Kaloscope model missing, run Setup' in detail


def test_stopping_writes_the_computed_scores_and_leaves_style_alone(
        client, tmp_path, app, monkeypatch, scoring_available):
    """The defect this pass had: an interrupted run reached the disk cache and
    NOT a single row. The style ids must stay exactly as they were."""
    bank_id = _mkbank(client, tmp_path, {'a.jpg': _flat(30), 'b.jpg': _flat(60)})
    with app.app_context():
        from app.extensions import db
        from app.models import BankImage, ImageBank
        from app.services import bank_transfer_metadata as transfer
        bank = db.session.get(ImageBank, bank_id)
        for r in BankImage.query.filter_by(bank_id=bank_id).all():
            r.style_cluster = 7
            # This is trusted current analysis. Without the exact-byte binding,
            # the first hardened pass must (correctly) treat the legacy style id
            # as stale rather than promise to preserve it.
            r.analysis_fingerprint = transfer.content_fingerprint_path(
                os.path.join(bank.source_path, r.relpath))
        db.session.commit()

    from app.services import image_bank_service as banks
    script = _fake_child(tmp_path,
                         'out = {"ok": True, "cancelled": True,\n'
                         '       "cached": 1, "remaining": 1,\n'
                         '       "computed": 1, "reused": 0,\n'
                         '       "results": {images[0]: {"state": "ok",\n'
                         '                               "aesthetic": 6.5,\n'
                         '                               "nsfw": 0.25}},\n'
                         '       "clusters": None}')
    monkeypatch.setattr(banks, '_SCORE_SCRIPT', script)
    assert client.post(f'/api/bank/{bank_id}/score', json={}).status_code == 202

    rows = _rows(app, bank_id)
    first = min(rows, key=lambda n: rows[n].id)
    assert rows[first].aesthetic_score == pytest.approx(6.5)
    assert rows[first].nsfw_score == pytest.approx(0.25)
    assert all(r.style_cluster == 7 for r in rows.values()), \
        'a stopped pass must not rewrite the style partition'
    other = next(n for n in rows if n != first)
    assert rows[other].aesthetic_score is None
    detail = client.get(f'/api/bank/{bank_id}').get_json()['activity']['detail']
    assert 'Stopped' in detail and '1 score saved' in detail and '1 image scored' in detail
    assert 'style groups need a full pass' in detail


def test_a_missing_head_never_blanks_the_scores_already_in_the_bank(
        client, tmp_path, app, monkeypatch, scoring_available):
    """A run where the aesthetic weights fail to download used to wipe every
    aesthetic score in the bank, because the write-back assigned res.get()."""
    bank_id = _mkbank(client, tmp_path, {'a.jpg': _flat(30)})
    with app.app_context():
        from app.extensions import db
        from app.models import BankImage, ImageBank
        from app.services import bank_transfer_metadata as transfer
        bank = db.session.get(ImageBank, bank_id)
        row = BankImage.query.filter_by(bank_id=bank_id).one()
        row.aesthetic_score = 8.0
        row.nsfw_score = 0.1
        row.analysis_fingerprint = transfer.content_fingerprint_path(
            os.path.join(bank.source_path, row.relpath))
        db.session.commit()

    from app.services import image_bank_service as banks
    script = _fake_child(
        tmp_path,
        'out = {"ok": True, "computed": 1, "reused": 0,\n'
        '       "results": {p: {"state": "ok", "nsfw": 0.4} for p in images},\n'
        '       "clusters": {p: 1 for p in images}}')
    monkeypatch.setattr(banks, '_SCORE_SCRIPT', script)
    assert client.post(f'/api/bank/{bank_id}/score', json={}).status_code == 202

    row = _rows(app, bank_id)['a.jpg']
    assert row.aesthetic_score == pytest.approx(8.0), 'kept, not blanked'
    assert row.nsfw_score == pytest.approx(0.4)
    detail = client.get(f'/api/bank/{bank_id}').get_json()['activity']['detail']
    assert 'aesthetic head unavailable' in detail


def test_the_pool_is_the_whole_bank_minus_rejects_and_rescore_is_explicit(
        client, tmp_path, app, monkeypatch, scoring_available):
    bank_id = _mkbank(client, tmp_path, {'keep.jpg': _flat(30),
                                         'bad.jpg': _flat(60)})
    rows = _rows(app, bank_id)
    client.post(f'/api/bank/{bank_id}/images/status',
                json={'ids': [rows['bad.jpg'].id], 'status': 'reject'})

    from app.services import image_bank_service as banks
    script = _fake_child(
        tmp_path,
        'out = {"ok": True, "computed": len(images), "reused": 0,\n'
        '       "results": {p: {"state": "ok", "aesthetic": 5.0, "nsfw": 0.2}\n'
        '                   for p in images},\n'
        '       "clusters": {p: 1 for p in images}}')
    monkeypatch.setattr(banks, '_SCORE_SCRIPT', script)
    cache_seen = None

    assert client.post(f'/api/bank/{bank_id}/score', json={}).status_code == 202
    with app.app_context():
        cache_seen = str(banks._score_cache_path(bank_id)) + '.seen'
    seen = json.loads(pathlib.Path(cache_seen).read_text(encoding='utf-8'))
    assert [os.path.basename(p) for p in seen['images']] == ['keep.jpg']
    assert seen['rescore'] is False
    assert seen['style_engine'] == 'kaloscope' and seen['kaloscope_k'] == 0
    rows = _rows(app, bank_id)
    assert rows['bad.jpg'].aesthetic_score is None      # a reject is never scored
    assert rows['keep.jpg'].aesthetic_score == pytest.approx(5.0)

    # The explicit lane reaches the child; the plain button never does.
    assert client.post(f'/api/bank/{bank_id}/score',
                       json={'rescore': True}).status_code == 202
    seen = json.loads(pathlib.Path(cache_seen).read_text(encoding='utf-8'))
    assert seen['rescore'] is True

    style = {'engine': 'kaloscope', 'kaloscope_k': 8}
    assert client.post(f'/api/bank/{bank_id}/score', json={'style': style}).status_code == 202
    seen = json.loads(pathlib.Path(cache_seen).read_text(encoding='utf-8'))
    assert not seen['rescore'] and seen['kaloscope_k'] == 8
    assert client.get(f'/api/bank/{bank_id}/style-groups').get_json()['kaloscope_k'] == 8


def test_the_closing_line_separates_recomputed_from_reused(
        client, tmp_path, app, monkeypatch, scoring_available):
    """The auto-reject mistake in miniature: a total that looks complete while
    the run did almost nothing. Both numbers must be said."""
    bank_id = _mkbank(client, tmp_path, {'a.jpg': _flat(30), 'b.jpg': _flat(60),
                                         'c.jpg': _flat(90)})
    from app.services import image_bank_service as banks
    script = _fake_child(
        tmp_path,
        'out = {"ok": True, "computed": 1, "reused": 2,\n'
        '       "results": {p: {"state": "ok", "aesthetic": 5.0, "nsfw": 0.2}\n'
        '                   for p in images},\n'
        '       "clusters": {p: 1 for p in images}}')
    monkeypatch.setattr(banks, '_SCORE_SCRIPT', script)
    client.post(f'/api/bank/{bank_id}/score', json={})
    detail = client.get(f'/api/bank/{bank_id}').get_json()['activity']['detail']
    assert 'scored 3 images' in detail
    assert '1 newly computed, 2 reused from cache' in detail


def test_a_pass_with_nothing_to_do_says_so_instead_of_borrowing_a_total(
        client, tmp_path, app, monkeypatch, scoring_available):
    """The one-click tunnel reads its count from the database when a step says
    nothing — so a step that did nothing must not stay silent."""
    bank_id = _mkbank(client, tmp_path, {'a.jpg': _flat(30)})
    rows = _rows(app, bank_id)
    client.post(f'/api/bank/{bank_id}/images/status',
                json={'ids': [rows['a.jpg'].id], 'status': 'reject'})
    from app.services import image_bank_service as banks
    monkeypatch.setattr(banks, '_SCORE_SCRIPT',
                        _fake_child(tmp_path, 'out = {"ok": True}', 'never.py'))
    assert client.post(f'/api/bank/{bank_id}/score', json={}).status_code == 202
    detail = client.get(f'/api/bank/{bank_id}').get_json()['activity']['detail']
    assert 'nothing to score' in detail
    assert 'scored' not in detail.replace('nothing to score', '')


def test_stopping_during_the_write_back_keeps_what_landed(
        client, tmp_path, app, monkeypatch, scoring_available):
    """Stop pressed after the child finished: the rows already written stay
    written, the partition is not touched, and the relaunch is cache-cheap."""
    bank_id = _mkbank(client, tmp_path, {f'i{i}.jpg': _flat(30 + i)
                                         for i in range(4)})
    from app.services import bank_jobs
    from app.services import image_bank_service as banks
    script = _fake_child(
        tmp_path,
        'out = {"ok": True, "computed": len(images), "reused": 0,\n'
        '       "results": {p: {"state": "ok", "aesthetic": 5.0, "nsfw": 0.2}\n'
        '                   for p in images},\n'
        '       "clusters": {p: 1 for p in images}}')
    monkeypatch.setattr(banks, '_SCORE_SCRIPT', script)
    monkeypatch.setattr(banks, '_SCORE_COMMIT_EVERY', 1)

    real_live = banks._live_image
    state = {'n': 0, 'job': None}

    def _live(image_id):
        state['n'] += 1
        if state['n'] == 2 and state['job'] is not None:
            bank_jobs.cancel(bank_id)
        return real_live(image_id)

    monkeypatch.setattr(banks, '_live_image', _live)
    real_start = bank_jobs.start

    def _start(app_, bid, kind, fn, total=0, **kw):
        # Divergence 6: this fork's bank_jobs.start also carries device_label=
        # (which machine ran the pass), which upstream's caller does not know
        # about — accept and forward it rather than pin the exact signature.
        def wrapped(job):
            state['job'] = job
            return fn(job)
        return real_start(app_, bid, kind, wrapped, total=total, **kw)

    monkeypatch.setattr(bank_jobs, 'start', _start)
    client.post(f'/api/bank/{bank_id}/score', json={})

    rows = _rows(app, bank_id)
    written = [r for r in rows.values() if r.aesthetic_score is not None]
    assert 0 < len(written) < 4, 'some rows saved, the rest left for the relaunch'
    assert all(r.style_cluster is None for r in rows.values()), \
        'an interrupted write must not publish a partial partition'
    detail = client.get(f'/api/bank/{bank_id}').get_json()['activity']['detail']
    assert 'Stopped while saving' in detail
    assert 'relaunch finishes from the cache' in detail


def test_a_head_that_failed_says_WHY_not_just_that_it_is_unavailable(
        client, tmp_path, app, monkeypatch, scoring_available):
    """A degraded pass named the head and stopped there: "(aesthetic + NSFW head
    unavailable)". Both heads fetch their weights over the network on first use —
    the LAION MLP from GitHub, the NSFW classifier from Hugging Face — so on an
    install whose container has no egress BOTH go down at once, the pass reports
    "done", every score is empty, and sorting by aesthetic stays greyed out with
    nothing to explain it. The child already knows the exact exception and logs
    it; it was simply never carried back. It now travels in the child's JSON and
    lands in the sentence the user actually reads.

    Reported by @_nofaceman (Discord): "it tells me it completed but the sort
    option remains greyed out"."""
    bank_id = _mkbank(client, tmp_path, {'a.jpg': _flat(30)})
    from app.services import image_bank_service as banks
    script = _fake_child(
        tmp_path,
        'out = {"ok": True, "computed": 1, "reused": 0,\n'
        '       "results": {p: {"state": "ok"} for p in images},\n'
        '       "clusters": {p: 1 for p in images},\n'
        '       "head_errors": {"aesthetic": "URLError: <urlopen error '
        '[Errno -3] Temporary failure in name resolution>",\n'
        '                       "nsfw": "OSError: We couldn\'t connect to '
        'huggingface.co"}}')
    monkeypatch.setattr(banks, '_SCORE_SCRIPT', script)
    assert client.post(f'/api/bank/{bank_id}/score', json={}).status_code == 202

    detail = client.get(f'/api/bank/{bank_id}').get_json()['activity']['detail']
    assert 'aesthetic + NSFW head unavailable' in detail, 'the old sentence stays'
    assert 'name resolution' in detail or 'huggingface.co' in detail, \
        'the cause the child already knew must reach the user'


def test_a_head_failure_with_no_reason_reported_still_reads_cleanly(
        client, tmp_path, app, monkeypatch, scoring_available):
    """An older child, or a head that failed without a message, must not produce
    a dangling "unavailable ()" — the sentence degrades to what it said before."""
    bank_id = _mkbank(client, tmp_path, {'a.jpg': _flat(30)})
    from app.services import image_bank_service as banks
    script = _fake_child(
        tmp_path,
        'out = {"ok": True, "computed": 1, "reused": 0,\n'
        '       "results": {p: {"state": "ok", "nsfw": 0.3} for p in images},\n'
        '       "clusters": {p: 1 for p in images}}')
    monkeypatch.setattr(banks, '_SCORE_SCRIPT', script)
    assert client.post(f'/api/bank/{bank_id}/score', json={}).status_code == 202

    detail = client.get(f'/api/bank/{bank_id}').get_json()['activity']['detail']
    assert 'aesthetic head unavailable' in detail
    assert '()' not in detail and 'unavailable —' not in detail


# --- 5. throughput: timed saves, reduced JPEG decode, the configured budget ---
def test_cache_saves_follow_the_clock_not_every_fifty_images(tmp_path, monkeypatch):
    """Each save rewrites the whole cache, so saving every 50 images made a big
    pass quadratic. Within one save interval only the closing save may run."""
    paths = _images(tmp_path, {f'i{i:03d}.jpg': 20 + i for i in range(120)})
    cache = str(tmp_path / 'score_cache.npz')

    def _count_saves(save_seconds):
        for leftover in (cache, cache + '.count'):
            if os.path.exists(leftover):
                os.remove(leftover)
        mod = _load_child()
        _install_stubs(monkeypatch, mod, [])
        monkeypatch.setattr(mod, 'CACHE_SAVE_SECONDS', save_seconds)
        saves = []
        real = mod._flush_cache
        monkeypatch.setattr(mod, '_flush_cache',
                            lambda p, c: (saves.append(len(c)), real(p, c)))
        rc, data = _run_child(mod, monkeypatch, {'images': paths, 'cache': cache,
                                                 'style_threshold': 0.6})
        assert rc == 0 and data['ok'] and data['computed'] == 120
        return saves

    assert _count_saves(3600) == [120], 'only the closing save inside one interval'
    assert _count_saves(0) == [50, 100, 120], 'an elapsed interval still saves'


def test_large_jpegs_decode_at_a_reduced_scale_and_others_do_not(tmp_path):
    mod = _load_child()
    big_jpg = tmp_path / 'big.jpg'
    big_png = tmp_path / 'big.png'
    Image.new('RGB', (3200, 2400), (90, 90, 90)).save(str(big_jpg), 'JPEG')
    Image.new('RGB', (3200, 2400), (90, 90, 90)).save(str(big_png), 'PNG')
    seen = {}

    def _preprocess(im):
        return im.size

    for path in (big_jpg, big_png):
        out = mod._prepare(str(path), _preprocess, None)
        assert out['error'] is None and out['sig'] and len(out['hash']) == 32
        seen[path.suffix] = out['clip']
    w, h = seen['.jpg']
    assert (w, h) != (3200, 2400), 'a large JPEG must not decode at full size'
    assert min(w, h) >= mod.JPEG_DRAFT_SIDE, 'never below what the models need'
    assert seen['.png'] == (3200, 2400)


def test_prepare_reports_failures_as_data_and_keeps_nsfw_failures_separate(tmp_path):
    mod = _load_child()
    good = _images(tmp_path, {'ok.jpg': 50})[0]

    def _broken_proc(images=None, return_tensors=None):
        raise RuntimeError('processor exploded')

    out = mod._prepare(good, lambda im: 'clip-input', _broken_proc)
    assert out['error'] is None and out['clip'] == 'clip-input'
    assert isinstance(out['nsfw_error'], RuntimeError), \
        'an NSFW preprocessing failure must not cost the image its embedding'

    missing = mod._prepare(str(tmp_path / 'gone.jpg'), lambda im: im, None)
    assert missing['error'] is not None and missing['sig'] == ''


def test_score_worker_receives_the_configured_image_budget(
        client, tmp_path, app, monkeypatch, scoring_available):
    """Without it the worker's guard enforced its shipped 16 Mi-pixel cap and
    failed every image above it that the app itself accepts."""
    bank_id = _mkbank(client, tmp_path, {'a.jpg': _flat(30)})
    with app.app_context():
        import app.config as cfg
        cfg.save_config({'image_input': {'max_pixels': 67108864, 'max_side': 16384}})
    from app.services import image_bank_service as banks
    script = _fake_child(
        tmp_path,
        'import os\n'
        'with open(req["cache"] + ".env", "w", encoding="utf-8") as f:\n'
        '    f.write(os.environ.get("LDS_INFER_MAX_PIXELS", "") + " "\n'
        '            + os.environ.get("LDS_INFER_MAX_SIDE", ""))\n'
        'out = {"ok": True, "results": {}, "clusters": {}}')
    monkeypatch.setattr(banks, '_SCORE_SCRIPT', script)
    assert client.post(f'/api/bank/{bank_id}/score', json={}).status_code == 202
    with app.app_context():
        seen = pathlib.Path(str(banks._score_cache_path(bank_id)) + '.env')
        assert seen.read_text(encoding='utf-8') == '67108864 16384'


def test_one_unreadable_image_does_not_discard_the_style_grouping(
        client, tmp_path, app, monkeypatch, scoring_available):
    """Measured on a 31 893-image bank: 2 269 images refused as too large came
    back without a fingerprint, and the partition check read each of them as
    'changed during the pass' — so 500 computed groups were thrown away and the
    tail reported 2 269 images as changed that had only failed."""
    bank_id = _mkbank(client, tmp_path, {'a.jpg': _flat(30), 'b.jpg': _flat(40),
                                         'c.jpg': _flat(200)})
    from app.services import image_bank_service as banks
    script = _fake_child(
        tmp_path,
        'ok = sorted(images)[:2]\n'
        'bad = sorted(images)[2]\n'
        'res = {p: {"state": "ok", "aesthetic": 6.0, "nsfw": 0.1} for p in ok}\n'
        'res[bad] = {"state": "error", "fingerprint": None}\n'
        'out = {"ok": True, "results": res, "clusters": {ok[0]: 1, ok[1]: 1},\n'
        '       "computed": 3, "reused": 0,\n'
        '       "image_errors": ["BankImageGuardError: too large"]}')
    monkeypatch.setattr(banks, '_SCORE_SCRIPT', script)
    assert client.post(f'/api/bank/{bank_id}/score', json={}).status_code == 202

    rows = _rows(app, bank_id)
    assert rows['a.jpg'].style_cluster == 1 and rows['b.jpg'].style_cluster == 1
    assert rows['c.jpg'].style_cluster is None
    detail = client.get(f'/api/bank/{bank_id}').get_json()['activity']['detail']
    assert 'discarded' not in detail
    assert 'changed' not in detail, 'a failed image is not a changed one'
    assert '1 image failed' in detail


def test_cuda_stop_saves_the_whole_current_batch_and_resume_skips_it(tmp_path, monkeypatch):
    mod = _load_child()
    paths = _images(tmp_path, {f'example-{i}.jpg': i * 10 for i in range(12)})
    cache = str(tmp_path / 'score-cache.npz')
    cancel = tmp_path / 'score.cancel'
    request = {'images': paths, 'cache': cache, 'cancel_file': str(cancel)}
    calls = []
    _install_cuda_batches(monkeypatch, mod, calls)

    def stop_after_first_publication(line):
        if line.startswith('[score] 1/'):
            cancel.write_text('stop', encoding='utf-8')

    monkeypatch.setattr(mod, '_log', stop_after_first_publication)
    rc, stopped = _run_child(mod, monkeypatch, request)
    assert rc == 0 and stopped['cancelled']
    assert stopped['computed'] == 8 and stopped['cached'] == 8 and stopped['remaining'] == 4
    assert len(calls) == 8 and set(mod._load_cache(cache)) == set(paths[:8])
    assert stopped['runtime']['batch_size'] == 8
    cancel.unlink()

    resumed = _load_child()
    calls = []
    _install_cuda_batches(monkeypatch, resumed, calls)
    rc, complete = _run_child(resumed, monkeypatch, request)
    assert rc == 0 and complete['computed'] == 4 and complete['reused'] == 8
    assert len(calls) == 4 and len(complete['clusters']) == 12


def test_cuda_batch_does_not_publish_a_replaced_source(tmp_path, monkeypatch):
    mod = _load_child()
    paths = _images(tmp_path, {f'example-{i}.jpg': i * 10 for i in range(8)})
    cache = str(tmp_path / 'score-cache.npz')

    def replace_first(_entries):
        path = pathlib.Path(paths[0])
        path.write_bytes(path.read_bytes() + b'replacement')

    _install_cuda_batches(monkeypatch, mod, [], after_predict=replace_first)
    rc, data = _run_child(mod, monkeypatch, {'images': paths, 'cache': cache})
    assert rc == 0 and data['computed'] == 8
    assert data['results'][paths[0]]['state'] == 'error'
    assert paths[0] not in mod._load_cache(cache)
    assert all(data['results'][path]['state'] == 'ok' for path in paths[1:])
