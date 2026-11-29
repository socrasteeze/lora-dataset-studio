"""Explicit, authenticated image-source actions and local-only status reads."""
import json
import re
from functools import wraps
from http.client import HTTPException
from urllib.parse import parse_qs, parse_qsl, unquote_plus, urlencode, urlsplit

from flask import Blueprint, current_app, jsonify, request, send_file

from .. import config as cfg
from ..extensions import db
from ..models import ImageSourceAsset as Asset, ImageSourceJob as Job
from ..services import image_sources as service, image_source_metadata as metadata

bp = Blueprint('image_sources', __name__, url_prefix='/api/image-sources')


def _locked(fn):
    @wraps(fn)
    def invoke(*args, **kwargs):
        with service.runtime(current_app._get_current_object())['lock']:
            return fn(*args, **kwargs)
    return invoke


def _job(job_id):
    return Job.query.filter_by(id=job_id, user_id=cfg.LOCAL_USER).first_or_404()


def _body():
    value = request.get_json(silent=True)
    if not isinstance(value, dict):
        raise ValueError('Send a JSON object.')
    return value


def _integer(value, minimum, maximum):
    if not isinstance(value, int) or isinstance(value, bool) or not minimum <= value <= maximum:
        raise ValueError(f'Enter a whole number from {minimum} to {maximum}.')
    return value


@bp.errorhandler(ValueError)
def invalid(error):
    return jsonify({'error': str(error)}), 400


@bp.get('')
def sources():
    from ..capabilities import probe_image_source_deps
    saved = service._credentials()
    jobs = Job.query.filter_by(user_id=cfg.LOCAL_USER).order_by(Job.created_at.desc()).limit(30)
    return jsonify({'providers': [{'id': key, 'name': name, 'credentials_saved': bool(saved.get(key))}
                                  for key, (name, _) in metadata.PROVIDERS.items()],
                    'civitai_key': bool(service.civitai_key()),
                    'bank_save_folder': True,
                    'job_delete': True,
                    'max_items': metadata.MAX_ITEMS,
                    'capability': probe_image_source_deps(),
                    'settings': service.settings(),
                    'jobs': [service.payload(job) for job in jobs]})


@bp.post('/settings')
@_locked
def settings():
    if Job.query.filter(Job.state.in_(('queued', 'running'))).first():
        raise ValueError('Stop queued and running source jobs before changing extractors.')
    return jsonify({'ok': True, **service.save_settings(_body())})


@bp.post('/credentials/<provider>')
def credentials(provider):
    service.save_credentials(provider, _body())
    return jsonify({'ok': True})


