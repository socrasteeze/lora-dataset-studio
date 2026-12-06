from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from threading import Event, Lock
from time import monotonic, sleep

import pytest

from app.gpu_window import GpuBusyError, HOLD_TRAINING, HOLD_VISION
from app.routes import datasets
from app.services import caption_queue, dataset_activity


def _create(client, number):
    response = client.post('/api/dataset/create', json={
        'name': f'Dataset {number}', 'trigger_word': f'sample{number}',
    })
    assert response.status_code == 200
    return response.get_json()['id']


def _caption(client, dataset_id, **options):
    return client.post(f'/api/dataset/{dataset_id}/caption', json=options)


def _stop(client, dataset_id):
    return client.post(f'/api/dataset/{dataset_id}/caption/cancel', json={})


def _queued(dataset_id, detail):
    deadline = monotonic() + 5
    while monotonic() < deadline:
        activity = dataset_activity.get(dataset_id)
        if activity and activity.get('detail') == detail:
            return activity
        sleep(0.01)
    pytest.fail(f'Expected activity detail {detail!r}')


@pytest.fixture
def caption_requests(app, monkeypatch):
    gpu = Lock()
    first_started = Event()
    release_first = Event()
    order = []

    @contextmanager
    def vision_window(*, flag_ttl):
        if not gpu.acquire(blocking=False):
            raise GpuBusyError('a vision task is already running', hold=HOLD_VISION)
        try:
            yield
        finally:
            gpu.release()

    def caption_images(_user, dataset_id, **kwargs):
        assert dataset_activity.get(dataset_id) is None
        token = dataset_activity.begin(dataset_id, 'recaption' if kwargs['force'] else 'caption')
        try:
            order.append(dataset_id)
            if len(order) == 1:
                first_started.set()
                assert release_first.wait(15)
            return 1
        finally:
            dataset_activity.end(token)

    monkeypatch.setattr(datasets, 'gpu_exclusive_vision_window', vision_window)
    monkeypatch.setattr(datasets.svc, 'caption_images', caption_images)
    monkeypatch.setattr(datasets.svc, 'dual_captions_enabled', lambda _ds: False)
    with ThreadPoolExecutor(max_workers=3) as executor:
        def start(dataset_id, **options):
            return executor.submit(_caption, app.test_client(), dataset_id, **options)

        try:
            yield start, first_started, release_first, order
        finally:
            release_first.set()


def test_caption_requests_run_in_fifo_order(client, caption_requests):
    start, first_started, release_first, order = caption_requests
    first, second, third = (_create(client, n) for n in range(1, 4))
    first_pass = start(first)
    assert first_started.wait(5)
    second_pass = start(second)
    _queued(second, 'Queued')
    third_pass = start(third)
    _queued(third, 'Queued · #2')
    assert order == [first]
    assert not second_pass.done() and not third_pass.done()

    release_first.set()
    for request in (first_pass, second_pass, third_pass):
        response = request.result(timeout=5)
        assert response.status_code == 200
        assert response.get_json()['ok'] is True
    assert order == [first, second, third]
    assert not caption_queue._waiting
    assert all(dataset_activity.get(n) is None for n in (first, second, third))


def test_stop_cancels_queued_recaption(client, caption_requests):
    start, first_started, release_first, order = caption_requests
    first, second = (_create(client, n) for n in range(1, 3))
    first_pass = start(first)
    assert first_started.wait(5)
    queued = start(second, force=True)
    assert _queued(second, 'Queued')['kind'] == 'recaption'

    assert _stop(client, second).status_code == 200
    response = queued.result(timeout=5)
    assert response.status_code == 200
    assert response.get_json() == {
        'ok': True, 'captioned': 0, 'stopped': True, 'engines': {},
        'skipped': 0, 'skipped_reason': '',
    }
    assert order == [first]
    assert not first_pass.done()
    assert dataset_activity.get(second) is None
    assert not dataset_activity.cancel_requested(second)
    assert not caption_queue._waiting

    release_first.set()
    assert first_pass.result(timeout=5).status_code == 200


def test_duplicate_caption_refuses_running_and_queued_datasets(client, caption_requests):
    start, first_started, release_first, _order = caption_requests
    first, second = (_create(client, n) for n in range(1, 3))
    first_pass = start(first)
    assert first_started.wait(5)
    second_pass = start(second)
    _queued(second, 'Queued')

    assert _stop(client, first).status_code == 200
    for dataset_id in (first, second):
        conflict = _caption(client, dataset_id)
        assert conflict.status_code == 409
        assert conflict.get_json()['error'] == 'Captioning is already running or queued on this dataset.'
    assert dataset_activity.cancel_requested(first)

    release_first.set()
    assert first_pass.result(timeout=5).get_json()['stopped'] is True
    assert second_pass.result(timeout=5).status_code == 200


@pytest.mark.parametrize('hold', [None, HOLD_TRAINING])
def test_non_vision_gpu_hold_still_refuses_without_retry(client, monkeypatch, hold):
    dataset_id = _create(client, 1)
    attempts = []

    def refuse(**_kwargs):
        assert not attempts
        attempts.append(1)
        raise GpuBusyError('GPU unavailable for fixture', hold=hold)

    def unexpected_caption(*_args, **_kwargs):
        pytest.fail('Captioning started without the vision window')

    monkeypatch.setattr(datasets, 'gpu_exclusive_vision_window', refuse)
    monkeypatch.setattr(datasets.svc, 'caption_images', unexpected_caption)
    response = _caption(client, dataset_id)
    assert response.status_code == 503
    assert response.get_json() == {'error': 'GPU busy', 'detail': 'GPU unavailable for fixture'}
    assert dataset_activity.get(dataset_id) is None
    assert not caption_queue._waiting
