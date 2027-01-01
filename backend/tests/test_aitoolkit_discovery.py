"""Synthetic Toolkit installation and profile libraries only."""
import json
import sqlite3
from unittest.mock import Mock

import pytest
import requests

from app import config as cfg
from app.extensions import db
from app.models import ExternalTrainingLink, FaceDataset, ImageBank, TrainingRunRecord
from app.services import aitoolkit_discovery as atk, dataset_training, dataset_move, run_cascade_delete
from app.services import lora_training as lt


def recipe(source, trigger=None):
    return {'config': {'process': [{'type': 'sd_trainer', 'datasets': [{'folder_path': str(source)}],
                                    'model': {'arch': 'anima', 'name_or_path': str(source)},
                                    'trigger_word': trigger, 'train': {'steps': 450, 'optimizer': 'adamw'}}]}}


def weights(path):
    header = json.dumps({f'layer.lora_{side}.weight': {'shape': [1, 1], 'dtype': 'U8', 'data_offsets': [i, i + 1]}
                         for i, side in enumerate('AB')}).encode()
    path.write_bytes(len(header).to_bytes(8, 'little') + header + b'12')


@pytest.fixture
def library(tmp_path, monkeypatch, plugin_app_factory):
    monkeypatch.setenv('LDS_PROFILES_HOME', str(tmp_path / 'profiles'))
    monkeypatch.setenv('LDS_PROFILE_ID', 'default')
    tool = tmp_path / 'tool'
    tool.mkdir()
    root = tmp_path / 'runs'
    root.mkdir()
    app = plugin_app_factory(config_object={'SQLALCHEMY_DATABASE_URI': f"sqlite:///{tmp_path / 'data' / 'studio.db'}"})
    cfg.save_config({'aitoolkit': {'dir': str(tool), 'output_dir': str(tmp_path / 'extra')}})
    monkeypatch.setattr(atk.RemoteAiToolkit, '_request', Mock(side_effect=AssertionError('unexpected HTTP')))
    with sqlite3.connect(tool / 'aitk_db.db') as conn:
        conn.executescript("""
            CREATE TABLE Settings(key TEXT, value TEXT);
            CREATE TABLE Job(id TEXT PRIMARY KEY, name TEXT, job_type TEXT, job_config TEXT,
                status TEXT, stop INTEGER DEFAULT 0, pid INTEGER, gpu_ids TEXT DEFAULT '0',
                info TEXT, queue_position INTEGER DEFAULT 2000, return_to_queue INTEGER DEFAULT 1);
            CREATE TABLE Queue(gpu_ids TEXT UNIQUE, is_running INTEGER);
        """)
        conn.execute("INSERT INTO Settings VALUES('TRAINING_FOLDER',?)", (str(root),))
        conn.executemany("INSERT INTO Job(id,name,job_type,job_config,status) VALUES(?,?,?,?,?)", [
            ('abc', 'Orbit', 'train', json.dumps(recipe(tmp_path / 'bank' / 'crop')), 'stopped'),
            ('xyz', 'Other', 'caption', '{}', 'completed')])
    with app.app_context():
        db.session.add_all([FaceDataset(name='Alpha', trigger_word='word', storage_root=str(tmp_path / 'images')),
                            ImageBank(name='Bravo', source_path=str(tmp_path / 'bank'))])
        db.session.commit()
        yield app.test_client(), tmp_path, root
    atk._cached.cache_clear()


def cli(root, name, source, trigger=None):
    folder = root / name
    folder.mkdir(parents=True)
    (folder / 'config.yaml').write_text(json.dumps(recipe(source, trigger)), encoding='utf8')
    return folder


