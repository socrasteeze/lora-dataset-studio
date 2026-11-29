"""Import verified local acquisition bytes through the existing ingest gates."""
import hashlib
import json
import os
from pathlib import Path
import tempfile
from urllib.parse import urlsplit

from .. import config as cfg
from ..extensions import db
from ..models import BankImage, DatasetImportReceipt, FaceDatasetImage
from . import bank_jobs, dataset_activity, face_dataset_service as datasets, image_bank_service as banks
from . import image_source_metadata as metadata
from .dataset_storage import dataset_path
from .image_sources import Asset, IMAGE_BYTES, _checksum, _image_bytes, local_path, require_civitai_drive


def merge_metadata(old, new):
    old, new = metadata.normalize(old), metadata.normalize(new)
    if old is None:
        return new
    if new is None:
        return old
    old['origins'] = list(dict.fromkeys([*old.get('origins', []), *new.get('origins', [])]))[:20]
    if 'civitai' in new and 'civitai' not in old:
        old['civitai'] = new['civitai']
    for key, tags in new.get('tags', {}).items():
        old.setdefault('tags', {})[key] = list(dict.fromkeys([*old['tags'].get(key, []), *tags]))[:300]
    return metadata.normalize(old)


def _read(job, asset):
    path = local_path(job, asset)
    if path is None or not path.is_file():
        raise ValueError('Download the selected originals before import.')
    if path.stat().st_size > IMAGE_BYTES:
        raise ValueError('The cached image exceeds the import limit.')
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != asset.sha256:
        raise ValueError('The cached image changed. Download it again before import.')
    return raw, _image_bytes(raw)


def _known_civitai_ids(row, path):
    value = metadata.normalize(row.source_metadata) or {}
    ids = {metadata.civitai_id(value.get('civitai', {}).get('civitai_image_id'))}
    for origin in value.get('origins', []):
        url = urlsplit(origin)
        if url.hostname in ('civitai.com', 'www.civitai.com', 'civitai.red') and url.path.startswith('/images/'):
            ids.add(metadata.civitai_id(url.path.removeprefix('/images/').rstrip('/')))
    sidecar = path.with_suffix('.json')
    try:
        if not sidecar.is_symlink() and sidecar.is_file():
            with sidecar.open('rb') as handle:
                content = handle.read(131073)
            if len(content) <= 131072:
                value = json.loads(content)
                if isinstance(value, dict):
                    ids.add(metadata.civitai_id(value.get('civitai_image_id')))
    except (OSError, ValueError):
        pass
    return ids - {None}


def _bank_hashes(bank, cancel, civitai_ids=None):
    known = {}
    for row in BankImage.query.filter_by(bank_id=bank.id):
        if cancel.is_set():
            raise InterruptedError()
        source = banks.abs_image_path(bank, row)
        if source:
            path = Path(source)
            try:
                if not path.is_symlink() and path.is_file() and path.stat().st_size <= IMAGE_BYTES:
                    if civitai_ids is not None:
                        civitai_ids.update(_known_civitai_ids(row, path))
                    known.setdefault(_checksum(path), row)
            except OSError:
                continue  # An unavailable existing source cannot prove a duplicate.
    return known


def _write_bank_file(path, raw):
    # Stage in the destination filesystem so the final rename stays atomic.
    with tempfile.NamedTemporaryFile(dir=path.parent, prefix='import-', suffix='.part', delete=False) as handle:
        staging = Path(handle.name)
        try:
            handle.write(raw)
            handle.flush()
            os.fsync(handle.fileno())
        except BaseException:
            staging.unlink(missing_ok=True)
            raise
    try:
        os.replace(staging, path)
    finally:
        staging.unlink(missing_ok=True)


def _write_civitai_sidecar(path, generation):
    path = path.with_suffix('.json')
    if path.is_symlink():
        raise ValueError('The Bank folder contains an unsafe sidecar link.')
    if not path.exists():
        _write_bank_file(path, json.dumps(generation, ensure_ascii=False, indent=2).encode('utf-8') + b'\n')


