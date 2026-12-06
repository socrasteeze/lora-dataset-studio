from contextlib import ExitStack, contextmanager
from threading import Condition

from ..gpu_window import GpuBusyError, HOLD_VISION
from . import dataset_activity

_condition = Condition()
_waiting = []
_admitted = set()


class Cancelled(Exception):
    pass


def _detail(position):
    return 'Queued' if position == 1 else f'Queued · #{position}'


@contextmanager
def queued_vision_window(dataset_id, kind, window):
    with _condition:
        if dataset_id in _admitted or dataset_activity.running(
                dataset_id, dataset_activity.CANCELLABLE_KINDS):
            raise RuntimeError('Captioning is already running or queued on this dataset.')
        token = dataset_activity.begin(dataset_id, kind, detail=_detail(len(_waiting) + 1))
        _waiting.append(dataset_id)
        _admitted.add(dataset_id)

    started = False
    try:
        with ExitStack() as stack:
            try:
                while True:
                    with _condition:
                        if dataset_activity.cancel_requested(dataset_id):
                            raise Cancelled
                        position = _waiting.index(dataset_id) + 1
                        dataset_activity.progress(token, detail=_detail(position))
                        if position != 1:
                            _condition.wait(timeout=1.0)
                            continue
                    try:
                        stack.enter_context(window())
                    except GpuBusyError as exc:
                        if exc.hold != HOLD_VISION:
                            raise
                    else:
                        break
                    with _condition:
                        _condition.wait(timeout=1.0)
            finally:
                with _condition:
                    _waiting.remove(dataset_id)
                    dataset_activity.end(token)
                    _condition.notify_all()

            # Stop can arrive while the vision window is opening.
            if dataset_activity.cancel_requested(dataset_id):
                raise Cancelled
            started = True
            yield
    finally:
        with _condition:
            if not started:
                dataset_activity.clear_cancel(dataset_id)
            _admitted.remove(dataset_id)
            _condition.notify_all()
