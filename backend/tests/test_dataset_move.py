import json
import os
import stat
from pathlib import Path

import pytest

from app import config, models
from app.creation_destinations import folder_name
from app.extensions import db
from app.services import dataset_activity, dataset_move, face_dataset_service, lora_training, path_guard, trash
from app.services.dataset_storage import dataset_path


@pytest.fixture
def sample(app, tmp_path):
    with app.app_context():
        ds = face_dataset_service.create_dataset('local', 'Example', 'sample')
        ds.storage_root = str(tmp_path / 'original')
        ds.storage_basename = f'LDS{ds.id:04d}'
        db.session.commit()
        source = Path(dataset_path(ds.id)).resolve()
        (source / 'nested').mkdir(parents=True)
        (source / 'nested' / 'file-01.bin').write_bytes(b'abcd')
        (source / 'file-02.txt').write_bytes(b'ef')
        return ds.id, source


def _move(client, sample, parent, **options):
    return client.post(f'/api/dataset/{sample[0]}/move', json={'parent': str(parent), **options})


def test_preview_reports_the_move_without_creating_parent(app, client, sample, tmp_path):
    dataset_id, source = sample
    parent = tmp_path / 'destination'
    response = _move(client, sample, parent)
    assert response.status_code == 200
    assert response.json == {
        'from': str(source), 'to': str(parent / source.name), 'same_drive': True,
        'files': 2, 'bytes': 6, 'rows': 1,
    }
    assert source.is_dir() and not parent.exists()
    with app.app_context():
        assert Path(dataset_path(dataset_id)) == source


def test_move_rewrites_stored_paths_and_keeps_relative_paths(app, client, sample, tmp_path):
    dataset_id, source = sample
    parent = tmp_path / 'destination'
    new = parent / source.name
    old_value = str(source / 'nested' / 'file-01.bin')
    if os.name == 'nt':
        old_value = old_value.swapcase().replace('\\', '/')
    boundary = str(source.with_name(source.name + '-other') / 'file-01.bin')
    with app.app_context():
        ds = db.session.get(models.FaceDataset, dataset_id)
        entries = [
            ds,
            models.FaceDatasetImage(dataset_id=dataset_id, filename='file-02.txt', status='keep'),
            models.LoraTestImage(dataset_id=dataset_id, checkpoint='model', strength=1, status='done'),
            models.TrainingRunRecord(dataset_id=dataset_id, family='zimage', source='local',
                                     fingerprint='a', version=1),
            models.PeerTrainingRun(dataset_id=dataset_id, status='done'),
            models.CloudTrainingRun(dataset_id=dataset_id, status='done'),
            models.DatasetCheckpointStar(dataset_id=dataset_id, path=old_value),
            models.TrainingPreset(name='Example', train_type='zimage'),
            models.ImageGenerationQueue(job_id='example', status='completed'),
            models.ClusterJob(job_id='example', device_id='example', kind='comfy', status='done'),
            models.ImageSourceJob(user_id='local', provider='example', url='https://example.invalid',
                                  destination='dataset', target_id=dataset_id),
        ]
        db.session.add_all(entries)
        db.session.flush()
        asset = models.ImageSourceAsset(job_id=entries[-1].id, source_key='example',
                                        url='https://example.invalid', kind='image')
        db.session.add(asset)
        entries.append(asset)
        for row, (model, scalar, encoded) in zip(entries, dataset_move._PATH_COLUMNS, strict=True):
            assert isinstance(row, model)
            for field in scalar.split():
                setattr(row, field, old_value)
            for field in encoded.split():
                setattr(row, field, json.dumps({'paths': [old_value, boundary, 'file-02.txt']}))
        db.session.commit()

    response = _move(client, sample, parent, confirm=True)
    assert response.status_code == 200 and response.json['rows'] == len(entries)
    assert not source.exists()
    assert (new / 'nested' / 'file-01.bin').read_bytes() == b'abcd'
    assert (new / 'file-02.txt').read_bytes() == b'ef'
    with app.app_context():
        for model, scalar, encoded in dataset_move._PATH_COLUMNS:
            row = model.query.one()
            for field in scalar.split():
                assert Path(getattr(row, field)) == new / 'nested' / 'file-01.bin'
            for field in encoded.split():
                paths = json.loads(getattr(row, field))['paths']
                assert Path(paths[0]) == new / 'nested' / 'file-01.bin'
                assert paths[1:] == [boundary, 'file-02.txt']
        assert models.FaceDatasetImage.query.one().filename == 'file-02.txt'
        assert Path(dataset_path(dataset_id)) == new
        assert models.FaceDataset.query.one().name == 'Example'
        assert models.FaceDataset.query.one().storage_root == str(parent)
        assert models.FaceDataset.query.one().storage_basename == source.name
        assert path_guard.dataset_folder_conflict(new / 'nested')['dataset_id'] == dataset_id
        assert path_guard.dataset_folder_conflict(parent / 'unrelated') is None
    assert client.get(f'/api/dataset/{dataset_id}').json['storage_path'] == str(new)
    assert client.get('/api/dataset/list').json['datasets'][0]['storage_path'] == str(new)


