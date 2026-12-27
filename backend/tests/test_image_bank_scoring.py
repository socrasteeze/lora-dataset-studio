"""🗃️ Image bank V2 — aesthetic/NSFW/style scoring, overlaid-watermark scan and
subfolder scoping. The heavy ML runs in a dedicated subprocess/venv; here we
exercise the parts that don't need torch or Ollama: the read-time score flags
(persisted scores → verdicts against the live thresholds), the facets, the
aesthetic-aware keep-best, the gates, and the graceful degradation when an extra
is absent. Background jobs run inline under TESTING (see bank_jobs.start)."""

from bank_queue_assertions import assert_failed_job, assert_waiting_job
import importlib.util
import os
import pathlib

import pytest
from PIL import Image


# --- factories (mirror test_image_bank) --------------------------------------
def _save(path, im):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if path.lower().endswith(('.jpg', '.jpeg')):
        im.save(path, 'JPEG', quality=92)
    else:
        im.save(path)


def _flat(size=128, value=128):
    return Image.new('RGB', (size, size), (value, value, value))


def _photo(size=256):
    """Smooth gradient + a disc — stable dHash across resizes (for dup groups)."""
    im = Image.new('L', (size, size))
    c, r2 = size / 2, (size / 3) ** 2
    im.putdata([min(255, int(150 * x / size + 50 * y / size)
                    + (80 if (x - c) ** 2 + (y - c) ** 2 < r2 else 0))
                for y in range(size) for x in range(size)])
    return im.convert('RGB')


def _mkbank(client, tmp_path, files, name='B'):
    src = tmp_path / 'src'
    for rel, im in files.items():
        _save(str(src / rel), im)
    r = client.post('/api/bank/create', json={'name': name, 'folder': str(src)})
    assert r.status_code == 200, r.get_json()
    return r.get_json()['id'], src


def _set_scores(app, bank_id, **by_name):
    """Write byte-bound raw scores straight onto rows, keyed by basename."""
    with app.app_context():
        from app.extensions import db
        from app.models import BankImage, ImageBank
        from app.services import bank_transfer_metadata as transfer
        from app.services import image_bank_service as banks
        bank = db.session.get(ImageBank, bank_id)
        rows = {os.path.basename(r.relpath): r
                for r in BankImage.query.filter_by(bank_id=bank_id).all()}
        for name, vals in by_name.items():
            row = rows[name]
            for k, v in vals.items():
                setattr(row, k, v)
            row.analysis_fingerprint = transfer.content_fingerprint_path(
                banks.analysis_image_path(bank, row))
            row.watermark_fingerprint = transfer.content_fingerprint_path(
                banks.abs_image_path(bank, row))
        db.session.commit()


def _by_name(client, bank_id, **params):
    q = '&'.join(f'{k}={v}' for k, v in params.items())
    url = f'/api/bank/{bank_id}/images' + (f'?{q}' if q else '')
    return {i['name']: i for i in client.get(url).get_json()['images']}


