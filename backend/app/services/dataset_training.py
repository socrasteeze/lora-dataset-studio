"""Trained status and checkpoint keepers for one face dataset."""
from contextlib import ExitStack
from dataclasses import dataclass
from datetime import datetime, timezone
import os
import shutil
import stat
import tempfile
from pathlib import Path

from .. import config as cfg, models
from ..extensions import db
from ..utils.timestamps import naive_utcnow
from . import checkpoint_registry, cloud_run_dataset, cloud_training as ct
from . import aitoolkit_discovery as external_runs
from . import dataset_move, face_dataset_service as datasets, lora_training as lt, path_guard, trash
from .checkpoint_names import split_checkpoint_name


def trained_fields(dataset):
    override = dataset.lora_family_override
    return {
        'trained': dataset.trained,
        'trained_at': dataset.trained_at.isoformat() if dataset.trained_at else None,
        'trained_output_dir': dataset.trained_output_dir,
        'lora_family_override': override,
        'lora_family': lt._train_type(dataset, override),
        'lora_family_source': 'override' if override else 'auto',
        'finalized_at': dataset.finalized_at.isoformat() if dataset.finalized_at else None,
    }


def set_trained(dataset, data):
    if 'trained' in data and type(data['trained']) is not bool:
        raise ValueError('Send true or false for trained.')
    if 'trained' not in data and 'lora_family_override' not in data:
        raise ValueError('Send trained or lora_family_override.')
    output = dataset.trained_output_dir
    if 'output_dir' in data:
        value = data['output_dir']
        if value is None:
            output = None
        else:
            path = absolute_folder(value, 'Choose an existing output folder.')
            if path == path.parent or not path.is_dir():
                raise ValueError('Choose an existing output folder.')
            output = str(path)
    family = dataset.lora_family_override
    if 'lora_family_override' in data:
        family = data['lora_family_override']
        if family is not None:
            if isinstance(family, str):
                family = family.strip().lower()
                family = 'qwenimage21' if family == 'qwen' else family
            if family not in (*datasets.TRAIN_TYPES, 'illustrious', 'minimax'):
                raise ValueError('Choose a supported LoRA family or null.')
    trained = data.get('trained', dataset.trained)
    dataset.trained_at = (dataset.trained_at or naive_utcnow()) if trained else None
    dataset.trained = trained
    dataset.trained_output_dir = output
    dataset.lora_family_override = family
    db.session.commit()
    return trained_fields(dataset)


def absolute_folder(value, error):
    if not isinstance(value, str) or '\x00' in value or not Path(value.strip()).is_absolute():
        raise ValueError(error)
    try:
        return Path(value.strip()).resolve()
    except (OSError, RuntimeError) as exc:
        raise ValueError(error) from exc


