import json
from pathlib import Path

import pytest

from app import config as cfg, models
from app.extensions import db
from app.services import cloud_training, dataset_move, dataset_training, lora_training, trash
from app.services.dataset_storage import dataset_path


@pytest.fixture
def trained_case(app, client, tmp_path, monkeypatch):
    destination = tmp_path / 'destination'
    archive = tmp_path / 'archive'
    cfg.save_config({'aitoolkit': {'dir': str(tmp_path / 'toolkit')},
                     'paths': {'archive_root': str(archive),
                               'lora_destinations': dict.fromkeys(
                                   cfg.DEFAULTS['paths']['lora_destinations'], str(destination))}})
    with app.app_context():
        dataset = models.FaceDataset(name='Sample', trigger_word='sample', train_type='krea')
        db.session.add(dataset)
        db.session.flush()
        source = Path(dataset_path(dataset.id))
        source.mkdir(parents=True)
        (source / 'image-01.png').write_bytes(b'image')
        dataset_id = dataset.id
        db.session.commit()
    external = tmp_path / 'external'
    external.mkdir()
    recycled = []

    def recycle(path):
        assert Path(path).is_relative_to(tmp_path)
        path = Path(path)
        recycled.append(path)
        path.rename(tmp_path / f'recycled-{len(recycled)}')

    monkeypatch.setattr(trash, 'send_to_recycle_bin', recycle)
    return dataset_id, source, external, destination, archive, recycled


def _url(case, suffix):
    return f'/api/datasets/{case[0]}/{suffix}'


def _mark(client, case, **body):
    return client.patch(_url(case, 'trained'), json=body)


def _star(client, case, path, starred=True):
    return client.put(_url(case, 'checkpoints/star'), json={'path': str(path), 'starred': starred})


def _local_run(app, case):
    with app.app_context():
        dataset = db.session.get(models.FaceDataset, case[0])
        # A historical lane for a different family, identified by its launch stamp.
        root = cfg.aitoolkit_path('output') / 'run-01'
        saves = root / 'lora_sample'
        samples = saves / 'samples'
        samples.mkdir(parents=True)
        (samples / '1234567890__000001000_0.jpg').write_bytes(b'sample')
        (root / 'training.log').write_bytes(b'log')
        keeper = saves / 'lora_sample_000001000.safetensors'
        keeper.write_bytes(b'kept')
        record = models.TrainingRunRecord(
            dataset_id=dataset.id, family='sdxl', source='local', local_run_name=root.name,
            steps=1000, fingerprint='fixture', version=1,
            settings=json.dumps({'source': str(case[1]), 'checkpoint': str(keeper)}))
        db.session.add(record)
        db.session.flush()
        record_id = record.id
        db.session.commit()
    return root, keeper, record_id


def test_mark_unmark_and_library_fields(client, trained_case):
    external = trained_case[2]
    assert _mark(client, trained_case, trained=1).status_code == 400
    assert _mark(client, trained_case, trained=True, output_dir=False).status_code == 400
    assert _mark(client, trained_case, trained=True, output_dir=str(external / 'missing')).status_code == 400
    assert _mark(client, trained_case, trained=True, lora_family_override='unknown').status_code == 400
    marked = _mark(client, trained_case, trained=True, output_dir=str(external),
                   lora_family_override='qwen').json
    assert marked['trained'] is True and marked['trained_at']
    assert marked['lora_family'] == marked['lora_family_override'] == 'qwenimage21'
    assert marked['lora_family_source'] == 'override'
    for payload in (client.get('/api/dataset/list').json['datasets'][0],
                    client.get(f'/api/dataset/{trained_case[0]}').json):
        assert {key: payload[key] for key in marked} == marked
    unmarked = _mark(client, trained_case, trained=False).json
    assert unmarked['trained'] is False and unmarked['trained_at'] is None
    assert unmarked['trained_output_dir'] == str(external)
    cleared = _mark(client, trained_case, trained=False, output_dir=None, lora_family_override=None).json
    assert cleared['trained_output_dir'] is None
    assert cleared['lora_family'] == 'krea' and cleared['lora_family_source'] == 'auto'