# --- read-time score flags ---------------------------------------------------
def test_cached_style_regroup(client, tmp_path, app):
    import numpy as np
    from infer import bank_score_infer as score
    from app.services import image_bank_service as banks, bank_jobs
    bank_id, src = _mkbank(client, tmp_path, {'one.png': _flat(), 'two.png': _photo()})
    _set_scores(app, bank_id, **{name: {'style_cluster': 1}
                                 for name in ('one.png', 'two.png')})
    url = f'/api/bank/{bank_id}/style-groups'
    params = {'engine': 'kaloscope', 'kaloscope_k': 2}
    assert not client.get(url).get_json()['kaloscope_ready']
    for invalid in ({'engine': 'unknown'}, {**params, 'kaloscope_k': -1},
                    {**params, 'kaloscope_k': True}):
        assert client.post(url + '/regroup', json=invalid).status_code == 400
    assert 'Score' in client.post(url + '/regroup', json=params).get_json()['error']
    with app.app_context():
        folder = banks._bank_dir(bank_id)
        folder.mkdir(parents=True, exist_ok=True)
        paths = [str(src / name) for name in ('one.png', 'two.png')]
        for name, vectors in ((score.KALOSCOPE_CACHE, np.eye(2, 256)),
                              ('score_cache.npz', np.ones((2, 768)))):
            score._save_cache(str(folder / name), {
                p: ('ok', None, None, vec, score._file_sig(p), score._file_hash(p))
                for p, vec in zip(paths, vectors)})
        with bank_jobs.mutation_lease(bank_id, 'score'):
            assert client.post(url + '/regroup', json=params).status_code == 409
    result = client.post(url + '/regroup', json=params).get_json()
    assert result['kaloscope_ready'] and result['total'] == 2
    result = client.post(url + '/regroup', json={'engine': 'clip'}).get_json()
    assert result['engine'] == 'clip' and result['total'] == 1
    assert client.get(url).get_json()['kaloscope_k'] == 2
    _save(paths[0], _flat(value=12))
    assert not client.get(url).get_json()['kaloscope_ready']
    assert client.post(url + '/regroup', json=params).status_code == 400


def test_score_flags_are_read_time_and_retunable(client, tmp_path, app):
    bank_id, _ = _mkbank(client, tmp_path, {
        'nice.jpg': _flat(), 'ugly.jpg': _flat(200),
        'porn.jpg': _flat(50), 'marked.jpg': _flat(90)})
    _set_scores(app, bank_id,
                **{'nice.jpg': {'aesthetic_score': 7.5, 'nsfw_score': 0.01},
                   'ugly.jpg': {'aesthetic_score': 3.0, 'nsfw_score': 0.02},
                   'porn.jpg': {'aesthetic_score': 6.0, 'nsfw_score': 0.95},
                   'marked.jpg': {'watermark_state': 'detected'}})
    by = _by_name(client, bank_id)
    assert 'low_aesthetic' in by['ugly.jpg']['flags']       # 3.0 < default 5.0
    assert 'low_aesthetic' not in by['nice.jpg']['flags']
    assert 'nsfw' in by['porn.jpg']['flags']                # 0.95 > default 0.5
    assert 'nsfw' not in by['nice.jpg']['flags']
    assert 'watermark' in by['marked.jpg']['flags']
    payload = client.get(f'/api/bank/{bank_id}').get_json()
    assert payload['flags']['low_aesthetic'] == 1
    assert payload['flags']['nsfw'] == 1
    assert payload['flags']['watermark'] == 1
    assert payload['counts']['scored'] == 3                 # nice/ugly/porn scored
    assert payload['counts']['watermark_scanned'] == 1
    # Retuning a threshold re-sorts the bank with NO rescan.
    with app.app_context():
        import app.config as cfg
        cfg.save_config({'bank': {'aesthetic_min': 6.5}})
    by = _by_name(client, bank_id)
    assert 'low_aesthetic' in by['porn.jpg']['flags']       # 6.0 < 6.5 now
    assert 'low_aesthetic' not in by['nice.jpg']['flags']   # 7.5 still above


def test_null_score_is_not_below_threshold(client, tmp_path, app):
    """An unscored image (NULL) must never count as low_aesthetic/nsfw."""
    bank_id, _ = _mkbank(client, tmp_path, {'a.jpg': _flat(), 'b.jpg': _flat(9)})
    _set_scores(app, bank_id, **{'a.jpg': {'aesthetic_score': 2.0}})
    payload = client.get(f'/api/bank/{bank_id}').get_json()
    assert payload['flags']['low_aesthetic'] == 1           # only the scored one
    by = _by_name(client, bank_id)
    assert by['b.jpg']['flags'] == [] or 'low_aesthetic' not in by['b.jpg']['flags']


