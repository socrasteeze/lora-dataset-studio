"""Apply plugin changes only after closing the server's work admissions.

The desktop supervisor owns the relaunch. On success the admission locks stay
held until that process exits: releasing them after scheduling would leave a
window in which a background scheduler could start work before the exit. A
failed safety check or failed scheduling releases everything immediately.
"""
from __future__ import annotations
from ..timeout_settings import network_timeout

import errno
import logging
import threading
from contextlib import contextmanager
from urllib.parse import urlsplit

from flask import current_app, g, jsonify, request
import requests

log = logging.getLogger(__name__)
_EXTENSION = 'lds_plugin_restart_gate'
_TOKEN = '_lds_plugin_mutation'
_BUSY = 'Work is still running or being admitted. Let it finish before applying plugin changes.'
_RESTARTING = 'LDS is restarting. Wait for it to reconnect before making changes.'
# Bound how long a profile change waits for in-flight requests.
_READ_DRAIN_SECONDS = 5.0
# Read-only probes of the machine (installed tooling, GPU, reachable services)
# that answer in milliseconds warm but take ten seconds or more on a cold cache.
# They hold no state a profile change has to wait for, and waiting for one made
# the switch refuse for as long as the probe ran. Admitted, never counted.
_UNBLOCKING_READS = frozenset((
    '/api/capabilities',
    '/api/capabilities/startup',
    # A POST only because it re-verifies on every page load. Same probe; the one
    # write it makes is an atomic replace, so a restart cannot leave it torn.
    '/api/setup-state/recheck',
))
_ACTIVE_QUEUE = ('pending', 'processing', 'sent_to_comfy', 'cancel_requested', 'stalled')


class RestartBlocked(RuntimeError):
    pass


class _Gate:
    def __init__(self):
        self.lock = threading.Condition()
        self.writers = set()
        self.readers = {}  # token -> request path, so a timeout can name it
        self.frozen = False
        self.draining = False
        self.switching = False
        self.held = []
        self.finished = threading.Event()
        self.message = _RESTARTING

    def _other_reads(self, own_token):
        """Reads in flight that are not this request's own."""
        return {t: p for t, p in self.readers.items() if t is not own_token}

    def freeze(self, own_token=None, message=_RESTARTING, drain_timeout=_READ_DRAIN_SECONDS):
        with self.lock:
            if self.frozen or self.switching:
                raise RestartBlocked(_RESTARTING)
            if self.draining:  # another change is already waiting out the reads
                raise RestartBlocked(_BUSY)
            if self.writers - {own_token}:
                raise RestartBlocked(_BUSY)
            # The UI keeps many short GET polls in flight, so a read almost
            # always overlaps the click. Refusing on contact made a profile
            # change nearly impossible to land; wait for the reads already
            # admitted to finish instead. `draining` turns away reads that
            # arrive while we wait, so the set cannot be refilled under us.
            if message != _RESTARTING and self._other_reads(own_token):
                self.draining = True
                try:
                    drained = self.lock.wait_for(
                        lambda: not self._other_reads(own_token), drain_timeout)
                finally:
                    self.draining = False
                    self.lock.notify_all()
                if not drained:
                    # Name what is still open: without this the refusal is
                    # indistinguishable from a slow route nobody suspects.
                    log.warning('profile freeze timed out; reads still open: %s',
                                sorted(set(self._other_reads(own_token).values())))
                    raise RestartBlocked('Another request is still running. Wait a moment, then retry the profile change.')
            self.frozen = True
            self.message = message
            self.finished.clear()

    def acquire(self, lock):
        # Never wait while holding another lane's lock. Contention means that
        # this request cannot prove idleness; a later Apply can try again.
        if not lock.acquire(blocking=False):
            raise RestartBlocked(_BUSY)
        self.held.append(lock)

    def release(self):
        for lock in reversed(self.held):
            lock.release()
        self.held.clear()
        with self.lock:
            self.frozen = False
        self.finished.set()