def _not_link(path):
    info = path.lstat()
    if stat.S_ISLNK(info.st_mode) or getattr(
            info, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
        raise ValueError('Checkpoint paths cannot contain links.')
    return info


def _external_files(root):
    if not root.is_dir() or root != root.resolve():
        return
    _not_link(root)

    def allowed(path):
        try:
            return path.resolve() == path and stat.S_ISDIR(_not_link(path).st_mode)
        except (FileNotFoundError, ValueError):
            return False

    for directory, subdirs, files in os.walk(root):
        parent = Path(directory)
        subdirs[:] = [name for name in subdirs
                      if len(parent.relative_to(root).parts) < 4
                      and allowed(parent / name)]
        yield from (parent / name for name in files if name.lower().endswith('.safetensors'))


@dataclass
class Checkpoint:
    path: Path
    root: Path
    info: os.stat_result
    step: int | None
    source: str
    run_id: int | None
    run_name: str | None
    sample_urls: list
    starred: bool

    @property
    def key(self):
        return os.path.normcase(str(self.path))

    def payload(self):
        return {'id': self.key, 'filename': self.path.name, 'path': str(self.path),
                'step': self.step, 'size_bytes': self.info.st_size,
                'mtime': datetime.fromtimestamp(self.info.st_mtime, timezone.utc).isoformat(),
                'source': self.source, 'run_id': self.run_id, 'run_name': self.run_name,
                'sample_urls': self.sample_urls, 'starred': self.starred}


def _preview_urls(run_key):
    return ([f'/api/dataset/train/runs/{run_key}/preview']
            if ct.run_preview_path(run_key) else [])


def _local_lanes(dataset, output_root):
    from . import peer_training

    records = (models.TrainingRunRecord.query.filter_by(dataset_id=dataset.id)
               .filter(models.TrainingRunRecord.source.in_(('local', 'legacy', 'peer')))
               .order_by(models.TrainingRunRecord.created_at.desc(),
                         models.TrainingRunRecord.id.desc()).all())
    peers = {run.record_id: run for run in models.PeerTrainingRun.query.filter_by(
        dataset_id=dataset.id) if run.record_id}
    lanes = {}
    for record in records:
        if external_runs.imported(record):
            continue
        peer = peers.get(record.id)
        if not record.archived_output_dir and peer and peer_training._weights_dir(peer):
            folder = Path(peer_training._weights_dir(peer))
            if not output_root or not folder.absolute().is_relative_to(output_root):
                continue
        elif record.archived_output_dir or output_root:
            folder = lt.record_save_dir(dataset, record)
        else:
            continue
        lanes.setdefault(folder.absolute(), []).append(record)
    if output_root:
        active_lane = Path(lt._run_dir(dataset.user_id, dataset.id)).absolute()
        lanes.setdefault(active_lane, [])
    return lanes


def inventory(dataset):
    """Return physical checkpoints and their archiveable folder bindings."""
    stars = {star.path for star in models.DatasetCheckpointStar.query.filter_by(dataset_id=dataset.id)}
    checkpoints = {}
    folders = {}

    def add(path, root, step, source, run_id=None, run_name=None, samples=None):
        path, root = Path(path).absolute(), Path(root).absolute()
        if (path.suffix.lower() != '.safetensors' or root != root.resolve()
                or path != path.resolve() or path_guard.relation(path, root) != 'inside'):
            return False
        try:
            info = _not_link(path)
        except (FileNotFoundError, ValueError):
            return False
        if not stat.S_ISREG(info.st_mode):
            return False
        key = os.path.normcase(str(path))
        checkpoints.setdefault(key, Checkpoint(
            path, root, info, step, source, run_id, run_name, samples or [], key in stars))
        return True

    output = cfg.aitoolkit_path('output')
    output_root = output.absolute() if output is not None else None
    previews = {}
    for save_dir, records in _local_lanes(dataset, output_root).items():
        if save_dir != save_dir.resolve():
            continue
        kept = False
        for row in lt.saved_checkpoint_rows(save_dir):
            path = save_dir / row['filename']
            try:
                record = checkpoint_registry.record_at_time(records, path.stat().st_mtime)
            except FileNotFoundError:
                continue
            run_id = record.id if record else None
            if run_id and run_id not in previews:
                previews[run_id] = _preview_urls(f'rec-{run_id}')
            step = record.steps if row.get('final') and record and record.steps else row['step']
            kept |= add(path, save_dir, step, record.source if record else 'local',
                        run_id, save_dir.parent.name, previews.get(run_id))
        if kept:
            root = output_root if output_root and save_dir.is_relative_to(output_root) else save_dir.parent.parent
            if not records:
                records = [models.TrainingRunRecord(
                    dataset_id=dataset.id, family=lt._train_type(dataset), source='legacy',
                    local_run_name=save_dir.parent.name, fingerprint='', version=1,
                    base_model=dataset.train_base_model or '', variant=dataset.train_variant)]
            folders[save_dir.parent] = (root, [
                (record, 'archived_output_dir', save_dir) for record in records])

    for run in models.CloudTrainingRun.query.filter_by(dataset_id=dataset.id):
        if not cloud_run_dataset.owns(run, dataset.id) or ct._is_full_transformer_run(run):
            continue
        store = Path(ct.checkpoint_store_dir(run)).absolute()
        staging = Path(run.staging_dir).absolute() if run.staging_dir else None
        samples = None
        kept_roots = set()
        files = list(ct.iter_run_checkpoint_files(run))
        if run.checkpoint_local_path:
            files.append((Path(run.checkpoint_local_path).name, run.checkpoint_local_path))
        for name, path in files:
            root = next((folder for folder in (store, staging)
                         if folder and Path(path).absolute().is_relative_to(folder)), None)
            if root is None:
                continue
            if samples is None:
                samples = _preview_urls(f'cloud-{run.id}')
            step, _ = split_checkpoint_name(name)
            if add(path, root, step if step is not None else ct._run_param(run, 'steps'),
                   'cloud', run.id, run.run_name or root.name, samples):
                kept_roots.add(root)
        if kept_roots:
            if store in kept_roots:
                # The cloud working folder and checkpoint store both use run_<id>.
                folders[store] = (store.parent.parent, [(run, 'checkpoint_storage_dir', store)])
            if staging and staging.is_dir():
                folders[staging] = (cfg.cloud_runs_root(create=False).absolute(), [])

    if dataset.trained_output_dir:
        external = Path(dataset.trained_output_dir)
        for path in _external_files(external):
            step, _ = split_checkpoint_name(path.name)
            add(path, external, step, 'external')
    protected = external_runs.protection()
    for checkpoint in checkpoints.values():
        if protected(checkpoint.path):
            checkpoint.source = 'external'
    folders = {path: rows for path, rows in folders.items() if not protected(path)}
    return checkpoints, folders


def set_star(dataset, data):
    value, starred = data.get('path'), data.get('starred')
    if not isinstance(value, str) or not Path(value).is_absolute() or type(starred) is not bool:
        raise ValueError('Send an absolute checkpoint path and true or false for starred.')
    key = path_guard.norm(value)
    checkpoint = inventory(dataset)[0].get(key)
    if checkpoint is None:
        raise ValueError('That checkpoint does not belong to this dataset.')
    star = db.session.get(models.DatasetCheckpointStar, (dataset.id, key))
    if starred and star is None:
        db.session.add(models.DatasetCheckpointStar(dataset_id=dataset.id, path=key))
    elif not starred and star is not None:
        db.session.delete(star)
    db.session.commit()
    checkpoint.starred = starred
    return checkpoint.payload()


def lora_destination(dataset, family=None):
    family = family or trained_fields(dataset)['lora_family']
    value = cfg.get(f'paths.lora_destinations.{family}')
    if value in ('', None):
        if family == 'anima':
            value = cfg.aitoolkit_path('output')
        else:
            try:
                value = lt._lora_dest_dir(dataset, family)
            except RuntimeError as exc:
                raise ValueError('Set a LoRA destination for this family.') from exc
    if isinstance(value, Path):
        value = str(value)
    return absolute_folder(value, 'Set an absolute LoRA destination for this family.')


def _copy_target(destination, checkpoint, policy, reserved):
    target = destination / checkpoint.path.name
    collision = os.path.lexists(target) or target in reserved
    if collision and policy == 'skip':
        return target, True
    index = 2
    while os.path.lexists(target) or target in reserved:
        target = destination / f'{checkpoint.path.stem}_{index}{checkpoint.path.suffix}'
        index += 1
    reserved.add(target)
    return target, collision


def _check_checkpoint(checkpoint):
    path = checkpoint.path
    current = _not_link(path)
    previous = checkpoint.info
    if (path != path.resolve() or path_guard.relation(path, checkpoint.root) != 'inside'
            or not os.path.samestat(current, previous)
            or (current.st_size, current.st_mtime_ns) != (previous.st_size, previous.st_mtime_ns)):
        raise ValueError('A checkpoint changed. Preview finalization again.')


def _copy_keeper(checkpoint, target):
    _check_checkpoint(checkpoint)
    with ExitStack() as cleanup:
        with tempfile.NamedTemporaryFile(dir=target.parent, prefix='.lds-copy-', delete=False) as output:
            staged = Path(output.name)
            cleanup.callback(staged.unlink, missing_ok=True)
            with checkpoint.path.open('rb') as source:
                shutil.copyfileobj(source, output)
        if staged.stat().st_size != checkpoint.info.st_size:
            raise OSError('Checkpoint copy failed size verification.')
        _check_checkpoint(checkpoint)
        dataset_move._rename(staged, target)


def finalize(dataset, policy, confirm):
    if policy not in ('skip', 'rename'):
        raise ValueError('Choose skip or rename for on_collision.')
    checkpoints, folders = inventory(dataset)
    checkpoints = {key: c for key, c in checkpoints.items() if c.source != 'external'}
    if confirm and not any(checkpoint.starred for checkpoint in checkpoints.values()):
        raise ValueError('Star at least one checkpoint before finalizing.')
    destination = lora_destination(dataset)
    if external_runs.protection()(destination, include_children=False):
        raise ValueError('Choose a destination outside external training folders.')
    if destination.exists() and not destination.is_dir():
        raise ValueError('The LoRA destination must be a folder.')
    if any(path_guard.relation(destination, source) in ('inside', 'same') for source in folders):
        raise ValueError('Choose a LoRA destination outside the checkpoint folders.')
    keepers, recycle, reserved = [], [], set()
    for checkpoint in sorted(checkpoints.values(), key=lambda item: item.key):
        if checkpoint.starred:
            target, collision = _copy_target(destination, checkpoint, policy, reserved)
            keepers.append((checkpoint, target, collision))
        else:
            recycle.append(checkpoint)
    result = {'destination': str(destination),
              'copies': [{**checkpoint.payload(), 'target': str(target), 'collision': collision,
                          'action': 'skip' if collision and policy == 'skip' else 'copy'}
                         for checkpoint, target, collision in keepers],
              'recycle': [checkpoint.payload() for checkpoint in recycle],
              'bytes_freed': sum(checkpoint.info.st_size for checkpoint in recycle)}
    if not confirm:
        return result
    datasets._guard_no_active_training(dataset.id, action='finalizing checkpoints')
    for folder in folders:
        dataset_move._check_ownership(dataset.id, folder, folder, include_runs=True)
    for checkpoint in checkpoints.values():
        _check_checkpoint(checkpoint)
    destination.mkdir(parents=True, exist_ok=True)
    for checkpoint, target, collision in keepers:
        if collision and policy == 'skip':
            continue
        _copy_keeper(checkpoint, target)
    recycled = []
    cloud_rows = models.CloudTrainingRun.query.filter(
        models.CloudTrainingRun.checkpoint_local_path.isnot(None)).all()
    try:
        for checkpoint in recycle:
            _check_checkpoint(checkpoint)
            trash.send_to_recycle_bin(checkpoint.path)
            recycled.append(checkpoint.key)
            for run in cloud_rows:
                if path_guard.norm(run.checkpoint_local_path) == checkpoint.key:
                    run.checkpoint_local_path = None
    except Exception:
        db.session.commit()
        return {**result, 'ok': False, 'recycled': recycled,
                'error': 'A checkpoint could not be recycled. Review the remaining checkpoints.'}
    dataset.finalized_at = naive_utcnow()
    db.session.commit()
    return {**result, 'ok': True, 'recycled': recycled, 'finalized_at': dataset.finalized_at.isoformat()}
