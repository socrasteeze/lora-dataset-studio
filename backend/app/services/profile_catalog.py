"""Read registered libraries without binding Flask or starting another profile."""
from contextlib import contextmanager
from io import BytesIO
import json
from pathlib import Path
import sqlite3

from flask import abort, jsonify, request, send_file
from PIL import ImageOps
from sqlalchemy import create_engine
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from sqlalchemy.pool import NullPool

from instance_profiles import ProfileError, ProfileStore, public_profile
from .. import netguard
from ..config import LOCAL_USER
from ..models import (BankImage, FaceDataset, FaceDatasetImage, ImageBank,
                      TrainingRunRecord, VideoBank, VideoClip, VideoDataset, VideoDatasetClip)

_UNAVAILABLE = (OSError, ValueError, TypeError, AttributeError, SQLAlchemyError, sqlite3.Error)


def _settings(profile):
    return json.loads(Path(profile['paths']['LDS_CONFIG']).read_text(encoding='utf-8'))


def accessible(profile):
    if profile['id'] == public_profile()['id']:
        return True
    try:
        server = _settings(profile).get('server', {})
        # A signed session for this server does not authenticate a different one.
        return not (server.get('require_token') or netguard.local_token_required()
                    or (netguard.public_bind() and not netguard._is_loopback(request.remote_addr)))
    except _UNAVAILABLE:
        return False


@contextmanager
def read_library(profile):
    path = Path(profile['paths']['LDS_DATA_DIR']) / 'studio.db'

    def connect():
        connection = sqlite3.connect(path.resolve().as_uri() + '?mode=ro', uri=True, timeout=0.25)
        connection.execute('PRAGMA query_only=ON')
        return connection

    engine = create_engine('sqlite://', creator=connect, poolclass=NullPool)
    with Session(engine, autoflush=False) as session:
        yield session


def _rows(session, kind, cards, limit, exclude=()):
    if kind == 'bank':
        from . import image_bank_service
        return image_bank_service.list_banks(LOCAL_USER, cards_only=cards, session=session)
    if kind == 'dataset':
        from ..routes.datasets import dataset_cards
        return dataset_cards(session)
    if kind == 'run':
        # History cards never need the manifest or settings snapshots.
        records = (session.query(TrainingRunRecord.id, TrainingRunRecord.cloud_run_id,
                                 TrainingRunRecord.source, TrainingRunRecord.dataset_id,
                                 TrainingRunRecord.family, TrainingRunRecord.version,
                                 TrainingRunRecord.steps, TrainingRunRecord.variant,
                                 TrainingRunRecord.base_model, TrainingRunRecord.created_at,
                                 FaceDataset.name)
                   .join(FaceDataset, FaceDataset.id == TrainingRunRecord.dataset_id)
                   .filter(FaceDataset.user_id == LOCAL_USER)
                   .filter(~TrainingRunRecord.id.in_(exclude))
                   .order_by(TrainingRunRecord.id.desc()).limit(limit))
        return [dict(id=r.id, record_id=r.id, run_id=r.cloud_run_id, source=r.source, dataset_id=r.dataset_id,
                     dataset_name=r.name, train_type=r.family, version=r.version, steps=r.steps,
                     variant=r.variant, base_model=r.base_model, created_at=r.created_at.isoformat()
                     if r.created_at else None) for r in records]
    from . import video_bank_service
    model = VideoBank if kind == 'video-bank' else VideoDataset
    items = session.query(model).filter_by(user_id=LOCAL_USER).order_by(model.id.desc())
    if kind == 'video-dataset':
        return [video_bank_service._dataset_row(item, session) for item in items]
    return [dict(id=item.id, name=item.name, source_path=item.source_path,
                 counts=video_bank_service._counts(item.id, session)) for item in items]


def catalog(kind):
    key = 'recent' if kind == 'run' else 'banks' if kind.endswith('bank') else 'datasets'
    cards = request.args.get('view') == 'cards'
    limit = max(1, min(100, request.args.get('limit', 20, type=int)))
    rows, unavailable = [], []
    external, duplicates = {}, {}
    if kind == 'run':
        from . import aitoolkit_discovery
        external, duplicates = aitoolkit_discovery.history(combined=True)
    try:
        profiles = ProfileStore().profiles()
    except (ProfileError, OSError):
        return jsonify(error='Profiles are unavailable.'), 409
    for profile in profiles:
        if not accessible(profile):
            continue
        ident = profile['id']
        try:
            with read_library(profile) as session:
                items = _rows(session, kind, cards, limit, duplicates.get(ident, ()))
        except _UNAVAILABLE:
            unavailable.append(ident)
            continue
        for item in items:
            url = f"/api/profiles/{ident}/media/{kind}/{item['id']}"
            item.update(profile_id=ident, profile_name=profile['name'], entity_type=kind,
                        media_url=url)
            if kind == 'bank':
                item['preview_urls'] = [f'{url}/{i}' for i in item['preview_ids']]
            elif kind != 'video-dataset':
                item['preview_url'] = url
        rows.extend(items)
    result = {key: rows, 'unavailable_profiles': unavailable}
    if kind == 'bank':
        result.update(cards_only=cards, rescanned=False)
    if kind == 'run':
        rows.sort(key=lambda row: row['created_at'] or '', reverse=True)
        result.update(recent=rows[:limit], actives=[], local_active=None, **external)
        result['unavailable_profiles'] = sorted(set(unavailable + result['unavailable_profiles']))
    return jsonify(result)