@pytest.mark.parametrize('legacy_name', ('1', '00001', 'LDS0001'))
def test_legacy_move_pins_the_lds_basename(app, client, sample, tmp_path, monkeypatch, legacy_name):
    dataset_id, source = sample
    legacy = source.with_name(legacy_name)
    if legacy != source:
        source.rename(legacy)
    monkeypatch.setattr(config, 'dataset_images_root', lambda create=False: source.parent)
    with app.app_context():
        ds = db.session.get(models.FaceDataset, dataset_id)
        ds.storage_basename = ds.storage_root = None
        db.session.commit()
    parent = tmp_path / 'destination'
    result = _move(client, sample, parent, confirm=True)
    assert result.status_code == 200
    assert Path(result.json['to']) == parent / f'LDS{dataset_id:04d}'
    assert not legacy.exists()


def test_rename_folder_uses_saved_name_and_immutable_identity(client, sample):
    dataset_id, source = sample
    settings = client.post(f'/api/dataset/{dataset_id}/settings', json={'name': 'Updated'})
    assert settings.status_code == 200
    response = _move(client, sample, source.parent, rename_folder=True, confirm=True)
    assert response.status_code == 200
    detail = client.get(f'/api/dataset/{dataset_id}').json
    expected = folder_name('Updated', detail['folder_category'], 'LDS', dataset_id)
    assert Path(response.json['to']) == source.with_name(expected)
    assert detail['name'] == 'Updated'


def test_backup_counts_a_moved_folder_under_the_default_root_once(app, client, sample, tmp_path, monkeypatch):
    from app.services import full_backup

    root = tmp_path / 'default'
    monkeypatch.setattr(config, 'dataset_images_root', lambda create=False: root)
    assert _move(client, sample, root, confirm=True).status_code == 200
    visited = []

    def measure(path):
        visited.append(Path(path))
        return 0

    monkeypatch.setattr(full_backup, '_tree_bytes', measure)
    with app.app_context():
        full_backup.check_disk_space()
    assert visited == [root]


def test_invalid_paths_and_options_return_400(client, sample, tmp_path):
    dataset_id, source = sample
    parent = tmp_path / 'destination'
    parent.mkdir()
    collision = parent / source.name
    collision.write_bytes(b'occupied')
    for invalid in (parent, 'relative', tmp_path / 'missing' / 'too-deep', source, collision):
        assert _move(client, sample, invalid).status_code == 400
    assert _move(client, sample, tmp_path, confirm='false').status_code == 400
    assert client.post(f'/api/dataset/{dataset_id}/move', json=[]).status_code == 400
    assert client.post('/api/dataset/999/move', json={'parent': str(tmp_path)}).status_code == 404
    source.rename(source.with_name('unused'))
    assert _move(client, sample, tmp_path).status_code == 400


def test_refuses_caption_training_and_unregistered_work(client, sample, tmp_path, monkeypatch):
    dataset_id, _ = sample
    token = dataset_activity.begin(dataset_id, 'caption')
    try:
        assert _move(client, sample, tmp_path).status_code == 409
        assert _move(client, sample, tmp_path, confirm=True).status_code == 409
    finally:
        dataset_activity.end(token)
    with dataset_activity.use(dataset_id):
        assert _move(client, sample, tmp_path, confirm=True).status_code == 409
    monkeypatch.setattr(lora_training, 'is_local_run_active', lambda did: did == dataset_id)
    assert _move(client, sample, tmp_path, confirm=True).status_code == 409


