"""In-app profile actions use isolated registries and a stubbed restart."""
import json
from pathlib import Path
import sqlite3
import threading

import pytest


@pytest.fixture()
def profiles_app(tmp_path, monkeypatch, request):
    from public_plugin_fixture import create_test_app, dispose_test_app, marked_plugins
    from instance_profiles import ProfileStore
    monkeypatch.setenv('LDS_PROFILES_HOME', str(tmp_path / '.lds-profiles'))
    # Independent cancellation threads need separate SQLite connections.
    app = create_test_app(tmp_path / 'runtime', monkeypatch, enabled=marked_plugins(request.node),
                          config_object={'SQLALCHEMY_DATABASE_URI': f"sqlite:///{tmp_path / 'active.db'}"})
    from app import config as cfg
    from app.routes import profiles
    from app.services import global_stop
    store = ProfileStore(root=tmp_path, environ={
        'LDS_DATA_DIR': str(cfg._data_dir()), 'LDS_CONFIG': str(cfg._config_path()),
        'LDS_ENV': str(cfg.ENV_PATH)})
    monkeypatch.setattr(profiles, 'ProfileStore', lambda: store)
    monkeypatch.setattr(global_stop, 'stop_everything', lambda _app, _user_id: {'targets': []})
    monkeypatch.setenv('LDS_PROFILE_ID', 'default')
    monkeypatch.delenv('LDS_PROFILE_SWITCH_SUPPORTED', raising=False)
    try:
        yield app, store
    finally:
        dispose_test_app(app)


@pytest.mark.parametrize('bound_host', ['0.0.0.0', '127.0.0.1', '::1', '192.0.2.9'])
def test_creating_a_profile_defaults_to_lan_without_copying_settings(profiles_app, bound_host):
    app, store = profiles_app
    app.config['LDS_BOUND_HOST'] = bound_host
    result = app.test_client().post('/api/profiles', json={'name': 'Example'}).get_json()
    assert result['ok']
    assert result['profile']['port'] == store.get('default')['port']
    row = store.get(result['profile']['id'])
    settings = json.loads(Path(row['paths']['LDS_CONFIG']).read_text())
    assert set(settings) == {'server'}
    assert settings['server']['host'] == (bound_host if bound_host == '192.0.2.9' else '0.0.0.0')
    assert settings['server']['require_token'] is False
    assert not settings['server'].get('access_token')
    assert Path(row['paths']['LDS_ENV']).read_bytes() == b''
    assert store.selected() == 'default'


def test_an_old_supervisor_cannot_accept_a_switch(profiles_app, monkeypatch):
    app, store = profiles_app
    target = store.create('Example')
    monkeypatch.setenv('LDS_RESTART_MODE', 'supervisor')
    client = app.test_client()
    assert client.get('/api/profiles').get_json()['can_switch'] is False
    assert client.post('/api/profiles/switch', json={'profile_id': target['id']}).status_code == 409
    assert not (store.home / 'switch.json').exists()


@pytest.mark.parametrize('remote,host_override', [('127.0.0.1', None), ('198.51.100.9', '0.0.0.0')])
def test_switch_records_the_target_before_scheduling_restart(profiles_app, monkeypatch, remote, host_override):
    from app.services import updater
    app, store = profiles_app
    target = store.create('Example')
    monkeypatch.setenv('LDS_RESTART_MODE', 'supervisor')
    monkeypatch.setenv('LDS_PROFILE_SWITCH_SUPPORTED', '1')
    if host_override:
        monkeypatch.setenv('LDS_HOST', host_override)
    seen = []

    def schedule(**options):
        seen.append((json.loads((store.home / 'switch.json').read_text()), options))
        return True

    monkeypatch.setattr(updater, 'schedule_restart', schedule)
    response = app.test_client().post('/api/profiles/switch', json={'profile_id': target['id']},
                                      environ_overrides={'REMOTE_ADDR': remote})
    assert response.status_code == 200
    payload = response.get_json()
    assert payload['profile_id'] == target['id']
    assert payload['port'] == store.shared_port()
    from urllib.parse import urlsplit
    assert urlsplit(payload['destination']).port == payload['port']
    assert seen == [({'source': 'default', 'target': target['id']}, {'delay': 0.3, 'block_during_update': True})]
    assert store.selected() == 'default'
    response.close()


