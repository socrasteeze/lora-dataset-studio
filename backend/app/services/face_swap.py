"""Klein swaps. Only the masked pixels are taken from the render."""
import hashlib
import io
from pathlib import Path
import tempfile
import uuid

from PIL import Image, ImageOps

from .. import config
from ..extensions import db
from ..generation_limits import improve_timeout_seconds
from ..models import BankImage, LoraTestImage
from . import face_dataset_service as datasets, face_mask, image_bank_service as banks
from . import klein_edit_helper as klein, trash


def _load(source):
    try:
        with Image.open(source) as image:
            if image.width * image.height > 40_000_000 or getattr(image, 'is_animated', False):
                raise ValueError('Choose a still image up to 40 MP.')
            return ImageOps.exif_transpose(image).convert('RGB')
    except (OSError, Image.DecompressionBombError) as exc:
        raise ValueError('Cannot read the selected picture.') from exc


def _render(user, target, donor):
    models = klein.klein_unet_choices()
    model = next((name for name in models if '9b' in Path(name).name.lower()), None)
    if not model:
        raise ValueError('Install Klein 9B in Setup.')
    with tempfile.TemporaryDirectory(dir=config.data_dir()) as folder:
        paths = [str(Path(folder) / name) for name in ('target.webp', 'reference.webp')]
        for image, path in zip((target, donor), paths):
            image.save(path, lossless=True)
        analysis = face_mask.generate_face_masks(paths, folder)
        if not analysis.get('ok'):
            raise ValueError('Check face scoring in Setup.')
        for path in paths:
            record = analysis['results'].get(path, {})
            if len(record.get('boxes', [])) != 1:
                raise ValueError('Choose pictures with one visible face each.')
        if analysis['results'][paths[0]]['state'] != 'masked':
            raise ValueError('Choose a wider target picture.')
        with Image.open(Path(folder) / 'target.png') as raw:
            mask = ImageOps.invert(raw.convert('L'))
        if mask.size != target.size or not mask.getbbox() or mask.getextrema()[0] != 0:
            raise ValueError('No usable head mask.')
        if klein.klein_missing_nodes():
            raise ValueError('Prepare Klein in Setup.')
        if any(key in klein.KLEIN_REQUIRED for key in klein.klein_missing_assets()):
            raise ValueError('Prepare Klein in Setup.')
        job = klein.enqueue_klein_edit(
            user_id=str(user), source_filename='target.webp', source_path=paths[0],
            extra_ref_paths=[paths[1]], klein_model=model, base_lora_strength=0,
            edit_prompt=('Replace the entire head in image 1 with the head from image 2. '
                         'Match face, hair and identity. Preserve head angle, scale, expression, '
                         'lighting, clothing, body and background of image 1.'),
            extra_metadata={'model_name': 'face_swap'})
    status, filename, _ = banks._await_queue_job(job, improve_timeout_seconds())
    if status != 'completed' or not filename:
        raise RuntimeError('Face swap did not finish. Check the queue.')
    data = banks._fetch_comfy_result(filename)
    if not data:
        raise RuntimeError('No render returned.')
    edited = _load(io.BytesIO(data)).resize(target.size, Image.Resampling.LANCZOS)
    output = io.BytesIO()
    Image.composite(edited, target, mask).save(output, 'PNG')
    return output.getvalue()


def _digest(path):
    try:
        with path.open('rb') as stream:
            return hashlib.file_digest(stream, 'sha256').hexdigest()
    except OSError as exc:
        raise ValueError('Picture unavailable.') from exc


def _dataset_row(user, dataset_id, image_id):
    row = datasets._owned_image(user, image_id)
    if (not row or row.dataset_id != dataset_id or not datasets._backup_basename(row.filename)
            or row.derivation_kind in datasets._SMALL_IMAGE_DERIVATIONS):
        raise ValueError('Choose a finished dataset image.')
    return row


