import io
from pathlib import Path

import pytest
from PIL import Image, ImageDraw

from app.models import FaceDatasetImage, LoraTestImage
from app.services import face_swap as swap


def png(color):
    out = io.BytesIO()
    Image.new('RGB', (64, 64), color).save(out, 'PNG')
    return out.getvalue()


@pytest.fixture
def ready(app, monkeypatch):
    def masks(paths, folder):
        mask = Image.new('L', (64, 64), 255)
        ImageDraw.Draw(mask).ellipse((16, 4, 48, 40), fill=0)
        mask.save(Path(folder) / 'target.png')
        return {'ok': True, 'results': {p: {'boxes': [[0, 0, 1, 1]], 'state': 'masked'} for p in paths}}

    def enqueue(**kw):
        assert kw['klein_model'] == 'klein-9b.safetensors'
        assert Path(kw['extra_ref_paths'][0]).is_file()
        return 'job'

    monkeypatch.setattr(swap.klein, 'klein_missing_nodes', lambda: [])
    monkeypatch.setattr(swap.klein, 'klein_missing_assets', lambda: [])
    monkeypatch.setattr(swap.klein, 'klein_unet_choices', lambda: ['klein-4b', 'klein-9b.safetensors'])
    monkeypatch.setattr(swap.face_mask, 'generate_face_masks', masks)
    monkeypatch.setattr(swap.klein, 'enqueue_klein_edit', enqueue)
    monkeypatch.setattr(swap.banks, '_await_queue_job', lambda *a: ('completed', 'output', None))
    monkeypatch.setattr(swap.banks, '_fetch_comfy_result', lambda name: png('red'))
    with app.app_context():
        ds = swap.datasets.create_dataset('local', 'Test', 'trigger')
        ds.ref_filename = 'ref.png'
        row = FaceDatasetImage(dataset_id=ds.id, source='imported', filename='target.png',
                               caption='test caption', status='keep', face_score=.7)
        swap.db.session.add(row)
        swap.db.session.commit()
        Path(swap.datasets._img_path(row)).write_bytes(png('blue'))
        Path(swap.datasets._ref_path(ds)).write_bytes(png('green'))
        return ds.id, row.id


def test_swap_undo(client, app, ready):
    did, ident = ready
    url = f'/api/dataset/{did}/image/{ident}/face-swap'
    assert client.post(url).status_code == 200
    with app.app_context():
        row = swap.db.session.get(FaceDatasetImage, ident)
        assert (row.caption, row.status, row.face_score) == ('test caption', 'keep', None)
        with Image.open(swap.datasets._img_path(row)) as image:
            assert image.getpixel((0, 0)) == (0, 0, 255)
            assert image.getpixel((32, 20)) == (255, 0, 0)
    assert client.post(url + '/undo').status_code == 200
    assert client.post(url + '/undo').status_code == 400
    with app.app_context():
        row = swap.db.session.get(FaceDatasetImage, ident)
        assert Path(swap.datasets._img_path(row)).read_bytes() == png('blue')
        assert (row.caption, row.status) == ('test caption', 'keep')


def test_mask_failure_leaves_original(client, app, ready, monkeypatch):
    did, ident = ready
    monkeypatch.setattr(swap.face_mask, 'generate_face_masks', lambda *a: {})
    assert client.post(f'/api/dataset/{did}/image/{ident}/face-swap').status_code == 400
    with app.app_context():
        row = swap.db.session.get(FaceDatasetImage, ident)
        assert not row.face_swap_original
        assert Path(swap.datasets._img_path(row)).read_bytes() == png('blue')


def test_gallery_adds_child_and_retains_source(client, app, ready):
    did, _ = ready
    with app.app_context():
        row = LoraTestImage(dataset_id=did, filename='render.png', status='done',
                            checkpoint='test', strength=1)
        swap.db.session.add(row)
        swap.db.session.commit()
        ident = row.id
        Path(swap.datasets._img_path(row)).write_bytes(png('blue'))
    response = client.post('/api/face-swap', data={
        'target_kind': 'gallery', 'target_id': ident,
        'face_kind': 'file', 'face': (io.BytesIO(png('green')), 'source.png')})
    assert response.status_code == 200
    assert response.get_json()['image']['parent_image_id'] == ident
    with app.app_context():
        row = swap.db.session.get(LoraTestImage, ident)
        assert Path(swap.datasets._img_path(row)).read_bytes() == png('blue')
        assert LoraTestImage.query.count() == 2


def test_file_pair_returns_download_without_gallery_write(client, app, ready):
    import base64
    response = client.post('/api/face-swap', data={
        'target_kind': 'file', 'target': (io.BytesIO(png('blue')), 'target.png'),
        'face_kind': 'file', 'face': (io.BytesIO(png('green')), 'source.png')})
    with Image.open(io.BytesIO(base64.b64decode(response.get_json()['png']))) as result:
        assert result.getpixel((32, 20)) == (255, 0, 0)
    with app.app_context():
        assert not LoraTestImage.query.count()