@pytest.mark.parametrize('policy', ('skip', 'rename'))
def test_finalize_uses_explicit_keepers(app, client, trained_case, monkeypatch, policy):
    dataset_id, _, external, destination, _, recycled = trained_case
    _, local, record_id = _local_run(app, trained_case)
    nested = external / 'nested'
    nested.mkdir()
    protected = nested / 'file_000002000.safetensors'
    protected.write_bytes(b'external')
    discard = local.with_name('lora_sample_000003000.safetensors')
    discard.write_bytes(b'discard')
    config = nested / 'run.json'
    config.write_bytes(b'config')
    assert _mark(client, trained_case, trained=True, output_dir=str(external)).status_code == 200
    assert _star(client, trained_case, config).status_code == 400
    assert _star(client, trained_case, external.parent / local.name).status_code == 400
    assert _star(client, trained_case, local, starred=1).status_code == 400
    assert client.post(_url(trained_case, 'finalize')).status_code == 400
    assert not destination.exists() and not recycled
    assert _star(client, trained_case, local).json['starred'] is True
    assert _star(client, trained_case, local, False).json['starred'] is False
    assert _star(client, trained_case, local).status_code == 200
    items = client.get(_url(trained_case, 'checkpoints')).json['checkpoints']
    by_source = {item['source']: item for item in items if item['path'] != str(discard)}
    assert by_source['local']['run_id'] == record_id and by_source['local']['step'] == 1000
    assert by_source['local']['sample_urls']
    assert by_source['external']['step'] == 2000 and by_source['external']['mtime']
    destination.mkdir()
    collision = destination / local.name
    collision.write_bytes(b'existing')
    (destination / f'{local.stem}_2.safetensors').write_bytes(b'existing-2')
    planned = client.post(_url(trained_case, 'finalize/preview'), json={'on_collision': policy}).json
    assert planned['destination'] == str(destination)
    assert planned['copies'][0]['collision'] is True
    assert planned['recycle'][0]['path'] == str(discard)
    assert planned['bytes_freed'] == len(b'discard')
    assert discard.exists() and not recycled
    response = client.post(_url(trained_case, 'finalize'), json={'on_collision': policy})
    assert response.status_code == 200 and response.json['finalized_at']
    assert response.json['copies'] == planned['copies']
    assert recycled == [discard]
    assert protected.read_bytes() == b'external'
    assert local.exists() and config.exists() and collision.read_bytes() == b'existing'
    renamed = destination / f'{local.stem}_3.safetensors'
    if policy == 'rename':
        assert renamed.read_bytes() == local.read_bytes()
    else:
        assert not renamed.exists()
    assert client.get(f'/api/dataset/{dataset_id}').json['finalized_at']