@pytest.mark.parametrize('stop_state', ['stopped', 'unconfirmed', 'failed', 'exception'])
def test_switch_proceeds_with_queued_work_and_stuck_requests(profiles_app, monkeypatch, stop_state):
    from app.config import LOCAL_USER
    from app.plugins import restart
    from app.services import global_stop, updater
    from instance_profiles import FileLease
    app, store = profiles_app
    target = store.create('Example')
    inactive = store.create('Inactive')
    monkeypatch.setenv('LDS_RESTART_MODE', 'supervisor')
    monkeypatch.setenv('LDS_PROFILE_SWITCH_SUPPORTED', '1')
    monkeypatch.setattr(restart, '_READ_DRAIN_SECONDS', 0)
    gate = app.extensions[restart._EXTENSION]
    gate.writers.add(object())
    gate.readers[object()] = '/api/example-poll'
    gate.frozen = True
    gate.message = 'Example profile move.'
    source_db = Path(store.get('default')['paths']['LDS_DATA_DIR']) / 'studio.db'
    with sqlite3.connect(source_db) as connection:
        connection.execute('CREATE TABLE bank_queue_entry (bank_id INTEGER)')
        connection.execute('INSERT INTO bank_queue_entry (bank_id) VALUES (1)')
    inactive_db = Path(inactive['paths']['LDS_DATA_DIR']) / 'studio.db'
    inactive_db.write_bytes(b'not a database')
    seen = []

    def stop(current, user_id):
        assert current is app
        assert user_id == LOCAL_USER
        assert gate.switching
        seen.append('stop')
        if stop_state == 'exception':
            raise RuntimeError('Example stop failure')
        return {'targets': [{'name': 'Bank queue', 'state': stop_state}]}

    def schedule(**_options):
        assert gate.switching
        assert gate.readers and gate.writers
        seen.append('restart')
        return True

    monkeypatch.setattr(global_stop, 'stop_everything', stop)
    monkeypatch.setattr(updater, 'schedule_restart', schedule)
    with FileLease(store.home / 'transition.lock'):
        response = app.test_client().post('/api/profiles/switch', json={'profile_id': target['id']})
    assert response.status_code == 200
    assert seen == ['stop', 'restart']
    assert json.loads((store.home / 'switch.json').read_text())['target'] == target['id']
    with sqlite3.connect(source_db) as connection:
        assert connection.execute('SELECT bank_id FROM bank_queue_entry').fetchall() == [(1,)]
    assert inactive_db.read_bytes() == b'not a database'


def test_switch_stops_work_outside_the_shared_stop_path(profiles_app, monkeypatch):
    from types import SimpleNamespace

    from app.config import LOCAL_USER
    from app.extensions import db
    from app.models import ImageGenerationQueue, ImageSourceJob
    from app.services import image_sources, profile_switch_work, updater

    app, store = profiles_app
    target = store.create('Example')
    monkeypatch.setenv('LDS_RESTART_MODE', 'supervisor')
    monkeypatch.setenv('LDS_PROFILE_SWITCH_SUPPORTED', '1')
    control = image_sources.runtime(app)
    control['active'] = 'example-active'
    seen = []
    app.extensions['video_auto_continue'] = SimpleNamespace(
        lock=threading.RLock(), record={'state': {'id': 'example-auto', 'enabled': True}},
        stop=lambda session: seen.append(session), thread=None,
    )
    with app.app_context():
        for job_id, state in [('example-active', 'running'), ('example-waiting', 'queued')]:
            db.session.add(ImageSourceJob(id=job_id, user_id=LOCAL_USER, state=state,
                                          provider='example.invalid', url='https://example.invalid/',
                                          destination='bank'))
        db.session.add(ImageGenerationQueue(job_id='example-render', user_id=LOCAL_USER))
        db.session.commit()

    def schedule(**_options):
        seen.append('restart')
        return True

    monkeypatch.setattr(profile_switch_work, '_dispatch_auto_resolved_cancellation', seen.append)
    monkeypatch.setattr(updater, 'schedule_restart', schedule)
    response = app.test_client().post('/api/profiles/switch', json={'profile_id': target['id']})
    assert response.status_code == 200
    assert seen[-1] == 'restart'
    assert sorted(seen[:-1]) == ['example-auto', 'example-render']
    assert control['cancel'].is_set()
    with app.app_context():
        assert db.session.get(ImageSourceJob, 'example-waiting').state == 'cancelled'
        render = ImageGenerationQueue.query.filter_by(job_id='example-render').one()
        assert render.status == 'cancelled'
        assert render.error_message == 'Cancelled during a profile switch.'


