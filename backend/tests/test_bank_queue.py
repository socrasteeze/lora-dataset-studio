"""🗃️ Image bank — the cross-bank "Launch all" queue.

Line up several banks and let them run back-to-back, one at a time, instead of a
second bank's GPU pass being rejected (503) while another runs. Under TESTING
every bank_jobs job runs INLINE, so an enqueue drains the whole queue
synchronously (see bank_queue.enqueue) — which lets us assert ordering and the
persisted per-bank pipeline reports directly. The FIFO/dedupe/cancel bookkeeping
is exercised separately with the worker stubbed out so entries stay put.
"""
import os

import pytest
from PIL import Image

from app.services import bank_jobs, bank_queue


def test_queue_worker_releases_connection_before_wait(app, monkeypatch):
    from sqlalchemy import text

    from app.extensions import db

    monkeypatch.setattr(bank_queue._current, 'lane', bank_queue._LOCAL_LANE, raising=False)
    with app.app_context():
        db.session.execute(text('SELECT 1')).scalar()
        assert db.session().in_transaction()
        observed = []
        monkeypatch.setattr(bank_jobs, 'wait_for_end',
                            lambda *_: observed.append(db.session().in_transaction()))
        bank_queue._wait_for_a_job_to_end(0)
        assert observed == [False]