@datasets._serialize_dataset_ingest
def swap_dataset(user, dataset_id, image_id, *, undo=False):
    row = _dataset_row(user, dataset_id, image_id)
    path = Path(datasets._img_path(row))
    original = row.face_swap_original
    if undo:
        if (not datasets._backup_basename(original) or not (path.parent / original).is_file()
                or not path.name.startswith('swap-' + _digest(path)[:16] + '-')):
            raise ValueError('No unchanged swap to undo.')
        row.filename, row.face_swap_original = original, None
    else:
        if original:
            raise ValueError('Undo the last swap first.')
        ds = datasets.get_dataset(user, dataset_id)
        if not ds.ref_filename:
            raise ValueError('Set a reference photo first.')
        ref = Path(datasets._ref_path(ds))
        before = (_digest(path), _digest(ref))
        result = _render(user, _load(path), _load(ref))
        db.session.rollback()
        row = _dataset_row(user, dataset_id, image_id)
        ds = datasets.get_dataset(user, dataset_id)
        if (row.filename != path.name or ds.ref_filename != ref.name
                or before != (_digest(path), _digest(ref))):
            raise ValueError('The picture changed. Try again.')
        digest = hashlib.sha256(result).hexdigest()[:16]
        name = f'swap-{digest}-{uuid.uuid4().hex}.png'
        datasets.write_image_atomic(str(path.parent / name), result)
        row.face_swap_original, row.filename = row.filename, name
    datasets._invalidate_image_content_analysis(row)
    datasets._clear_watermark_metadata(row)
    moved = None
    try:
        if undo:
            moved = trash.send_to_trash(str(path), context='face-swap')
        db.session.commit()
    except Exception:
        db.session.rollback()
        if moved:
            datasets._restore_from_trash(moved, str(path))
        elif not undo:
            trash.send_to_trash(str(path.parent / name), context='face-swap')
        raise
    return {'ok': True, 'undone': undo}


def _picture(user, kind, ident, upload):
    if kind == 'file' and upload:
        data = upload.stream.read(48 * 1024 * 1024 + 1)
        if len(data) > 48 * 1024 * 1024:
            raise ValueError('Choose a picture under 48 MB.')
        return _load(io.BytesIO(data)), None
    if not ident or not 0 < ident <= datasets._SQLITE_ID_MAX:
        raise ValueError('Choose a picture.')
    if kind == 'bank':
        row = db.session.get(BankImage, ident)
        bank = banks.get_bank(user, row.bank_id) if row else None
        path = banks.resolved_image_path(bank, row) if bank else None
        if path:
            return _load(path), None
    if kind in ('gallery', 'dataset'):
        row = db.session.get(LoraTestImage, ident) if kind == 'gallery' else datasets._owned_image(user, ident)
        if row and datasets.get_dataset(user, row.dataset_id) and datasets._backup_basename(row.filename):
            return _load(datasets._img_path(row)), row if kind == 'gallery' else None
    raise ValueError('Picture unavailable.')


def swap_pictures(user, form, files):
    import base64
    from .cloud_training import gallery_image

    def picture(key):
        return _picture(user, form.get(key + '_kind'), form.get(key + '_id', type=int), files.get(key))

    target, parent = picture('target')
    donor, _ = picture('face')
    if parent:
        parent_id, dataset_id, filename = parent.id, parent.dataset_id, parent.filename
        revision = _digest(Path(datasets._img_path(parent)))
    result = _render(user, target, donor)
    if not parent:
        return {'ok': True, 'png': base64.b64encode(result).decode('ascii')}
    with datasets._dataset_ingest_lock(user, dataset_id):
        db.session.rollback()
        parent = db.session.get(LoraTestImage, parent_id)
        if (not parent or parent.dataset_id != dataset_id or not datasets.get_dataset(user, dataset_id)
                or parent.filename != filename or _digest(Path(datasets._img_path(parent))) != revision):
            raise ValueError('The render changed. Try again.')
        name = f'swap-{uuid.uuid4().hex}.png'
        row = LoraTestImage(dataset_id=dataset_id, checkpoint=parent.checkpoint, strength=parent.strength,
                            record_id=parent.record_id, step=parent.step, filename=name, status='done',
                            parent_image_id=parent.id, derivation_kind='face_swap', prompt='Face swap')
        datasets.write_image_atomic(datasets._img_path(row), result)
        db.session.add(row)
        db.session.commit()
        return {'ok': True, 'image': gallery_image(row)}