def install_gate(app):
    """Register once, before the app serves any requests (including kill switch)."""
    if _EXTENSION in app.extensions:
        return
    gate = app.extensions[_EXTENSION] = _Gate()

    @app.before_request
    def plugin_restart_admission():
        with gate.lock:
            if request.method == 'POST' and request.path.rstrip('/') == '/api/profiles/switch':
                return None
            if gate.switching:
                return jsonify(error=_RESTARTING, code='restarting'), 503
            if request.method == 'GET' and request.path == '/api/profiles/ready':
                return None
            if gate.frozen and gate.message != _RESTARTING:
                return jsonify(error=gate.message, code='restarting'), 503
            if request.method in ('GET', 'HEAD', 'OPTIONS') or request.path.rstrip('/') in _UNBLOCKING_READS:
                # A freeze waiting for reads to drain must not be refilled.
                if gate.draining:
                    return jsonify(error=_RESTARTING, code='restarting'), 503
                if request.path.rstrip('/') in _UNBLOCKING_READS:
                    return None  # admitted, but never blocks a profile change
                token = object()
                gate.readers[token] = request.path
                setattr(g, _TOKEN, token)
                return None
        if request.method == 'POST' and request.path.rstrip('/') == '/api/plugins/apply':
            return None
        with gate.lock:
            if gate.frozen:
                return jsonify(error=gate.message, code='restarting'), 503
            token = object()
            gate.writers.add(token)
            setattr(g, _TOKEN, token)
        return None

    @app.teardown_request
    def plugin_restart_release_request(_error):
        token = g.pop(_TOKEN, None)
        if token is not None:
            with gate.lock:
                gate.writers.discard(token)
                gate.readers.pop(token, None)
                gate.lock.notify_all()  # a freeze may be draining these reads


@contextmanager
def drain_for_profile_switch(*, wait=True):
    """Close HTTP admissions for relaunch and give admitted requests time to finish."""
    gate = current_app.extensions.get(_EXTENSION)
    if gate is None:
        gate = current_app.extensions.setdefault(_EXTENSION, _Gate())
    reserved = False
    try:
        with gate.lock:
            reserved = not gate.switching
            gate.switching = True
            if wait:
                gate.lock.wait_for(lambda: not gate.writers and not gate.readers, _READ_DRAIN_SECONDS)
        yield reserved
    except BaseException:
        if reserved:
            with gate.lock:
                gate.switching = False
        raise


def freeze_profile_work():
    """Reserve idle work lanes for a Bank move."""
    gate = current_app.extensions.get(_EXTENSION)
    registry = current_app.extensions.get('lds_plugins')
    if gate is None or registry is None:
        raise RestartBlocked('Restart safety is unavailable. Restart Studio with start.bat.')
    gate.freeze(g.get(_TOKEN), 'Studio is applying a profile change. Wait before making changes.')
    try:
        from ..extensions import db
        from ..models import BankQueueEntry
        from ..services import bank_queue
        gate.acquire(bank_queue._lock)
        if bank_queue._queue or db.session.query(BankQueueEntry.id).first():
            raise RestartBlocked('Finish or clear the Bank queue before changing profiles.')
        _lock_and_check_work(gate, registry)
        return gate
    except Exception:
        gate.release()
        raise


def _plugin_blockers(registry, changes=()):
    # Use THIS app's registry. Another test/tool app in the same interpreter
    # must not replace the safety checks with its process-global active view.
    def check(name, *args):
        value = []
        for _owner, callback in registry.hooks.get(name, ()):
            value = callback(value, *args)
            if not isinstance(value, (list, tuple)) or any(not isinstance(x, str) for x in value):
                raise RestartBlocked('A plugin could not confirm that its work has stopped.')
        if any(value):
            raise RestartBlocked(next(x for x in value if x))

    check('comfyui.restart_blockers')
    # A retained resource can make permanent removal unsafe without making a
    # restart unsafe: enabled plugins resume their supervision on the next boot.
    for plugin in changes:
        if plugin.get('pending_action') == 'remove' or (
                plugin.get('pending_action') and plugin.get('desired_enabled') is False):
            check('plugin.disable_blockers', plugin['id'])