def test_filter_by_score_flag_orders_worst_first(client, tmp_path, app):
    bank_id, _ = _mkbank(client, tmp_path, {
        'a.jpg': _flat(), 'b.jpg': _flat(60), 'c.jpg': _flat(200)})
    _set_scores(app, bank_id,
                **{'a.jpg': {'aesthetic_score': 2.0}, 'b.jpg': {'aesthetic_score': 4.0},
                   'c.jpg': {'aesthetic_score': 8.0}})
    r = client.get(f'/api/bank/{bank_id}/images?flag=low_aesthetic').get_json()
    assert [i['name'] for i in r['images']] == ['a.jpg', 'b.jpg']   # worst first, c out


def test_apply_flags_rejects_nsfw_pending_only(client, tmp_path, app):
    bank_id, _ = _mkbank(client, tmp_path, {'a.jpg': _flat(), 'b.jpg': _flat(50)})
    _set_scores(app, bank_id, **{'b.jpg': {'nsfw_score': 0.9}})
    r = client.post(f'/api/bank/{bank_id}/apply-flags', json={'flags': ['nsfw']})
    assert r.get_json()['rejected'] == {'nsfw': 1}
    by = _by_name(client, bank_id)
    assert by['b.jpg']['status'] == 'reject'
    assert by['b.jpg']['reject_reason'] == 'nsfw'
    assert by['a.jpg']['status'] == 'pending'


# --- style clusters ----------------------------------------------------------
def test_style_cluster_orders_by_size():
    np = pytest.importorskip('numpy')
    spec = importlib.util.spec_from_file_location(
        'bank_score_infer',
        pathlib.Path(__file__).resolve().parents[1] / 'infer' / 'bank_score_infer.py')
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    v1 = np.array([1.0] + [0.0] * 767, dtype='float32')
    v2 = np.array([0.0, 1.0] + [0.0] * 766, dtype='float32')
    cache = {'p1': ('ok', 6.0, 0.1, v1), 'p2': ('ok', 6.0, 0.1, v1),
             'p3': ('ok', 6.0, 0.1, v1), 'p4': ('ok', 6.0, 0.1, v2),
             'p5': ('ok', 6.0, 0.1, v2), 'p6': ('error', None, None, v2 * 0)}
    out = mod._cluster_style(list(cache), cache, 0.6)
    assert out['p1'] == out['p2'] == out['p3'] == 1         # biggest cluster = id 1
    assert out['p4'] == out['p5'] == 2
    assert 'p6' not in out                                  # errored/zero emb → no cluster


def test_kmeans_style_splits_a_chain_union_find_merges():
    """A chain of near-neighbours: union-find at 0.6 merges it end to end,
    k-means with k=2 splits it into its two ends."""
    np = pytest.importorskip('numpy')
    spec = importlib.util.spec_from_file_location(
        'bank_score_infer',
        pathlib.Path(__file__).resolve().parents[1] / 'infer' / 'bank_score_infer.py')
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    cache = {}
    for i in range(10):                       # 0°..90° in 10° steps: cos 10° ≈ 0.98
        a = np.deg2rad(i * 10)
        v = np.array([np.cos(a), np.sin(a)] + [0.0] * 766, dtype='float32')
        cache[f'p{i}'] = ('ok', 6.0, 0.1, v)
    cache['bad'] = ('error', None, None, np.zeros(768, dtype='float32'))
    chained = mod._cluster_style(list(cache), cache, 0.6)
    assert len(set(chained.values())) == 1    # the whole chain is one group
    out = mod._kmeans_style(list(cache), cache, 2)
    assert 'bad' not in out
    assert sorted(set(out.values())) == [1, 2]
    assert out['p0'] != out['p9']
    assert out['p0'] == out['p1'] and out['p8'] == out['p9']
    assert out == mod._kmeans_style(list(cache), cache, 2)   # reproducible
    # k larger than the pool clamps instead of failing.
    assert len(set(mod._kmeans_style(list(cache), cache, 50).values())) <= 10
    assert mod._kmeans_style(list(cache), cache, 2, should_stop=lambda: True) is None