def _save(path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    Image.new('RGB', (32, 32), (128, 128, 128)).save(path, 'JPEG', quality=90)


def _mkbank(client, tmp_path, name):
    src = tmp_path / name
    _save(str(src / 'a.jpg'))
    _save(str(src / 'b.jpg'))
    r = client.post('/api/bank/create', json={'name': name, 'folder': str(src)})
    assert r.status_code == 200, r.get_json()
    return r.get_json()['id']


def _mock_heavy(monkeypatch, svc, order=None):
    """Neutralize the GPU/ML passes so the pipeline runs as pure bookkeeping."""
    for name in ('_score_prereq', '_watermark_prereq', '_faces_prereq',
                 '_framing_prereq', '_caption_prereq'):
        monkeypatch.setattr(svc, name, lambda: None)
    monkeypatch.setattr(svc, '_gpu_busy_reason', lambda: None)

    def _fake(step):
        def factory(*_a, **_k):
            def run(job):
                if order is not None:
                    order.append(step)
            return run
        return factory
    for name, step in (('_score_job', 'score'), ('_watermark_job', 'watermark'),
                       ('_faces_job', 'faces'), ('_framing_job', 'framing'),
                       ('_caption_job', 'caption')):
        monkeypatch.setattr(svc, name, _fake(step))
    monkeypatch.setattr(svc, 'rebuild_semantic_dup_groups', lambda *_a, **_k: 0)


def _report(client, bank_id):
    return client.get(f'/api/bank/{bank_id}').get_json().get('pipeline_report')


# --- end-to-end (real synchronous drain under TESTING) -----------------------
def test_queue_runs_a_banks_pipeline(client, tmp_path, monkeypatch):
    from app.services import image_bank_service as svc
    bank_queue.reset()
    _mock_heavy(monkeypatch, svc)
    bank_id = _mkbank(client, tmp_path, 'B1')
    r = client.post(f'/api/bank/{bank_id}/queue',
                    json={'steps': ['scan', 'score'], 'resolve_dups': False})
    assert r.status_code == 202, r.get_json()
    report = _report(client, bank_id)
    assert report is not None
    assert [s['step'] for s in report['steps']] == ['scan', 'score']
    # Drained synchronously, so the queue is empty again.
    assert bank_queue.snapshot()['items'] == []


def test_queue_runs_multiple_banks_in_fifo_order(client, tmp_path, monkeypatch):
    from app.services import image_bank_service as svc
    bank_queue.reset()
    _mock_heavy(monkeypatch, svc)
    a = _mkbank(client, tmp_path, 'A')
    b = _mkbank(client, tmp_path, 'B')
    client.post(f'/api/bank/{a}/queue', json={'steps': ['scan']})
    # First enqueue drained fully under TESTING → bank A already has its report
    # before B is ever queued: proof the runs are serialized, not interleaved.
    assert _report(client, a) is not None
    client.post(f'/api/bank/{b}/queue', json={'steps': ['scan']})
    assert _report(client, b) is not None


def test_queue_add_unknown_bank_is_404(client):
    bank_queue.reset()
    r = client.post('/api/bank/999999/queue', json={'steps': ['scan']})
    assert r.status_code == 404


def test_queue_empty_steps_is_400(client, tmp_path, monkeypatch):
    from app.services import image_bank_service as svc
    bank_queue.reset()
    _mock_heavy(monkeypatch, svc)
    bank_id = _mkbank(client, tmp_path, 'B')
    r = client.post(f'/api/bank/{bank_id}/queue', json={'steps': []})
    assert r.status_code == 400


def test_queue_skips_a_launch_that_raises(client, tmp_path, monkeypatch):
    """A bank whose pipeline can't launch (e.g. deleted mid-queue) is dropped, not
    crashed on — the worker keeps going."""
    from app.services import image_bank_service as svc
    bank_queue.reset()
    _mock_heavy(monkeypatch, svc)
    bank_id = _mkbank(client, tmp_path, 'B')
    monkeypatch.setattr(svc, 'start_pipeline',
                        lambda *_a, **_k: (_ for _ in ()).throw(ValueError('gone')))
    r = client.post(f'/api/bank/{bank_id}/queue', json={'steps': ['scan']})
    assert r.status_code == 202
    assert bank_queue.snapshot()['items'] == []    # dropped cleanly


# --- FIFO / dedupe / cancel bookkeeping (worker stubbed so entries persist) --
def _freeze_worker(monkeypatch):
    """Stop the drain from consuming entries, so enqueue just records them."""
    monkeypatch.setattr(bank_queue, '_process_next', lambda _app: False)


def test_dedupe_rejects_a_second_entry_for_the_same_bank(app, monkeypatch):
    bank_queue.reset()
    _freeze_worker(monkeypatch)
    bank_queue.enqueue(app, 'local', 1, steps=['scan'])
    try:
        bank_queue.enqueue(app, 'local', 1, steps=['scan'])
        assert False, 'expected BankAlreadyQueued'
    except bank_queue.BankAlreadyQueued as e:
        assert e.bank_id == 1


def test_snapshot_reports_positions(app, monkeypatch):
    bank_queue.reset()
    _freeze_worker(monkeypatch)
    bank_queue.enqueue(app, 'local', 1, steps=['scan'])
    bank_queue.enqueue(app, 'local', 2, steps=['scan'])
    snap = bank_queue.snapshot()
    assert [(i['bank_id'], i['position']) for i in snap['items']] == [(1, 1), (2, 2)]
    assert bank_queue.state_for(2) == {'state': 'pending', 'position': 2}
    assert bank_queue.state_for(99) is None


def test_cancel_pending_and_clear(app, monkeypatch):
    bank_queue.reset()
    _freeze_worker(monkeypatch)
    bank_queue.enqueue(app, 'local', 1, steps=['scan'])
    bank_queue.enqueue(app, 'local', 2, steps=['scan'])
    assert bank_queue.cancel(1) is True
    assert [i['bank_id'] for i in bank_queue.snapshot()['items']] == [2]
    assert bank_queue.cancel(99) is False          # not queued
    assert bank_queue.clear() == 1                 # the remaining entry
    assert bank_queue.snapshot()['items'] == []


def _queue_with_one_running(app, monkeypatch):
    """Bank 1 running, banks 2 and 3 waiting; bank_jobs.cancel is recorded."""
    from app.services import bank_jobs
    bank_queue.reset()
    _freeze_worker(monkeypatch)
    cancelled = []
    monkeypatch.setattr(bank_jobs, 'cancel', lambda bid: cancelled.append(bid))
    for bid in (1, 2, 3):
        bank_queue.enqueue(app, 'local', bid, steps=['scan'])
    bank_queue._queue[0]['state'] = 'running'
    return cancelled


def test_clear_pending_only_keeps_the_running_bank(app, monkeypatch):
    # "Clear waiting" tidies the line without stopping the bank mid-run.
    cancelled = _queue_with_one_running(app, monkeypatch)
    assert bank_queue.clear(pending_only=True) == 2
    snap = bank_queue.snapshot()
    assert [(i['bank_id'], i['state']) for i in snap['items']] == [(1, 'running')]
    assert snap['running_bank_ids'] == [1]
    assert cancelled == []


def test_clear_without_pending_only_still_stops_the_running_bank(app, monkeypatch):
    # The default is unchanged: global stop and older tabs rely on it.
    cancelled = _queue_with_one_running(app, monkeypatch)
    assert bank_queue.clear() == 3
    assert bank_queue.snapshot()['items'] == []
    assert cancelled == [1]


def test_clear_route_honours_pending_only(app, client, monkeypatch):
    cancelled = _queue_with_one_running(app, monkeypatch)
    r = client.post('/api/bank-queue/clear', json={'pending_only': True})
    assert r.status_code == 200
    assert r.get_json() == {'ok': True, 'removed': 2}
    assert [i['bank_id'] for i in bank_queue.snapshot()['items']] == [1]
    assert cancelled == []
    # Only a literal true narrows it; anything else is the whole queue.
    r = client.post('/api/bank-queue/clear', json={'pending_only': 'yes'})
    assert r.get_json() == {'ok': True, 'removed': 1}
    assert cancelled == [1]


@pytest.mark.parametrize('state, kind, should_cancel', [
    ('running', 'pipeline', True),
    ('pending', 'score', False),
])
def test_queue_stop_is_reachable_while_bank_has_a_live_job(
        app, client, monkeypatch, state, kind, should_cancel):
    """Stop a queued pipeline without unlocking edits or stopping another pass."""
    bank_queue.reset()
    _freeze_worker(monkeypatch)
    bank_queue.enqueue(app, 'local', 1, steps=['scan'])
    bank_queue.enqueue(app, 'local', 2, steps=['scan'])
    with bank_queue._lock:
        bank_queue._find(1)['state'] = state
    job = bank_jobs.reserve(1, kind)
    stopped = []
    bank_jobs.set_cancel_hook(job, lambda: stopped.append(1))
    try:
        blocked = client.delete('/api/bank/1')
        assert blocked.status_code == 409
        assert blocked.get_json()['busy_kind'] == kind

        response = client.delete('/api/bank-queue/1')
        assert response.status_code == 200, response.get_json()
        assert response.get_json() == {'ok': True}
        assert job['cancelled'] is should_cancel
        assert stopped == ([1] if should_cancel else [])
        assert bank_queue.state_for(1) is None
        assert [(item['bank_id'], item['position'])
                for item in bank_queue.snapshot()['items']] == [(2, 1)]
        # A stop request does not release the job's ownership before it exits.
        assert bank_jobs.running(1)
        assert client.delete('/api/bank/1').status_code == 409
    finally:
        bank_jobs.abort(job)
        bank_queue.reset()


def test_queue_stop_missing_entry_does_not_cancel_live_job(client):
    bank_queue.reset()
    job = bank_jobs.reserve(1, 'pipeline')
    try:
        response = client.delete('/api/bank-queue/1')
        assert response.status_code == 404
        assert response.get_json() == {'error': 'not queued'}
        assert job['cancelled'] is False
    finally:
        bank_jobs.abort(job)


def test_queue_remove_pending_entry_without_a_live_job(app, client, monkeypatch):
    bank_queue.reset()
    _freeze_worker(monkeypatch)
    bank_queue.enqueue(app, 'local', 1, steps=['scan'])
    try:
        response = client.delete('/api/bank-queue/1')
        assert response.status_code == 200
        assert response.get_json() == {'ok': True}
        assert bank_queue.snapshot()['items'] == []
    finally:
        bank_queue.reset()