def test_confirm_holds_lease_against_new_work(app, client, sample, tmp_path, monkeypatch):
    dataset_id, _ = sample
    rename = dataset_move._rename

    def check_lease(source, target):
        with pytest.raises(dataset_activity.DatasetActivityBusy):
            dataset_activity.begin(dataset_id, 'caption')
        with pytest.raises(dataset_activity.DatasetActivityBusy), dataset_activity.use(dataset_id):
            pytest.fail('A job started while the folder was moving')
        assert dataset_activity.begin_exclusive(dataset_id, 'bank_export') is None
        rename(source, target)

    monkeypatch.setattr(dataset_move, '_rename', check_lease)
    assert _move(client, sample, tmp_path, confirm=True).status_code == 200
    assert not dataset_activity.busy_for_move(dataset_id)


@pytest.mark.parametrize('retain_source', (False, True))
def test_cross_drive_verifies_and_commits_before_recycling(client, sample, tmp_path, monkeypatch,
                                                           retain_source):
    dataset_id, source = sample
    parent = tmp_path / 'destination'
    new = parent / source.name
    monkeypatch.setattr(dataset_move, '_same_drive', lambda *_: False)
    recycled = []

    def recycle(path):
        assert path == source and source.is_dir()
        assert Path(dataset_path(dataset_id)) == new
        assert (new / 'nested' / 'file-01.bin').read_bytes() == b'abcd'
        recycled.append(path)
        if retain_source:
            raise OSError('recycle unavailable')
        path.rename(tmp_path / 'recycled')

    monkeypatch.setattr(trash, 'send_to_recycle_bin', recycle)
    response = _move(client, sample, parent, confirm=True)
    assert response.status_code == 200
    assert response.json['same_drive'] is False
    assert response.json['source_retained'] is retain_source
    assert recycled == [source]
    assert source.exists() is retain_source
    assert list(parent.iterdir()) == [new]


def test_cross_drive_bad_copy_preserves_source_and_db(app, client, sample, tmp_path, monkeypatch):
    dataset_id, source = sample
    parent = tmp_path / 'destination'
    monkeypatch.setattr(dataset_move, '_same_drive', lambda *_: False)
    copytree = dataset_move.shutil.copytree

    def corrupt_copy(src, dst, *args, **options):
        result = copytree(src, dst, *args, **options)
        if Path(src) == source:
            (Path(dst) / 'nested' / 'file-01.bin').write_bytes(b'xxxx')
            (Path(dst) / 'file-02.txt').chmod(stat.S_IREAD)
        return result

    monkeypatch.setattr(dataset_move.shutil, 'copytree', corrupt_copy)
    monkeypatch.setattr(trash, 'send_to_recycle_bin', lambda _: pytest.fail('Recycled the source'))
    response = _move(client, sample, parent, confirm=True)
    assert response.status_code == 500 and 'verification' in response.json['error']
    assert not parent.exists()
    assert (source / 'nested' / 'file-01.bin').read_bytes() == b'abcd'
    with app.app_context():
        assert Path(dataset_path(dataset_id)) == source


@pytest.mark.parametrize('same_drive', (True, False))
def test_db_failure_rolls_back_the_folder_placement(app, client, sample, tmp_path, monkeypatch, same_drive):
    dataset_id, source = sample
    parent = tmp_path / 'destination'

    def fail_commit():
        assert source.exists() is not same_drive and (parent / source.name).is_dir()
        db.session.flush()
        raise RuntimeError('commit failed')

    with monkeypatch.context() as patch:
        patch.setattr(dataset_move, '_same_drive', lambda *_: same_drive)
        patch.setattr(db.session, 'commit', fail_commit)
        patch.setattr(trash, 'send_to_recycle_bin', lambda _: pytest.fail('Recycled the source'))
        assert _move(client, sample, parent, confirm=True).status_code == 500
    assert not parent.exists()
    assert (source / 'nested' / 'file-01.bin').read_bytes() == b'abcd'
    with app.app_context():
        assert Path(dataset_path(dataset_id)) == source