def test_style_clusters_in_payload_and_filter(client, tmp_path, app):
    bank_id, _ = _mkbank(client, tmp_path, {
        'a.jpg': _flat(), 'b.jpg': _flat(60), 'c.jpg': _flat(200)})
    _set_scores(app, bank_id, **{'a.jpg': {'style_cluster': 1}, 'b.jpg': {'style_cluster': 1},
                                 'c.jpg': {'style_cluster': 2}})
    payload = client.get(f'/api/bank/{bank_id}').get_json()
    assert [(c['id'], c['size']) for c in payload['style_clusters']] == [(1, 2), (2, 1)]
    r = client.get(f'/api/bank/{bank_id}/images?style=1').get_json()
    assert {i['name'] for i in r['images']} == {'a.jpg', 'b.jpg'}


def test_bank_payload_counts_tagged_images_for_the_tag_filter(client, tmp_path, app):
    """The workspace shows the 🔖 tag filter only when counts.tagged > 0; the
    payload never carried it, so a tagged bank never offered the filter."""
    bank_id, _ = _mkbank(client, tmp_path, {'a.jpg': _flat(), 'b.jpg': _flat(60),
                                            'c.jpg': _flat(200)})
    assert client.get(f'/api/bank/{bank_id}').get_json()['counts']['tagged'] == 0
    _set_scores(app, bank_id, **{'a.jpg': {'tags_state': 'ok', 'tags': '1girl'},
                                 'b.jpg': {'tags_state': 'error'}})
    assert client.get(f'/api/bank/{bank_id}').get_json()['counts']['tagged'] == 1


def test_style_groups_browser_lists_every_group_past_the_rail_cap(client, tmp_path, app):
    """The rail stops at the 40 biggest groups; a k-means pass makes hundreds."""
    files = {f'{i:02d}.jpg': _flat(64, i) for i in range(45)}
    files.update({'best.jpg': _flat(64, 250), 'gone.jpg': _flat(64, 251)})
    bank_id, _ = _mkbank(client, tmp_path, files)
    scores = {f'{i:02d}.jpg': {'style_cluster': i + 1, 'aesthetic_score': 5.0}
              for i in range(45)}
    scores['best.jpg'] = {'style_cluster': 1, 'aesthetic_score': 8.0}
    scores['gone.jpg'] = {'style_cluster': 1, 'aesthetic_score': 9.5, 'status': 'reject'}
    _set_scores(app, bank_id, **scores)
    assert len(client.get(f'/api/bank/{bank_id}').get_json()['style_clusters']) == 40

    data = client.get(f'/api/bank/{bank_id}/style-groups').get_json()
    assert data['total'] == 45 and len(data['groups']) == 45
    first = data['groups'][0]
    assert (first['id'], first['size'], first['rejected']) == (1, 3, 1)
    assert first['aesthetic'] == 6.5, 'mean over non-rejected scored members'
    by_name = {i['name']: i['id'] for i in
               client.get(f'/api/bank/{bank_id}/images?style=1').get_json()['images']}
    assert first['preview_ids'] == [by_name['best.jpg'], by_name['00.jpg']], \
        'nicest kept member first; a rejected one never previews'
    assert client.get('/api/bank/999999/style-groups').status_code == 404


# --- subfolder scoping -------------------------------------------------------
def test_subfolders_facet_and_filter(client, tmp_path):
    bank_id, _ = _mkbank(client, tmp_path, {
        'chatA/1.jpg': _flat(), 'chatA/2.jpg': _flat(),
        'chatB/1.jpg': _flat(), 'root.jpg': _flat()})
    facet = client.get(f'/api/bank/{bank_id}/subfolders').get_json()
    assert {s['name']: s['count'] for s in facet['subfolders']} == \
        {'chatA': 2, 'chatB': 1, '': 1}
    assert facet['total'] == 4
    scoped = client.get(f'/api/bank/{bank_id}/images?subfolder=chatA').get_json()
    assert scoped['total'] == 2
    assert all(i['subfolder'] == 'chatA' for i in scoped['images'])
    root = client.get(f'/api/bank/{bank_id}/images?subfolder=').get_json()
    assert [i['name'] for i in root['images']] == ['root.jpg']