def test_switch_does_not_require_plugin_restart_safety(profiles_app, monkeypatch):
    from app.plugins import restart
    from app.services import updater
    app, store = profiles_app
    target = store.create('Example')
    monkeypatch.setenv('LDS_RESTART_MODE', 'supervisor')
    monkeypatch.setenv('LDS_PROFILE_SWITCH_SUPPORTED', '1')
    monkeypatch.delitem(app.extensions, restart._EXTENSION)
    monkeypatch.delitem(app.extensions, 'lds_plugins')
    monkeypatch.setattr(updater, 'schedule_restart', lambda **_options: True)
    assert app.test_client().post('/api/profiles/switch', json={'profile_id': target['id']}).status_code == 200


@pytest.mark.parametrize('token', [None, 'example-target-token'])
@pytest.mark.parametrize('outcome', ['scheduled', 'refused', 'failed'])
@pytest.mark.parametrize('remote,bound_host', [('198.51.100.9', '0.0.0.0'), ('127.0.0.1', '127.0.0.1')])
def test_profile_switch_survives_restart_conflicts_without_exposing_credentials(profiles_app, monkeypatch, token, outcome, remote, bound_host):
    from urllib.parse import urlsplit
    from app import config as cfg
    from app.plugins.restart import _EXTENSION
    from app.services import updater
    app, store = profiles_app
    cfg.save_config({'server': {'access_token': 'example-source-token'}})
    settings = {'server': {'host': '127.0.0.1', 'require_token': False},
                'example': {'keep': 'target-setting'}}
    if token:
        settings['server']['access_token'] = token
    target = store.create('Example', config=settings)
    # Emulate an older profile with its original local-only settings.
    Path(target['paths']['LDS_CONFIG']).write_text(json.dumps(settings), encoding='utf-8')
    source_path = Path(store.get('default')['paths']['LDS_CONFIG'])
    source_bytes = source_path.read_bytes()
    app.config['LDS_BOUND_HOST'] = bound_host
    monkeypatch.delenv('LDS_HOST', raising=False)
    monkeypatch.setenv('LDS_RESTART_MODE', 'supervisor')
    monkeypatch.setenv('LDS_PROFILE_SWITCH_SUPPORTED', '1')
    gate = app.extensions[_EXTENSION]
    seen = []

    def schedule(**_options):
        seen.append(json.loads((store.home / 'switch.json').read_text()))
        if outcome == 'failed':
            raise OSError('Example restart failure')
        return outcome == 'scheduled'

    monkeypatch.setattr(updater, 'schedule_restart', schedule)
    response = app.test_client().post('/api/profiles/switch',
        json={'profile_id': target['id']},
        environ_overrides={'REMOTE_ADDR': remote})
    saved = json.loads(Path(target['paths']['LDS_CONFIG']).read_text())
    assert source_path.read_bytes() == source_bytes
    assert store.selected() == 'default'
    assert response.status_code == 200
    assert saved['server']['host'] == '0.0.0.0'
    assert saved['server']['require_token'] is False
    assert saved['server'].get('access_token') == token
    assert not urlsplit(response.get_json()['destination']).query
    assert saved['example'] == settings['example']
    assert gate.switching
    assert seen == [{'source': 'default', 'target': target['id']}]
    assert json.loads((store.home / 'switch.json').read_text()) == seen[0]
    response.close()