def test_archive_moves_registered_run_and_rewrites_all_paths(app, client, trained_case):
    dataset_id, source, external, destination, archive, recycled = trained_case
    run, keeper, record_id = _local_run(app, trained_case)
    protected = external / 'saved.safetensors'
    protected.write_bytes(b'external')
    assert _mark(client, trained_case, trained=True, output_dir=str(external)).status_code == 200
    assert _star(client, trained_case, keeper).status_code == 200
    assert client.post(_url(trained_case, 'finalize')).status_code == 200
    preview = client.post(_url(trained_case, 'archive/preview'))
    assert preview.status_code == 200 and not archive.exists()
    new_dataset = archive / 'datasets' / source.name
    new_run = archive / 'runs' / run.name
    new_keeper = new_run / keeper.relative_to(run)
    assert preview.json['dataset']['to'] == str(new_dataset)
    assert [row['to'] for row in preview.json['runs']] == [str(new_run)]
    response = client.post(_url(trained_case, 'archive/move'))
    assert response.status_code == 200 and response.json['dataset']['same_drive']
    assert not source.exists() and not run.exists() and not recycled
    assert (new_run / 'training.log').is_file()
    assert new_keeper.is_file() and (destination / keeper.name).is_file()
    with app.app_context():
        assert Path(dataset_path(dataset_id)) == new_dataset
        dataset = db.session.get(models.FaceDataset, dataset_id)
        assert dataset.trained_output_dir == str(external)
        assert protected.read_bytes() == b'external'
        record = db.session.get(models.TrainingRunRecord, record_id)
        assert record.archived_output_dir == str(new_keeper.parent)
        assert json.loads(record.settings) == {'source': str(new_dataset), 'checkpoint': str(new_keeper)}
    rows = client.get(_url(trained_case, 'checkpoints')).json['checkpoints']
    assert {row['path'] for row in rows} == {str(new_keeper), str(protected)}
    assert rows[0]['starred'] and rows[0]['path'] == str(new_keeper)
    assert client.get(rows[0]['sample_urls'][0]).status_code == 200
    download = client.get(f'/api/dataset/{dataset_id}/train/checkpoint/file',
                          query_string={'record_id': record_id, 'filename': keeper.name})
    assert download.status_code == 200 and download.data == b'kept'
    assert client.post(_url(trained_case, 'archive/move')).status_code == 400


def test_trigger_rename_preserves_the_keeper(app, client, trained_case):
    dataset_id = trained_case[0]
    with app.app_context():
        saves = Path(lora_training._run_dir('local', dataset_id))
        saves.mkdir(parents=True)
        checkpoint = saves / 'lora_sample_000001000.safetensors'
        checkpoint.write_bytes(b'keeper')
    assert _star(client, trained_case, checkpoint).status_code == 200
    response = client.post(f'/api/dataset/{dataset_id}/settings', json={'trigger_word': 'sample-v2'})
    assert response.status_code == 200 and response.json['trigger_rename']['ok']
    rows = client.get(_url(trained_case, 'checkpoints')).json['checkpoints']
    assert len(rows) == 1 and rows[0]['starred']
    assert rows[0]['filename'] == 'lora_sample-v2_000001000.safetensors'


def test_archive_requires_configured_root_and_vacant_destination(client, trained_case):
    _, source, _, _, archive, _ = trained_case
    cfg.save_config({'paths': {'archive_root': ''}})
    assert client.post(_url(trained_case, 'archive/preview')).status_code == 400
    cfg.save_config({'paths': {'archive_root': str(archive)}})
    (archive / 'datasets' / source.name).mkdir(parents=True)
    assert client.post(_url(trained_case, 'archive/move')).status_code == 400
    assert source.is_dir()


def test_archive_copy_failure_restores_every_source(app, client, trained_case, monkeypatch):
    dataset_id, source, _, _, archive, recycled = trained_case
    run, keeper, record_id = _local_run(app, trained_case)
    monkeypatch.setattr(dataset_move, '_same_drive', lambda *_: False)
    copytree = dataset_move.shutil.copytree

    def fail_run(src, dst, *args, **kwargs):
        result = copytree(src, dst, *args, **kwargs)
        if Path(src) == run:
            (Path(dst) / keeper.relative_to(run)).write_bytes(b'incomplete copy')
        return result

    monkeypatch.setattr(dataset_move.shutil, 'copytree', fail_run)
    response = client.post(_url(trained_case, 'archive/move'))
    assert response.status_code == 500 and 'verification' in response.json['error']
    assert source.exists() and keeper.exists() and not archive.exists() and not recycled
    with app.app_context():
        assert Path(dataset_path(dataset_id)) == source
        assert db.session.get(models.TrainingRunRecord, record_id).archived_output_dir is None