def test_discovery_media_and_loss(library):
    client, tmp, root = library
    folder = cli(root, 'Saved', tmp / 'missing')
    cli(tmp / 'extra', 'Extra', tmp)
    (folder / 'samples').mkdir()
    (folder / 'samples' / '01.png').write_bytes(b'preview')
    (folder / 'samples' / 'hidden.txt').write_text('ignored')
    weights(folder / 'Saved_000000120.safetensors')
    (folder / 'bad.safetensors').write_bytes(b'bad')
    partial = folder / 'partial.safetensors'
    partial.write_bytes((folder / 'Saved_000000120.safetensors').read_bytes()[:-1])
    with sqlite3.connect(folder / 'loss_log.db') as conn:
        conn.execute('CREATE TABLE metrics(step, key, value_real)')
        conn.executemany("INSERT INTO metrics VALUES(?, 'loss/loss', 0.5)", [(n,) for n in range(1, 501)])
    runs = atk.history()[0]['external']
    assert {r['name']: r['status'] for r in runs} == {'Orbit': 'stopped', 'Saved': 'saved', 'Extra': 'saved'}
    assert str(tmp) not in json.dumps(runs)
    key = next(r['id'] for r in runs if r['name'] == 'Saved')
    url = f'/api/dataset/train/external/{key}'
    details = client.get(url).get_json()
    assert [c['step'] for c in details['checkpoints']] == [120]
    assert len(details['samples']) == 1
    assert len(details['loss_curve']) <= 240 and details['loss_curve'][-1] == [500, 0.5]
    assert client.get(details['samples'][0]['url']).data == b'preview'
    assert client.get(details['checkpoints'][0]['url']).data == (folder / 'Saved_000000120.safetensors').read_bytes()
    assert client.get(url + '/file/config.yaml').status_code == 404
    for action in ('stop', 'resume'):
        assert client.post(url + '/' + action).status_code == 400


def test_missing_locked_and_log_fallback(library):
    _, tmp, root = library
    folder = cli(root, 'CLI', tmp)
    (folder / 'log.txt').write_text('1/100 loss=0.2\n2/100 loss=0.1')
    assert atk._loss(folder) == [[1, 0.2], [2, 0.1]]
    assert not (folder / 'loss_log.db').exists()
    assert atk._scan(tmp, root)
    assert not (tmp / 'aitk_db.db').exists()
    with sqlite3.connect(tmp / 'tool' / 'aitk_db.db') as conn:
        conn.execute('BEGIN EXCLUSIVE')
        assert not atk._scan(tmp / 'tool', None)


def test_matching_and_persistent_override(library):
    client, tmp, root = library
    ds = FaceDataset.query.one()
    cli(root, 'Exact', tmp / 'images' / 'LDS0001')
    cli(root, 'Export', tmp / 'tool' / 'datasets' / lt._run_name(ds))
    cli(root, 'Bank', tmp / 'bank')
    cli(root, 'Alpha', tmp)
    cli(root, 'Trigger', tmp, 'word')
    cli(root, 'Unrelated', tmp / 'bank-other')
    rows = {r['name']: r for r in atk.history()[0]['external']}
    assert {n: r['owner']['kind'] for n, r in rows.items() if r['owner']} == {
        'Exact': 'dataset', 'Export': 'dataset', 'Bank': 'bank', 'Orbit': 'bank'}
    assert {n for n, r in rows.items() if r['suggestions']} == {'Alpha', 'Trigger'}
    key = rows['Orbit']['id']
    url = f'/api/dataset/train/external/{key}/link'
    assert client.post(url, json={'kind': 'dataset', 'instance_id': ds.instance_id}).status_code == 200
    assert ExternalTrainingLink.query.one().kind == 'dataset'
    panel = client.get('/api/dataset/train/external/dataset/1').get_json()
    assert key in {r['id'] for r in panel['external']}
    assert client.post(url, json={'unlink': True}).status_code == 200
    assert next(r for r in atk.history()[0]['external'] if r['id'] == key)['owner'] is None