def test_profile_switch_does_not_override_a_local_host_environment(profiles_app, monkeypatch):
    app, store = profiles_app
    target = store.create('Example')
    path = Path(target['paths']['LDS_CONFIG'])
    original = path.read_bytes()
    app.config['LDS_BOUND_HOST'] = '0.0.0.0'
    monkeypatch.setenv('LDS_HOST', '127.0.0.1')
    monkeypatch.setenv('LDS_RESTART_MODE', 'supervisor')
    monkeypatch.setenv('LDS_PROFILE_SWITCH_SUPPORTED', '1')
    response = app.test_client().post('/api/profiles/switch',
        json={'profile_id': target['id']},
        environ_overrides={'REMOTE_ADDR': '198.51.100.9'})
    assert response.status_code == 409
    assert 'code' not in response.get_json()
    assert path.read_bytes() == original
    assert not (store.home / 'switch.json').exists()


def test_profile_freeze_excludes_its_writer_but_refuses_inflight_reads():
    from app.plugins.restart import RestartBlocked, _Gate
    gate = _Gate()
    own, other = object(), object()
    gate.writers.add(own)
    gate.readers[other] = '/api/example'
    with pytest.raises(RestartBlocked):
        gate.freeze(own, 'Example profile change.')
    assert gate.frozen is False
    gate.readers.clear()
    gate.freeze(own, 'Example profile change.')
    assert gate.frozen is True
    gate.release()


def test_profile_switch_gives_a_brief_concurrent_read_time_to_finish(profiles_app):
    from app.plugins.restart import _EXTENSION, drain_for_profile_switch
    app, _store = profiles_app
    gate = app.extensions[_EXTENSION]
    poll = object()
    gate.readers[poll] = '/api/example-poll'

    def finish_poll():
        with gate.lock:
            gate.readers.pop(poll, None)
            gate.lock.notify_all()

    timer = threading.Timer(0.05, finish_poll)
    timer.start()
    try:
        with app.test_request_context(), drain_for_profile_switch():
            assert not gate.readers
            assert app.test_client().get('/api/profiles').status_code == 503
    finally:
        timer.join()


def test_profile_freeze_still_refuses_a_read_that_will_not_drain():
    """Bank moves still require an idle server."""
    from app.plugins.restart import RestartBlocked, _Gate
    gate = _Gate()
    own, stuck = object(), object()
    gate.writers.add(own)
    gate.readers[stuck] = '/api/example-stuck'
    with pytest.raises(RestartBlocked, match='still running'):
        gate.freeze(own, 'Example profile change.', drain_timeout=0.1)
    assert gate.frozen is False


def test_a_poll_arriving_during_the_drain_is_turned_away(profiles_app):
    """New reads must not refill the set a freeze is waiting to empty.

    Without this the drain could wait out its whole timeout while the
    dashboard's 2s pollers kept handing it fresh reads.
    """
    from app.plugins.restart import _EXTENSION
    app, _store = profiles_app
    gate = app.extensions[_EXTENSION]
    with gate.lock:
        gate.draining = True
    try:
        response = app.test_client().get('/api/profiles')
        assert response.status_code == 503
        assert response.get_json()['code'] == 'restarting'
    finally:
        with gate.lock:
            gate.draining = False
            gate.lock.notify_all()
    assert app.test_client().get('/api/profiles').status_code == 200


def test_a_cold_capability_probe_does_not_block_a_profile_change():
    """REGRESSION — /api/capabilities takes ~10s on a cold cache.

    It probes installed tooling and answers in milliseconds once warm, so a
    setup re-check just before a click left it running well past the drain and
    the switch refused for the whole probe. It guards no state a profile change
    waits for, so it must never enter the reader set.
    """
    from app.plugins.restart import _UNBLOCKING_READS
    assert '/api/capabilities' in _UNBLOCKING_READS