def _bank_item(job, asset, bank, raw, extension, known, civitai_ids=None):
    generation = (json.loads(asset.metadata_json).get('civitai') if civitai_ids is not None else None)
    image_id = generation['civitai_image_id'] if generation else None
    if image_id is not None and image_id in civitai_ids:
        asset.imported, asset.error = True, 'This Civitai image already exists in the Bank.'
        db.session.commit()
        return
    name = asset.sha256 + extension
    folder = Path(bank.source_path)
    path = folder / name
    if not folder.is_dir() or folder.is_symlink() or path.is_symlink():
        raise ValueError('The Bank folder is unavailable or contains an unsafe link.')
    existing = known.get(asset.sha256)
    if existing is not None:
        if generation:
            _write_civitai_sidecar(Path(banks.abs_image_path(bank, existing)), generation)
            civitai_ids.add(image_id)
        existing.source_metadata = json.dumps(merge_metadata(existing.source_metadata, asset.metadata_json))
        asset.imported, asset.error = True, None
        db.session.commit()
        return
    existing = BankImage.query.filter_by(bank_id=bank.id, relpath=name).first()
    if path.exists():
        if path.stat().st_size > IMAGE_BYTES or hashlib.sha256(path.read_bytes()).hexdigest() != asset.sha256:
            raise ValueError('A destination file conflicts with this import. The existing file remains unchanged.')
    else:
        _write_bank_file(path, raw)
    if generation:
        _write_civitai_sidecar(path, generation)
    if existing:
        existing.source_metadata = json.dumps(merge_metadata(existing.source_metadata, asset.metadata_json))
    else:
        banks._insert_bank_images(bank.id, str(folder), [name],
                                  source_metadata_by_relpath={name: asset.metadata_json})
    known[asset.sha256] = BankImage.query.filter_by(bank_id=bank.id, relpath=name).one()
    asset.imported, asset.error = True, None
    db.session.commit()
    if generation:
        civitai_ids.add(image_id)


def _dataset_hashes(job):
    result = {}
    base = Path(dataset_path(job.target_id)).resolve()
    for row in FaceDatasetImage.query.filter_by(dataset_id=job.target_id):
        value = metadata.normalize(row.source_metadata)
        if value and value.get('sha256'):
            result[value['sha256']] = row
            continue
        path = base / row.filename
        if (path.parent.resolve() == base and not path.is_symlink() and path.is_file()
                and path.stat().st_size <= IMAGE_BYTES):
            result[hashlib.sha256(path.read_bytes()).hexdigest()] = row
    return result


def _dataset_item(job, asset, raw, known, activity_token):
    key = 'source:' + asset.sha256
    receipt = db.session.get(DatasetImportReceipt, (job.target_id, key))
    row = known.get(asset.sha256)
    if row is not None:
        row.source_metadata = json.dumps(merge_metadata(row.source_metadata, asset.metadata_json))
    elif receipt is None:
        receipt = DatasetImportReceipt(dataset_id=job.target_id, key=key,
                                       fingerprint=asset.sha256, result='{}')
        ids, failed = datasets.import_images(
            job.user_id, job.target_id, [raw], crop=False, dedupe=False,
            preserve_exact_bytes=True, source_metadata=[json.loads(asset.metadata_json)],
            statuses=['pending'], import_receipt=receipt,
            _dataset_activity_token=activity_token)
        if failed or not ids:
            raise ValueError('The Dataset refused this image. Retry after you check its state.')
        known[asset.sha256] = db.session.get(FaceDatasetImage, ids[0])
    asset.imported, asset.error = True, None
    db.session.commit()
    dataset_activity.bump(activity_token)