@bp.post('/jobs')
@_locked
def create():
    from ..capabilities import probe_image_source_deps
    data = _body()
    civitai_search = data.get('provider') == 'civitai' and not data.get('url')
    query = data.get('query') if civitai_search else data.get('tags')
    url = data.get('url') or metadata.search_url(data.get('provider'), query)
    provider, url = metadata.source_url(url)
    parts = urlsplit(url)
    path = parts.path.rstrip('/')
    if provider == 'civitai' and path == '/search/images' and not civitai_search:
        civitai_search = True
        query = parse_qs(parts.query).get('query', [''])[0]
        url = metadata.search_url(provider, query)
    civitai_images = provider == 'civitai' and re.fullmatch(r'/images(?:/\d+)?', path) is not None
    if civitai_images:
        # The stored NSFW setting owns browsingLevel, including for pasted URLs.
        params = [(key, value) for key, value in parse_qsl(parts.query) if key != 'browsingLevel']
        url = parts._replace(netloc=parts.hostname.removeprefix('www.'), path=path, query=urlencode(params)).geturl()
    auto_import = civitai_search or civitai_images
    limit = _integer(data.get('limit', 50 if civitai_search else 200), 1, metadata.MAX_ITEMS)
    destination = data.get('destination', 'bank' if civitai_search else None)
    if destination not in ('bank', 'dataset'):
        raise ValueError('Choose Bank or Dataset as the destination.')
    preset = {}
    if auto_import:
        nsfw = data.get('nsfw') if data.get('nsfw') is not None else 'None'
        sort = data.get('sort', 'Most Reactions')
        period = data.get('period', 'AllTime')
        if (nsfw not in tuple(metadata.CIVITAI_LEVELS) or sort not in metadata.CIVITAI_SORTS
                or period not in tuple(metadata.CIVITAI_PERIOD_DAYS)):
            raise ValueError('Choose a valid NSFW level, sort and period.')
        preset = {'auto_import': True, 'nsfw': nsfw, 'sort': sort, 'period': period}
        service.validate_civitai_access(preset)
        service.require_civitai_drive(service.root_for_sources())
    target_id = data.get('target_id')
    if target_id is not None:
        _integer(target_id, 1, 2 ** 31 - 1)
    save_folder = service.validate_save_folder(data.get('save_folder'), provider=provider,
                                               user_id=cfg.LOCAL_USER)
    if save_folder and (target_id or destination != 'bank'):
        raise ValueError('Choose New Bank to use Save Folder.')
    target_instance_id = None
    if destination == 'dataset':
        from ..services.face_dataset_service import get_dataset
        if not target_id or not get_dataset(cfg.LOCAL_USER, target_id):
            raise ValueError('Choose an existing Dataset.')
        if provider == 'civitai':
            from ..services.dataset_storage import dataset_path
            service.require_civitai_drive(dataset_path(target_id))
    elif target_id:
        from ..services.image_bank_service import get_bank
        bank = get_bank(cfg.LOCAL_USER, target_id)
        if not bank:
            raise ValueError('Choose an existing Bank.')
        target_instance_id = bank.instance_id
        if provider == 'civitai':
            service.require_civitai_drive(bank.source_path)
    name = data.get('name') or (query.strip()[:100] if civitai_search else 'Source Import')
    if not isinstance(name, str) or not 1 <= len(name.strip()) <= 100:
        raise ValueError('Enter a Bank name with at most 100 characters.')
    bank_name = data.get('bank_name') or ''
    if not isinstance(bank_name, str) or len(bank_name.strip()) > 100:
        raise ValueError('Enter a Bank name with at most 100 characters.')
    if provider == 'civitai' and (key := service.civitai_key()):
        if key in unquote_plus(url) or key in name or key in bank_name or key in (save_folder or ''):
            raise ValueError('Keep the Civitai API key in Settings.')
    if not probe_image_source_deps()['ok']:
        return jsonify({'error': 'Install image sources before scanning.', 'action': 'image_source_extras'}), 409
    engine, media, forced = data.get('engine', 'auto'), data.get('media', 'images'), data.get('extractor', '')
    if auto_import:
        engine, media, forced = 'gallery-dl', 'images', ''
    if engine not in ('auto', 'gallery-dl', 'yt-dlp') or media not in ('images', 'videos', 'all'):
        raise ValueError('Choose a valid downloader and media filter.')
    if (not isinstance(forced, str) or len(forced) > 80
            or forced and not re.fullmatch('[a-z0-9][a-z0-9_-]*', forced)
            or forced in ('directlink', 'g', 'generic', 'noop', 'oauth', 'r', 'recursive', 'ytdl')):
        raise ValueError('Enter an extractor name without arguments.')
    if forced and engine == 'yt-dlp':
        raise ValueError('Use Auto or gallery-dl with a named gallery-dl extractor.')
    job = Job(user_id=cfg.LOCAL_USER, provider=provider, url=url, limit=limit,
              options_json=json.dumps({'engine': engine, 'media': media, 'extractor': forced, **preset}),
              destination=destination, target_id=target_id, target_instance_id=target_instance_id,
              name=name.strip(), save_folder=save_folder)
    if destination == 'bank' and target_id is None:
        from ..services.image_source_import import link_new_bank
        link_new_bank(job, bank_name=bank_name.strip())
    else:
        db.session.add(job)
        db.session.commit()
    service.launch(current_app._get_current_object(), job, 'scan')
    return jsonify({'ok': True, 'id': job.id}), 202


@bp.get('/jobs/<job_id>')
def detail(job_id):
    offset = request.args.get('offset', 0, type=int)
    query = request.args.get('q', '')
    if offset is None or not 0 <= offset <= 5000 or len(query) > 200:
        raise ValueError('Choose a valid results page or filter.')
    return jsonify(service.payload(_job(job_id), include_assets=True, offset=offset, query=query))