def _lock_and_check_work(gate, registry, changes=()):
    from .. import setup_installer
    from ..extensions import db
    from ..gpu_window import vision_gpu_window_blocks_gpu
    from ..job_queue import GPU_ARBITER_LOCK, QUEUE_EXECUTION_LOCK, queue_execution_busy, queue_manager
    from ..models import ImageGenerationQueue, ImageSourceJob
    from ..services import bank_jobs, dataset_activity, lora_training, ollama_control, reference_edit_jobs
    from . import environment
    from .lifecycle import state_change_lock

    # Cloud admissions, plugin scripts and Setup all reserve under this lock.
    gate.acquire(state_change_lock)
    _plugin_blockers(registry, changes)

    # Auto takes its own reentrant lock before the GPU lock. A paused handoff
    # still needs a living supervisor, even when its worker thread has stopped.
    runner = current_app.extensions.get('video_auto_continue')
    if runner is not None:
        gate.acquire(runner.lock)
        state = runner.status()
        if runner._busy() or (state and (state.get('enabled') or state.get('draining') or state.get('job_id'))):
            raise RestartBlocked('Stop Auto continuation and let its current clip finish before applying plugin changes.')

    # Match the existing local launch order. The remaining acquisitions never
    # block, so an older request/worker with a different order cannot deadlock.
    source_control = current_app.extensions.get('image_sources')
    if source_control:
        gate.acquire(source_control['lock'])
    if ImageSourceJob.query.filter(ImageSourceJob.state.in_(('queued', 'running'))).first():
        raise RestartBlocked('Stop Image Sources and let its current action finish before restarting.')
    for lock in (lora_training._launch_transaction_lock, lora_training._queue_lock,
                 GPU_ARBITER_LOCK, QUEUE_EXECUTION_LOCK, bank_jobs._lock, dataset_activity._lock,
                 reference_edit_jobs._lock, setup_installer._lock, ollama_control._pull_lock):
        gate.acquire(lock)

    # A terminal queue row may still be copying/associating its result. The
    # execution reservation covers that tail without holding the GPU lock.
    if queue_execution_busy():
        raise RestartBlocked('A generation result is still being finalized. Let it finish before applying plugin changes.')
    if any(not job.get('finished') for job in bank_jobs._jobs.values()):
        raise RestartBlocked('A bank operation is still running. Let it finish before applying plugin changes.')
    if ollama_control._pull and ollama_control._pull.get('state') == 'running':
        raise RestartBlocked('An Ollama model is still downloading. Let it finish before applying plugin changes.')
    if any(dataset_activity._active.values()):
        raise RestartBlocked('A dataset operation is still running. Let it finish before applying plugin changes.')
    if any(candidate.get('status') == 'running' for job in reference_edit_jobs._jobs.values()
           for candidate in job.get('candidates', {}).values()):
        raise RestartBlocked('A reference edit is still running. Let it finish before applying plugin changes.')
    if (any(run.get('state') in ('running', 'queued') for run in setup_installer._runs.values())
            or setup_installer._pip_current is not None or setup_installer._pip_queue
            or any(environment._RUNNING.values())):
        raise RestartBlocked('An installation or plugin script is still running. Let it finish before applying plugin changes.')
    if (vision_gpu_window_blocks_gpu()
            or queue_manager._get_system_state('training_in_progress')
            or queue_manager._get_system_state('vision_in_progress')
            or lora_training.get_train_queue()
            or ImageGenerationQueue.query.filter(ImageGenerationQueue.status.in_(_ACTIVE_QUEUE)).first()):
        raise RestartBlocked('Generation, training or captioning still needs this server. Finish or clear its queue before applying plugin changes.')
    # No SQLite read snapshot is needed across the bounded external queue read.
    db.session.rollback()


def _connection_refused(error):
    pending, seen = [error], set()
    while pending:
        item = pending.pop()
        if id(item) in seen:
            continue
        seen.add(id(item))
        if isinstance(item, OSError) and (item.errno in (errno.ECONNREFUSED, 10061)
                                         or getattr(item, 'winerror', None) == 10061):
            return True
        pending.extend(x for x in (getattr(item, '__cause__', None),
                                   getattr(item, '__context__', None),
                                   getattr(item, 'reason', None),
                                   *getattr(item, 'args', ())) if isinstance(x, BaseException))
    return False