def test_the_capability_probe_is_admitted_without_being_counted(profiles_app, monkeypatch):
    """The exempt path is admitted and served, but never counted as in flight."""
    from app.plugins import restart
    from app.plugins.restart import _EXTENSION
    app, _store = profiles_app
    gate = app.extensions[_EXTENSION]
    seen = {}

    @app.route('/__probe_caps')
    def _probe():
        from flask import jsonify as _j
        seen['readers'] = dict(gate.readers)
        return _j({'ok': True})

    monkeypatch.setattr(restart, '_UNBLOCKING_READS', frozenset(('/__probe_caps',)))
    assert app.test_client().get('/__probe_caps').status_code == 200
    assert seen['readers'] == {}, 'an exempt probe must not count as work in flight'
    # A freeze proceeds immediately even while such a probe is in flight.
    own = object()
    gate.readers.clear()
    gate.freeze(own, 'Example profile change.', drain_timeout=0.1)
    assert gate.frozen is True
    gate.release()


def test_stalled_cancellation_shares_one_budget(profiles_app, monkeypatch):
    import time
    from app.services import profile_switch_work as work, updater
    app, store = profiles_app
    target = store.create('Second')
    gate = threading.Event()
    started = threading.Event()

    def stall(*args):
        started.set()
        gate.wait(5)

    monkeypatch.setenv('LDS_RESTART_MODE', 'supervisor')
    monkeypatch.setenv('LDS_PROFILE_SWITCH_SUPPORTED', '1')
    monkeypatch.setattr(work, 'SWITCH_SECONDS', 0.65)
    monkeypatch.setattr(work, '_stop_auto_continuation', stall)
    monkeypatch.setattr(work.global_stop, 'stop_everything', stall)
    monkeypatch.setattr(updater, 'schedule_restart', lambda **kwargs: False)
    start = time.monotonic()
    try:
        response = app.test_client().post('/api/profiles/switch', json={'profile_id': target['id']})
        assert started.is_set()
        assert time.monotonic() - start < 1
        assert response.status_code == 200
        assert store.consume_switch('default') == target['id']
    finally:
        gate.set()


def test_mutations_require_matching_browser_and_boot(profiles_app):
    app, store = profiles_app
    client = app.test_client()
    catalog = client.get('/api/profiles').get_json()
    boot = client.get('/api/profiles/ready').get_json()['boot']
    assert boot == catalog['boot'] == client.get('/api/health').get_json()['boot']
    assert catalog['execution_profile'] == 'default'
    assert catalog['scopes'] == ['default', 'all']
    for identity in ({}, {'X-LDS-Profile': 'wrong', 'X-LDS-Boot': boot},
                     {'X-LDS-Profile': 'default', 'X-LDS-Boot': 'old'}):
        response = client.post('/api/profiles', json={'name': 'Second'},
                               headers={'Sec-Fetch-Site': 'same-origin', **identity})
        assert response.status_code == 409
        assert response.get_json()['code'] == 'stale_profile'
    assert len(store.profiles()) == 1
    response = client.post('/api/profiles', json={'name': 'Second'},
                           headers={'X-LDS-Profile': 'default', 'X-LDS-Boot': boot})
    assert response.status_code == 200