@bp.post('/jobs/<job_id>/<action>')
@_locked
def action(job_id, action):
    job = _job(job_id)
    app = current_app._get_current_object()
    if action == 'stop':
        service.stop(app, job)
    elif action == 'previews':
        service.launch(app, job, action, preview_ids=_body().get('ids'))
    else:
        service.launch(app, job, job.phase if action == 'resume' else action)
    return jsonify({'ok': True}), 202


@bp.delete('/jobs/<job_id>')
@_locked
def delete(job_id):
    job = _job(job_id)
    if job.state in ('queued', 'running'):
        return jsonify({'error': 'Stop this job before deleting it.'}), 409
    try:
        service.delete_job(job)
    except OSError:
        return jsonify({'error': 'The staging files could not move to Trash. Try again.'}), 409
    return jsonify({'ok': True})


@bp.post('/jobs/<job_id>/selection')
@_locked
def selection(job_id):
    job = _job(job_id)
    if job.state in ('queued', 'running'):
        return jsonify({'error': 'Stop this job before changing its selection.'}), 409
    data = _body()
    ids = data.get('ids', [])
    if not isinstance(ids, list) or len(ids) > 5000 or not isinstance(data.get('selected'), bool):
        raise ValueError('Choose a valid image selection.')
    for value in ids:
        _integer(value, 1, 2 ** 31 - 1)
    if data.get('all') is True:
        Asset.query.filter_by(job_id=job.id).update({'selected': data['selected']})
        db.session.commit()
        return jsonify({'ok': True})
    assets = Asset.query.filter(Asset.job_id == job.id, Asset.id.in_(ids)).all()
    if len(assets) != len(set(ids)):
        raise ValueError('The selection contains an item outside this job.')
    for asset in assets:
        asset.selected = data['selected']
    db.session.commit()
    return jsonify({'ok': True})


@bp.get('/jobs/<job_id>/preview/<int:asset_id>')
def preview(job_id, asset_id):
    job = _job(job_id)
    asset = Asset.query.filter_by(job_id=job.id, id=asset_id).first_or_404()
    path = service.preview_path(job, asset)
    if path is None:
        return jsonify({'error': 'Load previews or download this image first.'}), 404
    return send_file(path, mimetype='image/jpeg', conditional=True, max_age=0)


@bp.post('/jobs/<job_id>/preview/<int:asset_id>')
def load_preview(job_id, asset_id):
    app = current_app._get_current_object()
    lock = service.runtime(app)['lock']
    with lock:
        job = _job(job_id)
        asset = Asset.query.filter_by(job_id=job.id, id=asset_id).first_or_404()
        if service.preview_path(job, asset):
            return jsonify({'ok': True})
        if job.state in ('queued', 'running'):
            return jsonify({'error': 'Wait for the source job to stop.'}), 409
        url = service.civitai_preview_url(job, asset)
        if not url:
            return jsonify({'error': 'This image has no source preview.'}), 404
        db.session.rollback()
    try:
        raw = service.fetch_civitai_preview(url)
    except (OSError, HTTPException, service.SourceNetworkError):
        return jsonify({'error': 'The source preview is unavailable. Try again.'}), 502
    with lock:
        job = _job(job_id)
        asset = Asset.query.filter_by(job_id=job.id, id=asset_id).first_or_404()
        if not service.preview_path(job, asset):
            if job.state in ('queued', 'running') or service.civitai_preview_url(job, asset) != url:
                return jsonify({'error': 'The source job changed. Try again when it is idle.'}), 409
            service.save_civitai_preview(job, asset, raw)
    return jsonify({'ok': True})


@bp.get('/jobs/<job_id>/file/<int:asset_id>')
def file(job_id, asset_id):
    job = _job(job_id)
    asset = Asset.query.filter_by(job_id=job.id, id=asset_id).first_or_404()
    path = service.local_path(job, asset)
    if path is None or not path.is_file():
        return jsonify({'error': 'Download this original first.'}), 404
    inline = request.args.get('inline') == '1'
    if inline and asset.kind != 'image':
        raise ValueError('Only downloaded images can open in the image viewer.')
    return send_file(path, as_attachment=not inline, download_name=f'original-{asset.id}{path.suffix}')