def test_all_profiles_ambiguous_bank(library, monkeypatch):
    from sqlalchemy import create_engine
    from sqlalchemy.orm import Session
    client, tmp, root = library
    data = tmp / 'second'
    data.mkdir()
    config = data / 'settings.json'
    config.write_text('{}')
    profile = dict(id='second', name='Second', paths={'LDS_CONFIG': str(config), 'LDS_DATA_DIR': str(data)})
    engine = create_engine(f"sqlite:///{data / 'studio.db'}")
    db.metadata.create_all(engine)
    with Session(engine) as session:
        session.add(ImageBank(name='Other', source_path=str(tmp / 'bank')))
        session.add(FaceDataset(name='Beta', trigger_word='b', storage_root=str(tmp / 'second-images')))
        session.commit()
    engine.dispose()
    cli(root, 'Owned', tmp / 'second-images' / 'LDS0001')
    monkeypatch.setattr(atk.ProfileStore, 'profiles', lambda self: [self._default(), profile])
    result = client.get('/api/dataset/train/runs?scope=all').get_json()
    assert {r['name']: r['profile_id'] for r in result['external']} == {'Orbit': None, 'Owned': 'second'}


@pytest.mark.parametrize('field', ['atk_job_id', 'atk_job_name', 'output_path', 'local_run_name', 'archived_output_dir'])
def test_record_identity_wins_and_deduplicates(library, field):
    client, tmp, root = library
    db.session.add(TrainingRunRecord(id=1, dataset_id=1, source='local', family='anima', fingerprint='b', version=1))
    db.session.flush()
    value = {'atk_job_id': 'abc', 'output_path': str(root / 'Orbit' / 'final.safetensors'),
             'archived_output_dir': str(root / 'Orbit')}.get(field, 'Orbit')
    fields = {field: value} if field in ('local_run_name', 'archived_output_dir') else {'settings': json.dumps({field: value})}
    db.session.add(TrainingRunRecord(dataset_id=1, source='legacy', family='anima', fingerprint='a', version=1, **fields))
    db.session.commit()
    result = client.get('/api/dataset/train/runs?limit=1').get_json()
    assert [r['record_id'] for r in result['recent']] == [1]
    assert result['external'][0]['owner']['kind'] == 'dataset'


def test_protection_ignores_stale_history_and_partial_saves(library):
    _, tmp, root = library
    assert len(atk.discover()) == 1
    folder = cli(root, 'New', tmp)
    with pytest.raises(ValueError, match='read-only'):
        atk.require_owned(folder / 'new.safetensors')


def test_loose_checkpoints_need_an_exact_lds_folder(library):
    _, _, root = library
    native = lt._run_root(FaceDataset.query.one())
    for folder in (root / native.name, native.with_name(native.name + '_other')):
        folder.mkdir(parents=True)
        weights(folder / 'save.safetensors')
        with pytest.raises(ValueError, match='read-only'):
            atk.require_owned(folder)


@pytest.mark.parametrize('evidence', ['job', 'config', 'import', 'selected'])
def test_external_evidence_overrides_native_run_name(library, evidence):
    _, tmp, root = library
    cfg.save_config({'aitoolkit': {'output_dir': str(root)}})
    ds = FaceDataset.query.one()
    folder = lt._run_root(ds)
    folder.mkdir()
    weights(folder / 'save.safetensors')
    if evidence == 'job':
        with sqlite3.connect(tmp / 'tool' / 'aitk_db.db') as conn:
            conn.execute("UPDATE Job SET name=? WHERE id='abc'", (folder.name,))
    elif evidence == 'config':
        (folder / 'config.yaml').write_text('{}')
    elif evidence == 'import':
        db.session.add(TrainingRunRecord(dataset_id=ds.id, family='anima', source='external',
                                         local_run_name=folder.name, fingerprint='a', version=1))
    else:
        ds.trained_output_dir = str(folder)
    db.session.commit()
    with pytest.raises(ValueError, match='read-only'):
        lt.archive_previous_run(ds)


def test_selected_output_and_manual_bank_link(library):
    client, tmp, root = library
    folder = cli(root, 'Selected', tmp / 'bank')
    ds = FaceDataset.query.one()
    ds.trained_output_dir = str(folder)
    db.session.commit()
    selected = next(r for r in atk.history()[0]['external'] if r['name'] == 'Selected')
    assert selected['owner']['kind'] == 'dataset'
    url = f"/api/dataset/train/external/{selected['id']}/link"
    assert client.post(url, json={'kind': 'bank', 'instance_id': 'missing'}).status_code == 409
    target = {'kind': 'bank', 'instance_id': ImageBank.query.one().instance_id}
    assert client.post(url, json=target).status_code == 200
    assert client.post(url, json=target).status_code == 200
    assert ExternalTrainingLink.query.count() == 1
    panel = client.get('/api/dataset/train/external/bank/1').get_json()
    assert {row['name'] for row in panel['external']} == {'Selected', 'Orbit'}