def _preview(session, profile, kind, item_id, image_id):
    from . import cloud_training, dataset_storage, image_bank_service, lora_training
    data = Path(profile['paths']['LDS_DATA_DIR'])
    if kind == 'bank':
        bank = session.query(ImageBank).filter_by(id=item_id, user_id=LOCAL_USER).first()
        if not bank:
            abort(404)
        row = session.query(BankImage).filter_by(bank_id=item_id, id=image_id).first()
        if not row:
            abort(404)
        base = data / 'banks' / str(item_id)
        if row.edit_method:
            edited = base / 'edited' / f'{row.id}.e{int(row.edit_generation or 0)}.webp'
            if edited.is_file() and edited.resolve().is_relative_to(data.resolve()):
                return edited, row.rotation or 0
        if row.watermark_clean_method and row.watermark_clean_method not in image_bank_service.IN_PLACE_WATERMARK_CLEANS:
            cleaned = base / 'clean' / f'{row.id}.webp'
            if cleaned.is_file() and cleaned.resolve().is_relative_to(data.resolve()):
                return cleaned, row.rotation or 0
        return image_bank_service.abs_image_path(bank, row), row.rotation or 0
    if kind == 'video-bank':
        clip = (session.query(VideoClip).join(VideoBank, VideoBank.id == VideoClip.bank_id)
                .filter(VideoBank.id == item_id, VideoBank.user_id == LOCAL_USER,
                        VideoClip.thumb_state == 'ok').order_by(VideoClip.id).first())
        if clip:
            path = data / 'video_banks' / str(item_id) / 'thumbs' / f'clip_{clip.id}.jpg'
            if path.resolve().is_relative_to(data.resolve()):
                return path, 0
        abort(404)
    if kind == 'video-dataset':
        from .video_bank_service import _contained_path
        clip = (session.query(VideoDataset.output_dir, VideoDatasetClip.filename)
                .join(VideoDatasetClip, VideoDataset.id == VideoDatasetClip.dataset_id)
                .filter(VideoDataset.id == item_id, VideoDataset.user_id == LOCAL_USER)
                .order_by(VideoDatasetClip.id).first())
        if not clip or not clip.output_dir:
            abort(404)
        return _contained_path(clip.output_dir, clip.filename), 0
    if kind == 'run':
        record = session.get(TrainingRunRecord, item_id)
        if not record:
            abort(404)
        item_id = record.dataset_id
    elif kind != 'dataset':
        abort(404)
    dataset = session.query(FaceDataset).filter_by(id=item_id, user_id=LOCAL_USER).first()
    if not dataset:
        abort(404)
    try:
        settings = _settings(profile)
    except FileNotFoundError:
        settings = {}
    if kind == 'run':
        if record.archived_output_dir:
            folder = Path(record.archived_output_dir)
        else:
            name = record.local_run_name
            if not name or Path(name).name != name or name in ('.', '..'):
                abort(404)
            output = data / 'training' / 'output'
            if profile['id'] == 'default':
                tool = settings.get('aitoolkit', {})
                if not tool.get('dir'):
                    abort(404)
                output = Path(tool.get('output_dir') or Path(tool['dir']) / 'output')
            folder = output / name / f'lora_{lora_training._safe_trigger(dataset)}'
        root = folder / 'samples'
        filename = cloud_training._latest_sample_name(str(root))
    else:
        default = settings.get('paths', {}).get('dataset_images_root') or data / 'datasets'
        root = Path(dataset_storage.stored_path(item_id, dataset, Path(default)))
        filename = dataset.ref_filename or (session.query(FaceDatasetImage.filename)
                    .filter_by(dataset_id=item_id)
                    .order_by((FaceDatasetImage.status == 'keep').desc(), FaceDatasetImage.id)
                    .limit(1).scalar())
    if not filename or not (root / filename).resolve().is_relative_to(root.resolve()):
        abort(404)
    return root / filename, 0


def media(profile_id, kind, item_id, image_id):
    from .image_bank_service import safe_bank_source
    try:
        profile = ProfileStore().get(profile_id)
        if not accessible(profile):
            abort(404)
        with read_library(profile) as session:
            path, rotation = _preview(session, profile, kind, item_id, image_id)
        if not path:
            abort(404)
        if kind == 'video-dataset' and Path(path).suffix.lower() == '.mp4':
            return send_file(path, mimetype='video/mp4', conditional=True, max_age=0)
        # Inactive libraries never write caches. Only return decoded, resized pixels.
        with safe_bank_source(path, label='profile preview') as source:
            source.draft(None, (768, 768))
            image = ImageOps.exif_transpose(source).convert('RGB')
            image.thumbnail((384, 384))
            buffer = BytesIO()
            image.rotate(-rotation, expand=True).save(buffer, 'WEBP', quality=75)
        buffer.seek(0)
        response = send_file(buffer, mimetype='image/webp', max_age=0)
        response.cache_control.private = True
        response.cache_control.public = False
        return response
    except (ProfileError, *_UNAVAILABLE):
        abort(404)
