"""Ask the current profile's workers to stop before the supervisor relaunches."""
from datetime import datetime
from threading import Thread
import time

from sqlalchemy import select

from instance_profiles import SWITCH_SECONDS

from ..extensions import db
from ..job_queue import _dispatch_auto_resolved_cancellation, queue_manager
from ..models import ClusterJob, FaceDatasetImage, ImageGenerationQueue, ImageSourceJob
from . import global_stop, image_sources, queue_view


def _stop_image_sources(app, user_id):
    control = app.extensions.get('image_sources')
    if control is None:
        return None
    with control['lock']:
        jobs = ImageSourceJob.query.filter_by(user_id=user_id).filter(
            (ImageSourceJob.state == 'queued') | (ImageSourceJob.id == control['active']),
        ).order_by(ImageSourceJob.state != 'queued').all()
        for job in jobs:
            image_sources.stop(app, job)
        return control['worker']


def _stop_auto_continuation(app, _user_id):
    runner = app.extensions.get('video_auto_continue')
    if runner is None:
        return None
    with runner.lock:
        state = (runner.record or {}).get('state', {})
        if state.get('enabled'):
            runner.stop(state['id'])
        return runner.thread


def _stop_other_generations(app, user_id):
    # The shared stop owns jobs linked to unfinished Dataset images.
    dataset_jobs = select(FaceDatasetImage.job_id).where(
        FaceDatasetImage.job_id.is_not(None), FaceDatasetImage.status == 'pending',
        FaceDatasetImage.filename.is_(None),
    )
    rows = ImageGenerationQueue.query.filter_by(user_id=user_id).filter(
        ImageGenerationQueue.status.in_(queue_view.LIVE_STATUSES),
        ImageGenerationQueue.job_id.not_in(dataset_jobs),
    ).all()
    jobs = [row.job_id for row in sorted(rows, key=lambda row: row.status != 'pending')
            if queue_view.describe(row)['cancellable']]
    for job_id in jobs:
        try:
            if queue_manager.cancel_job_outcome(job_id, user_id) != 'cancelled':
                continue
            row = ImageGenerationQueue.query.filter_by(job_id=job_id).one()
            row.error_message = 'Cancelled during a profile switch.'
            db.session.commit()
            _dispatch_auto_resolved_cancellation(job_id)
        except Exception:
            db.session.rollback()
            app.logger.warning('A generation could not be stopped before the profile switch')


def _clear_cluster_jobs():
    ClusterJob.query.filter(ClusterJob.status.in_(('pending', 'claimed', 'running'))).update(
        {'status': 'cancelled', 'completed_at': datetime.utcnow()})


def finish_queue_clear(user_id):
    """Before workers start, retire only queue entries left by an interrupted switch."""
    from instance_profiles import ProfileStore, public_profile
    from ..models import BankQueueEntry
    from . import lora_training
    marker = ProfileStore().home / f"switched-{public_profile()['id']}.json"
    if not marker.is_file():
        return
    _clear_cluster_jobs()
    BankQueueEntry.query.filter_by(user_id=user_id).delete()
    ImageSourceJob.query.filter_by(user_id=user_id, state='queued').update({'state': 'cancelled'})
    pending = ImageGenerationQueue.query.filter_by(user_id=user_id, status='pending').all()
    for job in pending:
        job.update_status('cancelled')
    lora_training._save_queue([])
    for job in pending:
        _dispatch_auto_resolved_cancellation(job.job_id)
    marker.unlink()


def _stop_peers(app, user_id):
    from . import peer_training
    from .peer_worker import peer_worker
    peer_worker.stop(timeout=0)
    # Persist every stop before the first remote call can stall.
    _clear_cluster_jobs()
    runs = peer_training.active_runs()
    for run in runs:
        run.stop_requested_at = datetime.utcnow()
    db.session.commit()
    for run in runs:
        peer_training.request_stop(run.id)


def _stop_training(app, user_id):
    from . import lora_training
    if lora_training.get_train_queue():
        lora_training._save_queue([])
    lora_training.stop_training()


def stop_for_switch(app, user_id, deadline=None):
    # Reserve the tail of the same budget for the supervisor's process sweep.
    until = (deadline if deadline is not None else time.monotonic() + SWITCH_SECONDS) - 0.5

    def cancel(stop):
        try:
            with app.app_context():
                worker = stop(app, user_id)
            if isinstance(worker, Thread) and worker.is_alive():
                worker.join(timeout=max(0, until - time.monotonic()))
        except Exception:
            app.logger.warning('A stop operation failed before the profile switch')

    queue_manager.stop(timeout=0)
    threads = [Thread(target=cancel, args=(stop,), daemon=True) for stop in (
        _stop_auto_continuation, _stop_image_sources, _stop_other_generations,
        _stop_training, _stop_peers, global_stop.stop_everything)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=max(0, until - time.monotonic()))