def test_subfolder_facet_orders_months_then_names(client, tmp_path):
    bank_id, _ = _mkbank(client, tmp_path, {
        'instagram/1.jpg': _flat(), 'instagram/2.jpg': _flat(),
        'instagram/3.jpg': _flat(), '2025-05/1.jpg': _flat(),
        '2025-05/2.jpg': _flat(), '_unmatched/1.jpg': _flat(),
        '2025-01/1.jpg': _flat(), '2024-07/1.jpg': _flat(),
        '2025-13/1.jpg': _flat(), 'root.jpg': _flat(),
    })
    url = f'/api/bank/{bank_id}'
    expected = {'total': 10, 'subfolders': [
        {'name': '', 'count': 1},
        {'name': '2024-07', 'count': 1},
        {'name': '2025-01', 'count': 1},
        {'name': '2025-05', 'count': 2},
        {'name': '2025-13', 'count': 1},
        {'name': '_unmatched', 'count': 1},
        {'name': 'instagram', 'count': 3},
    ]}
    assert client.get(f'{url}/subfolders').get_json() == expected
    for folder in expected['subfolders']:
        scoped = client.get(f'{url}/images', query_string={'subfolder': folder['name']})
        assert scoped.get_json()['total'] == folder['count']
        assert client.get(f'{url}/subfolders').get_json() == expected


# --- aesthetic-aware keep-best ----------------------------------------------
def test_keep_best_prefers_aesthetic_when_scored(client, tmp_path, app):
    big = _photo(256)
    small = big.resize((96, 96), Image.LANCZOS)             # same content, downscaled
    bank_id, _ = _mkbank(client, tmp_path, {'orig.jpg': big, 'copy.jpg': small})
    client.post(f'/api/bank/{bank_id}/scan', json={})
    # Give the SMALLER copy the higher aesthetic — it must now win keep-best,
    # overriding the resolution heuristic.
    _set_scores(app, bank_id, **{'orig.jpg': {'aesthetic_score': 2.0},
                                 'copy.jpg': {'aesthetic_score': 8.0}})
    groups = client.get(f'/api/bank/{bank_id}/dup-groups').get_json()['groups']
    assert len(groups) == 1
    best = next(i for i in groups[0]['images'] if i['id'] == groups[0]['best_id'])
    assert best['name'] == 'copy.jpg'


# --- gates -------------------------------------------------------------------
def test_score_stays_failed_when_extra_absent(client, tmp_path, monkeypatch):
    bank_id, _ = _mkbank(client, tmp_path, {'a.jpg': _flat()})
    from app import capabilities
    monkeypatch.setattr(capabilities, 'probe_bank_scoring',
                        lambda: {'ok': False, 'detail': 'import failed'})
    r = client.post(f'/api/bank/{bank_id}/score', json={})
    error = assert_failed_job(client, bank_id, r)
    assert 'bank scoring' in error


def test_watermark_stays_failed_when_model_absent(client, tmp_path, monkeypatch):
    bank_id, _ = _mkbank(client, tmp_path, {'a.jpg': _flat()})
    from app import capabilities
    monkeypatch.setattr(capabilities, 'probe_ollama_model',
                        lambda *a, **k: {'ok': False, 'detail': 'not pulled'})
    r = client.post(f'/api/bank/{bank_id}/watermark', json={})
    error = assert_failed_job(client, bank_id, r)
    assert 'vision model' in error


def test_score_waits_when_gpu_busy_and_the_pass_wants_the_gpu(
        client, tmp_path, monkeypatch):
    bank_id, _ = _mkbank(client, tmp_path, {'a.jpg': _flat()})
    from app import capabilities
    from app.services import image_bank_service as banks
    monkeypatch.setattr(capabilities, 'probe_bank_scoring', lambda: {'ok': True, 'detail': ''})
    monkeypatch.setattr(capabilities, 'bank_scoring_gpu_available', lambda: True)
    monkeypatch.setattr(banks, '_gpu_busy_reason', lambda: 'training is running on the GPU')
    r = client.post(f'/api/bank/{bank_id}/score', json={})
    assert_waiting_job(client, bank_id, r)