@pytest.mark.plugins("video")
def test_combined_library_is_read_only_and_owner_scoped(profiles_app, monkeypatch):
    from PIL import Image
    from sqlalchemy import create_engine, text
    from sqlalchemy.exc import OperationalError
    from sqlalchemy.orm import Session
    from app.config import LOCAL_USER
    from app.extensions import db
    from app.models import (BankImage, FaceDataset, ImageBank, TrainingRunRecord,
                            VideoBank, VideoDataset)
    from app.services import bank_groups, profile_catalog

    app, store = profiles_app
    monkeypatch.setattr(profile_catalog, 'ProfileStore', lambda: store)
    second = store.create('Second')
    locked = store.create('Locked', config={'server': {'require_token': True}})
    missing = store.create('Missing')
    for profile in (store.get('default'), second, locked):
        root = Path(profile['paths']['LDS_DATA_DIR'])
        root.mkdir(exist_ok=True, parents=True)
        engine = create_engine(f"sqlite:///{root / 'studio.db'}")
        db.metadata.create_all(engine)
        with Session(engine) as session:
            session.add_all([
                ImageBank(id=1, user_id=LOCAL_USER, name='Sample', source_path=str(root)),
                ImageBank(id=2, user_id='other', name='Private', source_path=str(root)),
                FaceDataset(id=1, user_id=LOCAL_USER, name='Example', trigger_word='sample'),
                VideoBank(id=1, user_id=LOCAL_USER, name='Video', source_path=str(root)),
                VideoDataset(id=1, user_id=LOCAL_USER, name='Clips', target_profile='test', output_dir=str(root)),
                TrainingRunRecord(id=1, dataset_id=1, family='anima', source='local', fingerprint='one', version=1),
            ])
            session.flush()
            session.add(BankImage(id=1, bank_id=1, relpath='preview.png'))
            session.commit()
        engine.dispose()
        Image.new('RGB', (10, 20), 'blue' if profile == second else 'red').save(root / 'preview.png')
    with profile_catalog.read_library(second) as session:
        with pytest.raises(OperationalError, match='readonly'):
            session.execute(text('CREATE TABLE forbidden (id INTEGER)'))
    client = app.test_client()
    expected = {('default', 1), (second['id'], 1)}
    for route, key in [('banks', 'banks'), ('dataset/list', 'datasets'), ('video-banks', 'banks'),
                       ('video-datasets', 'datasets'), ('dataset/train/runs', 'recent')]:
        result = client.get(f'/api/{route}?scope=all').get_json()
        assert {(r['profile_id'], r['id']) for r in result[key]} == expected
        assert result['unavailable_profiles'] == [missing['id']]
    assert not (Path(missing['paths']['LDS_DATA_DIR']) / 'studio.db').exists()
    cards = client.get('/api/banks?scope=all&view=cards').get_json()['banks']
    assert len(cards) == 2 and all(card['instance_id'] and card['profile_name'] for card in cards)
    assert not bank_groups.build_groups(cards)
    first, other = [card['preview_urls'][0] for card in cards]
    assert first != other
    a, b = client.get(first), client.get(other)
    assert a.status_code == b.status_code == 200 and a.data != b.data
    assert client.get(f"/api/profiles/{locked['id']}/media/bank/1/1").status_code == 404
    assert client.get('/api/profiles/default/media/bank/2/1').status_code == 404


def test_interrupted_switch_clears_only_waiting_work_before_restore(profiles_app):
    from app.config import LOCAL_USER
    from app.extensions import db
    from app.models import BankQueueEntry, ClusterJob, ImageGenerationQueue
    from app.services import lora_training, profile_switch_work
    app, store = profiles_app
    other = store.create('Second')
    store.request_switch('default', other['id'])
    store.consume_switch('default')
    with app.app_context():
        db.session.add(BankQueueEntry(bank_id=1, user_id=LOCAL_USER))
        db.session.add(ClusterJob(job_id='remote', device_id='sample', kind='vision'))
        for status in ('completed', 'pending', 'stalled'):
            db.session.add(ImageGenerationQueue(user_id=LOCAL_USER, job_id=status, status=status))
        lora_training._save_queue([{'dataset_id': 1}])
        profile_switch_work.finish_queue_clear(LOCAL_USER)
        assert not lora_training.get_train_queue()
        assert not BankQueueEntry.query.count()
        assert ClusterJob.query.one().status == 'cancelled'
        assert {job.job_id: job.status for job in ImageGenerationQueue.query.all()} == {
            'completed': 'completed', 'pending': 'cancelled', 'stalled': 'stalled'}
        lora_training._save_queue([{'dataset_id': 2}])
        profile_switch_work.finish_queue_clear(LOCAL_USER)
        assert lora_training.get_train_queue() == [{'dataset_id': 2}]