def test_cloud_recycling_clears_checkpoint_pointer(app, client, trained_case, tmp_path):
    recycled = trained_case[-1]
    _, keep, _ = _local_run(app, trained_case)
    with app.app_context():
        run = models.CloudTrainingRun(dataset_id=trained_case[0], status='done',
                                      staging_dir=str(tmp_path / 'staging'))
        db.session.add(run)
        db.session.flush()
        path = Path(cloud_training.checkpoint_store_dir(run, create=True)) / 'file-02.safetensors'
        path.write_bytes(b'discard')
        run.checkpoint_local_path = str(path)
        run_id = run.id
        db.session.commit()
    assert _star(client, trained_case, keep).status_code == 200
    assert client.post(_url(trained_case, 'finalize')).status_code == 200
    assert recycled == [path]
    with app.app_context():
        assert db.session.get(models.CloudTrainingRun, run_id).checkpoint_local_path is None


def test_archive_cloud_store_and_staging_on_cross_drive_move(app, client, trained_case, monkeypatch):
    dataset_id, source, _, _, archive, recycled = trained_case
    with app.app_context():
        run = models.CloudTrainingRun(dataset_id=dataset_id, status='done')
        db.session.add(run)
        db.session.flush()
        run_id = run.id
        store = Path(cloud_training.checkpoint_store_dir(run, create=True))
        staging = cfg.cloud_runs_root(create=False) / store.name
        staging.mkdir(parents=True)
        run.staging_dir = str(staging)
        path = store / 'file-01.safetensors'
        path.write_bytes(b'keeper')
        (staging / 'training.log').write_bytes(b'log')
        run.checkpoint_local_path = str(path)
        db.session.commit()
    assert _star(client, trained_case, path).status_code == 200
    monkeypatch.setattr(dataset_move, '_same_drive', lambda *_: False)
    new_dataset = archive / 'datasets' / source.name
    new_store = archive / 'runs' / store.parent.name / store.name
    new_staging = archive / 'runs' / staging.name
    original_recycle = trash.send_to_recycle_bin

    def recycle(old):
        with app.app_context():
            run = db.session.get(models.CloudTrainingRun, run_id)
            assert Path(dataset_path(dataset_id)) == new_dataset
            assert run.checkpoint_local_path == str(new_store / path.name)
            assert run.checkpoint_storage_dir == str(new_store)
            assert run.staging_dir == str(new_staging)
        original_recycle(old)

    monkeypatch.setattr(trash, 'send_to_recycle_bin', recycle)
    response = client.post(_url(trained_case, 'archive/move'))
    assert response.status_code == 200 and not response.json['source_retained']
    assert set(recycled) == {source, store, staging}
    assert (new_staging / 'training.log').read_bytes() == b'log'
    rows = client.get(_url(trained_case, 'checkpoints')).json['checkpoints']
    assert len(rows) == 1 and rows[0]['starred']
    assert rows[0]['path'] == str(new_store / path.name)


def test_settings_defaults_and_resolution(client, tmp_path, monkeypatch):
    paths = client.get('/api/settings').json['config']['paths']
    expected = {'krea': r'F:\Models\loras', 'qwenimage21': r'F:\Models\loras',
                'flux2klein': r'F:\Models\loras', 'minimax': r'F:\Models\loras',
                'sdxl': r'E:\Models\Loras', 'illustrious': r'E:\Models\Loras',
                'anima': '', 'flux': '', 'zimage': ''}
    assert paths['archive_root'] == '' and paths['lora_destinations'] == expected
    trainer, deployment = tmp_path / 'trainer', tmp_path / 'deployment'
    monkeypatch.setattr(cfg, 'aitoolkit_path', lambda kind: trainer)
    monkeypatch.setattr(lora_training, '_lora_dest_dir', lambda dataset, family: str(deployment))
    dataset = models.FaceDataset(train_type='anima')
    assert dataset_training.lora_destination(dataset) == trainer
    assert dataset_training.lora_destination(dataset, 'flux') == deployment
    override = tmp_path / 'override'
    response = client.put('/api/settings', json={'config': {'paths': {
        'archive_root': str(tmp_path / 'archive'), 'lora_destinations': {'anima': str(override)}}}})
    assert response.status_code == 200
    assert dataset_training.lora_destination(dataset) == override
    assert client.get('/api/settings').json['config']['paths']['archive_root'] == str(tmp_path / 'archive')
