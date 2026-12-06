"""Relocate a dataset's complete storage tree without changing its identity."""
import hashlib
import json
import os
import shutil
import stat
import sys
import tempfile
from pathlib import Path

from sqlalchemy.orm import load_only

from .. import creation_destinations as destinations, models
from ..extensions import db
from . import dataset_activity, face_dataset_service as datasets, face_mask_preview, path_guard, trash
from .dataset_storage import dataset_path


class MoveFailed(RuntimeError):
    pass


# File ownership is usually relative to dataset_path(). These columns can carry
# absolute overrides, provenance, or escaped paths inside persisted JSON.
_PATH_COLUMNS = (
    (models.FaceDataset, 'train_base_model train_vae_path train_te_path',
     'best_settings train_family_bases train_family_settings train_settings train_slider'),
    (models.FaceDatasetImage, 'klein_model', 'source_metadata generation_meta transfer_metadata'),
    (models.LoraTestImage, 'checkpoint z_model init_image', 'extra_loras improve_profile'),
    (models.TrainingRunRecord, 'base_model', 'settings snapshot'),
    (models.PeerTrainingRun, 'log_path', 'train_params'),
    (models.CloudTrainingRun, 'staging_dir checkpoint_local_path', 'train_params'),
    (models.TrainingPreset, '', 'settings'),
    (models.ImageGenerationQueue, 'result_filename', 'job_metadata workflow_data'),
    (models.ClusterJob, '', 'payload result progress'),
    (models.ImageSourceJob, '', 'options_json'),
    (models.ImageSourceAsset, '', 'metadata_json'),
)


def _replace_path(value, source, target):
    if not isinstance(value, str) or not os.path.isabs(value) or '\x00' in value:
        return value
    path = Path(os.path.normpath(value))
    if path.is_relative_to(source):
        return str(target / path.relative_to(source))
    return value


def _replace_json(value, source, target):
    if isinstance(value, list):
        return [_replace_json(item, source, target) for item in value]
    if isinstance(value, dict):
        result = {_replace_path(key, source, target): _replace_json(item, source, target)
                  for key, item in value.items()}
        if len(result) != len(value):
            raise ValueError('Stored paths conflict at the destination.')
        return result
    return _replace_path(value, source, target)


def _path_updates(source, target):
    changes = []
    for model, text_fields, json_fields in _PATH_COLUMNS:
        scalar, encoded = text_fields.split(), json_fields.split()
        columns = [getattr(model, field) for field in (*scalar, *encoded)]
        # The name is numeric or an ASCII LDS basename on Windows. Use it only
        # to narrow the query. The exact, separator-aware check is in Python.
        candidates = db.or_(*(db.func.instr(db.func.lower(col), source.name.lower()) > 0
                              for col in columns))
        query = model.query.options(load_only(*columns)).filter(candidates)
        if model is models.ImageSourceAsset:
            query = query.join(models.ImageSourceJob)
        if model in (models.ImageSourceJob, models.ImageSourceAsset):
            query = query.filter(models.ImageSourceJob.destination == 'dataset')
        for row in query.yield_per(256):
            patch = {}
            for field in scalar:
                old = getattr(row, field)
                new = _replace_path(old, source, target)
                if new != old:
                    patch[field] = new
            for field in encoded:
                try:
                    old = json.loads(getattr(row, field) or 'null')
                except ValueError:
                    continue
                new = _replace_json(old, source, target)
                if new != old:
                    patch[field] = json.dumps(new, ensure_ascii=False)
            if patch:
                changes.append((row, patch))
    return changes


def _same_drive(source, existing_parent):
    return source.stat().st_dev == existing_parent.stat().st_dev