def link_new_bank(job, *, bank_name=None):
    """Commit the job and its newly staged Bank together."""
    if job.provider == 'civitai':
        require_civitai_drive(job.save_folder or cfg._data_dir() / 'bank_sources')
    bank = banks._stage_import_bank(job.user_id, bank_name or job.name, save_folder=job.save_folder)
    folder = Path(bank.source_path)
    try:
        job.target_id, job.target_instance_id = bank.id, bank.instance_id
        db.session.add(job)
        db.session.commit()
    except Exception:
        db.session.rollback()
        if job.save_folder is None:
            try:
                folder.rmdir()
            except OSError:
                pass
        raise


def import_job(job, cancel):
    if cancel.is_set():
        raise InterruptedError()
    assets = Asset.query.filter_by(job_id=job.id, selected=True, kind='image').order_by(Asset.id).all()
    if not assets:
        raise ValueError('Select downloaded images before import. Download ZIPs first to list their images.')
    job.total = len(assets)
    db.session.commit()
    if job.destination == 'bank':
        bank = banks.get_bank(job.user_id, job.target_id) if job.target_id else None
        # A worker already running at deployment can still lazy-load this module
        # with the old model loaded. Its import must keep using the old schema.
        target_instance_id = getattr(job, 'target_instance_id', None)
        if bank and target_instance_id and bank.instance_id != target_instance_id:
            bank = None
        if job.target_id and bank is None:
            raise ValueError('The destination Bank no longer exists. Create a new source job.')
        civitai_ids = set() if job.provider == 'civitai' else None
        if civitai_ids is not None:
            require_civitai_drive(bank.source_path if bank else cfg._data_dir() / 'bank_sources')
        if bank is None:
            bank = banks._stage_import_bank(job.user_id, job.name)
            job.target_id = bank.id
            db.session.commit()
        with bank_jobs.mutation_lease(bank.id, 'source_import', total=len(assets)):
            try:
                banks._require_writable_source(bank)
            except banks.BankSourceReadOnly as exc:
                # The job runner reports ValueError text; keep the refusal visible.
                raise ValueError(str(exc)) from None
            known = _bank_hashes(bank, cancel, civitai_ids)
            _import_items(job, assets, cancel,
                          lambda asset, raw, ext: _bank_item(job, asset, bank, raw, ext, known, civitai_ids),
                          skip_imported=civitai_ids is not None)
    else:
        if not datasets.get_dataset(job.user_id, job.target_id):
            raise ValueError('The destination Dataset no longer exists. Create a new source job.')
        if job.provider == 'civitai':
            require_civitai_drive(dataset_path(job.target_id))
        token = dataset_activity.begin_exclusive(job.target_id, 'source_import', total=len(assets),
                                                 detail='Import source images')
        if token is None:
            raise ValueError('The Dataset has active work. Retry after it finishes.')
        try:
            with datasets._dataset_ingest_lock(job.user_id, job.target_id):
                known = _dataset_hashes(job)
                _import_items(job, assets, cancel,
                              lambda asset, raw, ext: _dataset_item(job, asset, raw, known, token),
                              skip_imported=job.provider == 'civitai')
        finally:
            dataset_activity.end(token)


def _import_items(job, assets, cancel, perform, *, skip_imported=False):
    failures = 0
    for asset in assets:
        if cancel.is_set():
            raise InterruptedError()
        if skip_imported and asset.imported:
            job.done += 1
            continue
        try:
            raw, extension = _read(job, asset)
            perform(asset, raw, extension)
        except (ValueError, OSError) as exc:
            db.session.rollback()
            asset.error = (str(exc)[:240] + '. Save Original remains available.'
                           if isinstance(exc, ValueError) and str(exc).startswith('source image ')
                           else 'The image import failed. Its downloaded original remains available.')
            failures += 1
        job.done += 1
        db.session.commit()
    if failures:
        raise ValueError(f'{failures} image(s) failed to import. Retry to continue.')