def test_a_cpu_scoring_pass_is_not_blocked_by_a_busy_gpu(
        client, tmp_path, monkeypatch):
    """The scoring extra ships CPU-only torch, so the usual pass never touches
    the card. Making it wait for a training run to finish would cost an hour of
    work for nothing — and the pass no longer takes the GPU window either."""
    bank_id, _ = _mkbank(client, tmp_path, {'a.jpg': _flat()})
    from app import capabilities
    from app.services import bank_jobs
    from app.services import image_bank_service as banks
    monkeypatch.setattr(capabilities, 'probe_bank_scoring', lambda: {'ok': True, 'detail': ''})
    monkeypatch.setattr(capabilities, 'bank_scoring_gpu_available', lambda: False)
    monkeypatch.setattr(banks, '_gpu_busy_reason', lambda: 'training is running on the GPU')
    monkeypatch.setattr(bank_jobs, 'start', lambda *a, **k: 'job')
    r = client.post(f'/api/bank/{bank_id}/score', json={})
    assert r.status_code == 202, r.get_json()


# --- watermark pass (mocked detector — hermetic) -----------------------------
def test_watermark_job_marks_and_leaves_untouched(client, tmp_path, app, monkeypatch):
    # PNG keeps the flat pixel values exact so the fake detector can key off the
    # image content (row scan order is os.walk's, not our dict's — don't assume it).
    bank_id, _ = _mkbank(client, tmp_path, {
        'm.png': _flat(value=128), 'clean.png': _flat(value=60),
        'down.png': _flat(value=90)})
    from app import capabilities
    from app.services import vision_ollama
    monkeypatch.setattr(capabilities, 'probe_ollama_model', lambda *a, **k: {'ok': True})

    def fake_describe(image_bytes, *a, **k):
        import io
        v = Image.open(io.BytesIO(image_bytes)).convert('L').getpixel((0, 0))
        if v == 128:      # m → a present box
            return '{"present": true, "y1": 100, "x1": 100, "y2": 300, "x2": 300}'
        if v == 60:       # clean → a clean answer
            return '{"present": false}'
        return ''         # down → EMPTY (Ollama unreachable): must be left for a retry

    monkeypatch.setattr(vision_ollama, 'describe_image_ollama', fake_describe)
    monkeypatch.setattr(vision_ollama, 'unload_vision_model', lambda *a, **k: True)
    r = client.post(f'/api/bank/{bank_id}/watermark', json={})
    assert r.status_code == 202
    payload = client.get(f'/api/bank/{bank_id}').get_json()
    assert payload['activity']['finished'] is True
    assert payload['activity']['error'] is None
    by = _by_name(client, bank_id)
    assert by['m.png']['watermark_state'] == 'detected'
    assert 'watermark' in by['m.png']['flags']
    assert by['clean.png']['watermark_state'] == 'none'
    assert by['down.png']['watermark_state'] is None        # left for a retry
    assert payload['counts']['watermark_scanned'] == 2
    assert payload['flags']['watermark'] == 1


# --- score pass degradation (real subprocess, no torch) ----------------------
def test_score_pass_surfaces_missing_ml_deps(client, tmp_path, monkeypatch):
    """With the capability faked available but the ML stack genuinely absent, the
    score subprocess must fail LOUDLY (a job error the UI shows), never silently."""
    if importlib.util.find_spec('open_clip') is not None:
        pytest.skip('open_clip present — the subprocess would attempt a real load')
    bank_id, _ = _mkbank(client, tmp_path, {'a.jpg': _flat()})
    from app import capabilities
    monkeypatch.setattr(capabilities, 'probe_bank_scoring', lambda: {'ok': True})
    r = client.post(f'/api/bank/{bank_id}/score', json={})
    assert r.status_code == 202
    act = client.get(f'/api/bank/{bank_id}').get_json()['activity']
    assert act['finished'] is True
    assert act['error']
    assert any(s in act['error']
               for s in ('ML deps', 'No module', 'open_clip', 'torch'))