def test_duplicate_record_owners_stay_unassigned(library):
    db.session.add(FaceDataset(name='Beta', trigger_word='second'))
    for dataset_id in (1, 2):
        db.session.add(TrainingRunRecord(dataset_id=dataset_id, source='legacy', fingerprint='a', version=1,
                                         family='anima', settings=json.dumps({'atk_job_id': 'abc'})))
    db.session.commit()
    result, duplicates = atk.history()
    assert duplicates['default'] == {1, 2}
    assert len(result['external']) == 1 and result['external'][0]['owner'] is None


def test_status_evidence(tmp_path, monkeypatch):
    folder = tmp_path / 'run'
    status = atk._status
    for raw, expected in [('queued', 'queued'), ('completed', 'completed'), ('stopped', 'stopped'),
                          ('error', 'failed'), ('running', 'unknown'), ('other', 'unknown')]:
        assert status(tmp_path, folder, {'status': raw}) == expected
    job = {'status': 'running', 'pid': 42}
    monkeypatch.setattr(atk.psutil, 'Process', Mock(side_effect=atk.psutil.NoSuchProcess(42)))
    assert status(tmp_path, folder, job) == 'crashed'
    monkeypatch.setattr(atk.psutil, 'Process', Mock(side_effect=atk.psutil.AccessDenied(42)))
    assert status(tmp_path, folder, job) == 'unknown'
    monkeypatch.setattr(atk, '_trainer', lambda *args: True)
    assert status(tmp_path, folder, {**job, 'stop': 1}) == 'stopping'


def test_saved_config_and_unsafe_names(library):
    _, tmp, root = library
    folder = root / 'Direct'
    folder.mkdir()
    (folder / '.job_config.json').write_text(json.dumps(recipe(tmp / 'bank')))
    (folder / 'config.yaml').write_text('!!python/object/apply:invalid []')
    with sqlite3.connect(tmp / 'tool' / 'aitk_db.db') as conn:
        conn.execute("INSERT INTO Job(id, name, job_type) VALUES('bad', '../outside', 'train')")
    rows = atk.history()[0]['external']
    assert {r['name'] for r in rows} == {'Direct', 'Orbit'}
    assert all(r['owner']['kind'] == 'bank' for r in rows)
    assert all(r['settings'] == {'arch': 'anima', 'optimizer': 'adamw', 'steps': 450} for r in rows)


def test_missing_import_is_never_a_native_retry(library):
    client, tmp, _ = library
    settings = {'atk_job_id': 'unavailable', 'output_path': str(tmp / 'missing')}
    db.session.add(TrainingRunRecord(dataset_id=1, source='legacy', family='anima', fingerprint='a',
                                     version=1, settings=json.dumps(settings)))
    db.session.commit()
    result = client.get('/api/dataset/train/runs').get_json()
    assert not result['recent']
    missing = [r for r in result['external'] if not r['available']]
    assert len(missing) == 1 and not missing[0]['job_backed']
    assert str(tmp) not in json.dumps(missing)


def test_protected_artifacts(library, monkeypatch):
    _, tmp, root = library
    folder = root / 'Orbit'
    folder.mkdir()
    save = folder / 'Orbit.safetensors'
    weights(save)
    ds = FaceDataset.query.one()
    ds.trained_output_dir = str(folder)
    db.session.add(TrainingRunRecord(dataset_id=1, family='anima', source='legacy', version=1,
                                     fingerprint='a', archived_output_dir=str(folder),
                                     settings=json.dumps({'atk_job_id': 'abc'})))
    db.session.commit()
    monkeypatch.setattr(dataset_training, 'lora_destination', lambda ds: tmp / 'destination')
    monkeypatch.setattr(dataset_training.trash, 'send_to_trash', Mock(side_effect=AssertionError('unexpected trash')))
    assert dataset_training.inventory(ds)[1] == {}
    assert dataset_training.finalize(ds, 'skip', False)['recycle'] == []
    dataset_training.set_star(ds, {'path': str(save), 'starred': True})
    with pytest.raises(ValueError, match='Star'):
        dataset_training.finalize(ds, 'skip', True)
    assert run_cascade_delete.delete_run_cascade(1)['status'] == 'conflict'
    assert lt.purge_training_artifacts(ds, paths=[folder, save]) == []
    with pytest.raises(ValueError, match='read-only'):
        dataset_move._check_ownership(1, root, tmp / 'new')
    assert save.exists()


