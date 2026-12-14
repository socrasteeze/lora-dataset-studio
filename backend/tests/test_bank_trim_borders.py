"""Trim borders: the flat-fill bars flag, trimmed as one undoable crop."""
import os

from PIL import Image

from test_bank_crop_and_improve import _ids, _row
from test_bank_provenance import _scan


def _noise(w, h):
    return Image.frombytes('RGB', (w, h), os.urandom(w * h * 3))


def _padded(im, fill, **pad):
    out = Image.new('RGB', (im.width + pad.get('left', 0) + pad.get('right', 0),
                            im.height + pad.get('top', 0) + pad.get('bottom', 0)), fill)
    out.paste(im, (pad.get('left', 0), pad.get('top', 0)))
    return out


def _bank(client, tmp_path):
    src = tmp_path / 'src'
    os.makedirs(src)
    photo = _noise(200, 150)
    photo.save(src / 'a_white.png')
    _padded(photo, (255, 255, 255), top=30, bottom=30).save(src / 'b_white.png')
    _padded(photo, (0, 0, 0), left=20, right=20).save(src / 'c_black.png')
    r = client.post('/api/bank/create', json={'name': 'TRIM', 'folder': str(src)})
    assert r.status_code == 200, r.get_json()
    return r.get_json()['id'], photo


def _sizes(app, bank_id):
    out = {}
    with app.app_context():
        for i in _ids(app, bank_id):
            row = _row(app, i)
            out[os.path.basename(row.relpath)] = (i, row.width, row.height)
    return out


def test_bulk_trim_walks_flagged_and_undo_restores(client, app, tmp_path):
    bank_id, photo = _bank(client, tmp_path)
    _scan(client, bank_id)
    before = _sizes(app, bank_id)
    assert before['b_white.png'][1:] == (200, 210)
    response = client.post(f'/api/bank/{bank_id}/trim-borders', json={})
    assert response.status_code == 202
    assert response.json['ok'] and response.json['total'] == 2
    activity = client.get(f'/api/bank/{bank_id}/activity').json['activity']
    assert activity['kind'] == 'trim_borders'
    assert activity['finished'] and not activity['error']
    assert activity['done'] == activity['total'] == 2
    assert activity['detail'] == '2 image(s) trimmed'
    after = _sizes(app, bank_id)
    assert after['b_white.png'][1:] == (200, 150)
    assert after['c_black.png'][1:] == (200, 150)
    assert after['a_white.png'][1:] == (200, 150)
    empty = client.post(f'/api/bank/{bank_id}/trim-borders', json={})
    assert empty.status_code == 202 and empty.json['total'] == 0
    assert client.get(f'/api/bank/{bank_id}/activity').json['activity']['detail'] == 'Nothing to trim'
    # A pure cut: the kept pixels are the original ones.
    with app.app_context():
        from app.routes.bank import LOCAL_USER
        from app.services import image_bank_service as banks
        row = _row(app, before['b_white.png'][0])
        bank = banks.get_bank(LOCAL_USER, bank_id)
        got = Image.open(banks.resolved_image_path(bank, row)).convert('RGB')
        assert got.tobytes() == photo.tobytes()
        assert row.edit_method == 'crop'
    ids = [before['b_white.png'][0], before['c_black.png'][0]]
    u = client.post(f'/api/bank/{bank_id}/edits/undo', json={'image_ids': ids})
    assert u.status_code == 200, u.get_json()
    with app.app_context():
        assert _row(app, ids[0]).edit_method is None


def test_bulk_trim_stops_between_images(client, tmp_path, monkeypatch):
    from app.services import bank_jobs

    bank_id, _ = _bank(client, tmp_path)
    _scan(client, bank_id)
    bump = bank_jobs.bump

    def stop_after_first(job):
        bump(job)
        bank_jobs.cancel(bank_id)

    monkeypatch.setattr(bank_jobs, 'bump', stop_after_first)
    response = client.post(f'/api/bank/{bank_id}/trim-borders', json={})
    assert response.status_code == 202
    activity = client.get(f'/api/bank/{bank_id}/activity').json['activity']
    assert activity['finished'] and activity['cancelled']
    assert (activity['done'], activity['total']) == (1, 2)
    assert activity['detail'] == 'Stopped. 1 image(s) trimmed'


def test_trim_by_image_ids_and_nothing_to_trim(client, app, tmp_path):
    bank_id, _ = _bank(client, tmp_path)
    sizes = _sizes(app, bank_id)
    d = client.post(f'/api/bank/{bank_id}/trim-borders',
                    json={'image_ids': [sizes['a_white.png'][0], sizes['b_white.png'][0]]}).get_json()
    assert (d['trimmed'], d['skipped']) == (1, 1)
    assert d['images'][0]['id'] == sizes['b_white.png'][0]