def _check_entry(path):
    info = path.lstat()
    if (stat.S_ISLNK(info.st_mode)
            or getattr(info, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
            or not (stat.S_ISDIR(info.st_mode) or stat.S_ISREG(info.st_mode))):
        raise ValueError('The dataset folder contains a link or special file.')
    return info


def _tree(root, *, hash_files=False):
    def fail(exc):
        raise exc

    device = _check_entry(root).st_dev
    dirs, files = set(), {}
    for folder, subdirs, names in os.walk(root, onerror=fail):
        for name in (*subdirs, *names):
            path = Path(folder) / name
            info = _check_entry(path)
            if info.st_dev != device:
                raise ValueError('The dataset folder contains a mounted volume.')
            relative = path.relative_to(root)
            if stat.S_ISDIR(info.st_mode):
                dirs.add(relative)
            else:
                digest = None
                if hash_files:
                    with path.open('rb') as handle:
                        digest = hashlib.file_digest(handle, 'sha256').digest()
                files[relative] = (info.st_size, digest)
    return dirs, files


def _destination(source, dataset, parent_value, rename_folder):
    if not isinstance(parent_value, str) or '\x00' in parent_value:
        raise ValueError('Enter an absolute parent folder.')
    parent = Path(parent_value.strip())
    if not parent.is_absolute():
        raise ValueError('Enter an absolute parent folder.')
    if os.path.lexists(parent) and not parent.is_dir():
        raise ValueError('Choose a writable folder or an existing parent.')
    parent = parent.resolve()
    existing_parent = parent if parent.is_dir() else parent.parent
    if (not existing_parent.is_dir() or not os.access(existing_parent, os.W_OK)
            or (os.path.lexists(parent) and not parent.is_dir())):
        raise ValueError('Choose a writable folder or an existing parent.')
    basename = dataset.storage_basename or f'LDS{dataset.id:04d}'
    if rename_folder:
        basename = destinations.folder_name(dataset.name, dataset.folder_category, 'LDS', dataset.id)
    if destinations.folder_number(basename, 'LDS') != dataset.id:
        raise ValueError('The dataset folder identity is invalid.')
    target = parent / basename
    if path_guard.relation(target, source) == 'inside':
        raise ValueError('Choose a folder outside the current dataset folder.')
    if os.path.lexists(target):
        raise ValueError('The destination already exists.')
    return target, existing_parent


def _check_ownership(dataset_id, source, target):
    other_paths = [dataset_path(row.id) for row in models.FaceDataset.query.filter(
        models.FaceDataset.id != dataset_id).all()]
    for model, attr in ((models.ImageBank, 'source_path'), (models.VideoBank, 'source_path'),
                        (models.VideoDataset, 'output_dir')):
        other_paths.extend(path for (path,) in db.session.query(getattr(model, attr)))
    if any(path_guard.relation(path, source) or path_guard.relation(path, target)
           for path in other_paths if path):
        raise ValueError('The move overlaps another managed folder.')


def _check_jobs(dataset_id, source):
    try:
        datasets._guard_no_active_training(dataset_id, action='moving the folder')
    except RuntimeError as exc:
        raise dataset_activity.DatasetActivityBusy(str(exc)) from exc
    images = models.FaceDatasetImage.query.filter_by(dataset_id=dataset_id, status='pending', filename=None)
    tests = models.LoraTestImage.query.filter_by(status='pending', filename=None)
    imports = models.ImageSourceJob.query.filter_by(destination='dataset', target_id=dataset_id, phase='import')
    if (images.filter(models.FaceDatasetImage.job_id.isnot(None)).first() is not None
            or tests.filter_by(dataset_id=dataset_id).first() is not None
            or imports.filter(models.ImageSourceJob.state.in_(('queued', 'running'))).first() is not None
            or face_mask_preview.get(dataset_id)):
        raise dataset_activity.DatasetActivityBusy('This dataset has work in progress.')
    for (extra,) in tests.with_entities(models.LoraTestImage.extra_loras).filter(
            models.LoraTestImage.extra_loras.isnot(None)):
        if any(str(item.get('dataset_id')) == str(dataset_id)
               for item in _json_list(extra) if isinstance(item, dict)):
            raise dataset_activity.DatasetActivityBusy('Test Studio is using this dataset.')
    for (raw,) in db.session.query(models.ImageGenerationQueue.job_metadata).filter(
            models.ImageGenerationQueue.status.in_((
                'pending', 'processing', 'sent_to_comfy', 'stalled', 'cancel_requested'))):
        try:
            metadata = json.loads(raw or '{}')
        except ValueError:
            continue
        if isinstance(metadata, dict) and (str(metadata.get('dataset_id')) == str(dataset_id)
                or _replace_json(metadata, source, source.parent) != metadata):
            raise dataset_activity.DatasetActivityBusy('Generation is using this dataset.')


def _json_list(raw):
    try:
        value = json.loads(raw)
    except ValueError:
        return []
    return value if isinstance(value, list) else []


def _rename(source, target):
    if os.path.lexists(target):
        raise ValueError('The destination already exists.')
    try:
        if os.name == 'nt':
            os.rename(source, target)
        else:
            # POSIX rename can replace an empty destination directory.
            import ctypes
            libc = ctypes.CDLL(None, use_errno=True)
            src, dst = os.fsencode(source), os.fsencode(target)
            if sys.platform == 'darwin':
                result = libc.renamex_np(src, dst, 4)  # RENAME_EXCL
            else:
                result = libc.renameat2(-100, src, -100, dst, 1)  # AT_FDCWD, RENAME_NOREPLACE
            if result != 0:
                errno = ctypes.get_errno()
                raise OSError(errno, os.strerror(errno))
    except FileExistsError as exc:
        raise ValueError('The destination already exists.') from exc


def _remove_copy(path):
    def retry(remove, entry, error):
        exc = error[1]
        if (os.name != 'nt' or not isinstance(exc, PermissionError)
                or remove not in (os.unlink, os.rmdir) or os.path.islink(entry)):
            raise exc
        # copy2 can preserve the Windows read-only bit on our staged copy.
        os.chmod(entry, stat.S_IWRITE)
        remove(entry)

    shutil.rmtree(path, onerror=retry)


def _execute(dataset, source, target, same_drive, changes):
    created_parent = False
    temporary = None
    placed_identity = None
    try:
        if not target.parent.is_dir():
            try:
                target.parent.mkdir()
            except OSError as exc:
                raise ValueError('Could not create the parent folder.') from exc
            created_parent = True
        if same_drive:
            identity = source.stat()
            _rename(source, target)
        else:
            expected = _tree(source, hash_files=True)
            temporary = Path(tempfile.mkdtemp(prefix='.lds-move-', dir=target.parent))
            shutil.copytree(source, temporary, dirs_exist_ok=True, symlinks=True)
            if _tree(temporary, hash_files=True) != expected or _tree(source, hash_files=True) != expected:
                raise MoveFailed('The copy failed verification. The source folder is unchanged.')
            identity = temporary.stat()
            _rename(temporary, target)
            temporary = None
        placed_identity = identity
        for row, patch in changes:
            for field, value in patch.items():
                setattr(row, field, value)
        dataset.storage_root = str(target.parent)
        dataset.storage_basename = target.name
        db.session.commit()
    except Exception as exc:
        try:
            db.session.rollback()
        finally:
            try:
                if placed_identity is not None:
                    if not os.path.samestat(placed_identity, target.lstat()):
                        raise OSError('The destination was replaced during the move.')
                    if same_drive:
                        _rename(target, source)
                    else:
                        _remove_copy(target)
                elif temporary is not None:
                    _remove_copy(temporary)
                if created_parent:
                    target.parent.rmdir()
            except (OSError, ValueError) as cleanup_error:
                raise MoveFailed('Rollback could not restore the folder layout. Check both locations.') from cleanup_error
        if isinstance(exc, (MoveFailed, ValueError)):
            raise
        raise MoveFailed('The folder move failed. The original folder is unchanged.') from exc


def move(user_id, dataset_id, data):
    rename_folder = data.get('rename_folder', False)
    confirm = data.get('confirm', False)
    if type(rename_folder) is not bool or type(confirm) is not bool:
        raise ValueError('Send true or false for the move options.')
    dataset = datasets.get_dataset(user_id, dataset_id)
    if dataset is None:
        return None
    lock = datasets._dataset_ingest_lock(user_id, dataset_id)
    if not lock.acquire(blocking=False):
        raise dataset_activity.DatasetActivityBusy('This dataset has work in progress.')
    lease = None
    try:
        if confirm:
            lease = dataset_activity.begin_exclusive(dataset_id, 'folder_move')
        if (confirm and lease is None) or (not confirm and dataset_activity.busy_for_move(dataset_id)):
            raise dataset_activity.DatasetActivityBusy('This dataset has work in progress.')
        db.session.refresh(dataset)
        source = Path(dataset_path(dataset_id)).absolute()
        if not source.is_dir():
            raise ValueError('The current dataset folder is missing.')
        source_identity = _check_entry(source)
        source = source.resolve()
        target, existing_parent = _destination(source, dataset, data.get('parent'), rename_folder)
        _check_jobs(dataset_id, source)
        _check_ownership(dataset_id, source, target)
        _, files = _tree(source)
        changes = _path_updates(source, target)
        same_drive = _same_drive(source, existing_parent)
        result = {'from': str(source), 'to': str(target), 'same_drive': same_drive,
                  'files': len(files), 'bytes': sum(size for size, _ in files.values()),
                  'rows': 1 + sum(row is not dataset for row, _ in changes)}
        if not confirm:
            return result
        if any(key in data and data[key] != result[key] for key in ('from', 'to')):
            raise dataset_activity.DatasetActivityBusy('The folder changed. Preview the move again.')
        _execute(dataset, source, target, same_drive, changes)
        source_retained = False
        if not same_drive:
            try:
                if not os.path.samestat(source_identity, source.lstat()):
                    raise OSError('The source was replaced during the move.')
                trash.send_to_recycle_bin(source)
            except Exception:
                source_retained = True
        return {**result, 'ok': True, 'source_retained': source_retained}
    except (OSError, RuntimeError) as exc:
        if isinstance(exc, (dataset_activity.DatasetActivityBusy, MoveFailed)):
            raise
        raise ValueError('Could not access the dataset or destination folder.') from exc
    finally:
        lock.release()
        if lease is not None:
            dataset_activity.end(lease)