def _comfy_restart_warning():
    """ComfyUI is external to LDS; its queue is advisory for an LDS restart.

    Work owned by LDS is protected by _lock_and_check_work, independently of
    whether ComfyUI is reachable or has unrelated prompts in its queue.
    """
    from .. import config as cfg
    from ..utils.comfyui import comfyui_ignored
    if comfyui_ignored():
        return None  # ignored in Settings: not asked, nothing to warn about
    url = str(cfg.get('comfyui.api_url') or '').rstrip('/')
    unavailable = 'ComfyUI could not be reached or its queue could not be read. LDS will restart anyway.'
    try:
        parsed = urlsplit(url)
        if parsed.scheme not in ('http', 'https') or not parsed.hostname:
            return 'The ComfyUI address is invalid. LDS will restart anyway.'
        # Windows may take about two seconds to report a refused loopback
        # connection. Allow enough time to distinguish a stopped service.
        response = requests.get(f'{url}/queue', timeout=network_timeout((3, 2)), allow_redirects=False)
        data = response.json() if response.status_code == 200 else None
    except requests.ConnectionError as exc:
        if (parsed.hostname in ('localhost', '127.0.0.1', '::1')
                and _connection_refused(exc)):
            return 'ComfyUI is not running. LDS will restart anyway.'
        return unavailable
    except (requests.RequestException, ValueError):
        return unavailable
    if (not isinstance(data, dict) or not isinstance(data.get('queue_running'), list)
            or not isinstance(data.get('queue_pending'), list)):
        return unavailable
    if data['queue_running'] or data['queue_pending']:
        return 'ComfyUI has running or queued work. LDS will restart anyway.'
    return None


def apply_changes():
    from ..services import updater
    from .routes import lifecycle_payload, restart_payload

    restart = restart_payload()
    if restart.get('mode') != 'self':
        return jsonify(error=restart['how'], code='manual_restart_required', restart=restart), 409
    registry = current_app.extensions.get('lds_plugins')
    gate = current_app.extensions.get(_EXTENSION)
    if registry is None or gate is None:
        return jsonify(error='Plugin restart safety is unavailable. Restart LDS manually.', code='restart_unavailable'), 409
    frozen_here = False
    try:
        gate.freeze()
        frozen_here = True
        state = lifecycle_payload(registry)
        if not state.get('pending_restart'):
            raise RestartBlocked('There are no plugin changes waiting to apply.')
        _lock_and_check_work(gate, registry, state.get('plugins', ()))
        comfy_warning = _comfy_restart_warning()
        if comfy_warning:
            log.warning('%s', comfy_warning)
        # False means a previous request already scheduled this process's exit.
        # Keep admissions closed in either case; opening them would be unsafe.
        updater.schedule_restart(block_during_update=True)
    except RestartBlocked as exc:
        if frozen_here:
            gate.release()
        return jsonify(error=str(exc), code='restart_blocked', restart=restart), 409
    except updater.UpdateInProgressError:
        if frozen_here:
            gate.release()
        return jsonify(error='An app update is in progress. Let it finish before applying plugin changes.',
                       code='restart_blocked', restart=restart), 409
    except Exception:
        if frozen_here:
            gate.release()
        log.warning('Plugin restart safety checks or scheduling failed', exc_info=True)
        return jsonify(error='LDS could not verify a safe restart. No plugin changes were applied; try again after checking running work.',
                       code='restart_blocked', restart=restart), 409
    response = jsonify(ok=True, restarting=True, boot_id=state['boot_id'], restart=restart,
                       warnings=[comfy_warning] if comfy_warning else [])
    # Werkzeug calls close AFTER flushing the response. Keep the lock-owning
    # HTTP thread alive until exit, otherwise its identifier could be reused by
    # a fresh background thread and make a retained RLock appear reentrant.
    response.call_on_close(gate.finished.wait)
    return response