@pytest.mark.parametrize('action', ['stop', 'resume'])
@pytest.mark.parametrize('offline', [False, True])
def test_control(library, monkeypatch, action, offline):
    client, tmp, root = library
    path = tmp / 'tool' / 'aitk_db.db'
    if action == 'stop':
        with sqlite3.connect(path) as conn:
            conn.execute("UPDATE Job SET status='running', pid=77 WHERE id='abc'")
        process = Mock()
        process.name.return_value = 'python.exe'
        process.cmdline.return_value = ['python', str(tmp / 'tool' / 'run.py'), str(root / 'Orbit' / '.job_config.json')]
        monkeypatch.setattr(atk.psutil, 'Process', lambda pid: process)
    response = Mock(status_code=200)
    response.json.return_value = {'id': 'abc'}
    http = Mock(return_value=response, side_effect=requests.ConnectionError if offline else None)
    monkeypatch.setattr(atk.RemoteAiToolkit, '_request', http)
    url = '/api/dataset/train/external/' + next(iter(atk.discover())) + '/'
    invalid = 'resume' if action == 'stop' else 'stop'
    assert client.post(url + invalid).status_code == 409
    result = client.post(url + action).get_json()
    route = 'start' if action == 'resume' else 'stop'
    http.assert_called_once_with('GET', f'/api/jobs/abc/{route}', timeout=2)
    assert result['via'] == ('database' if offline else 'api')
    with sqlite3.connect(path) as conn:
        row = conn.execute("SELECT status, stop, info, queue_position, return_to_queue FROM Job WHERE id='abc'").fetchone()
        if not offline:
            assert row[1:] == (0, None, 2000, 1)
        elif action == 'stop':
            assert row == ('running', 1, 'Stopping job...', 2000, 1)
        else:
            assert result['ui_unreachable']
            assert row == ('queued', 0, 'Job queued', 3000, 0)
            assert conn.execute('SELECT * FROM Queue').fetchall() == [('0', 0)]
        assert conn.execute("SELECT status FROM Job WHERE id='xyz'").fetchone()[0] == 'completed'


def test_reused_pid_and_http_rejection(library, monkeypatch):
    client, tmp, root = library
    with sqlite3.connect(tmp / 'tool' / 'aitk_db.db') as conn:
        conn.execute("UPDATE Job SET status='running', pid=77 WHERE id='abc'")
    process = Mock()
    process.name.return_value = 'python.exe'
    process.cmdline.return_value = ['python', 'unrelated.py']
    monkeypatch.setattr(atk.psutil, 'Process', lambda pid: process)
    url = '/api/dataset/train/external/' + next(iter(atk.discover())) + '/'
    assert client.post(url + 'stop').status_code == 409
    assert client.post(url + 'resume').status_code == 409
    with sqlite3.connect(tmp / 'tool' / 'aitk_db.db') as conn:
        conn.execute("UPDATE Job SET status='stopped', pid=NULL WHERE id='abc'")
    http = Mock(return_value=Mock(status_code=403))
    monkeypatch.setattr(atk.RemoteAiToolkit, '_request', http)
    assert client.post(url + 'resume', json={'attempt': 'stale'}).status_code == 409
    http.assert_not_called()
    assert client.post(url + 'resume').status_code == 409
    http.assert_called_once()
    with sqlite3.connect(tmp / 'tool' / 'aitk_db.db') as conn:
        assert conn.execute("SELECT status FROM Job WHERE id='abc'").fetchone()[0] == 'stopped'
