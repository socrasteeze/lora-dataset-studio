"""Civitai search, intake and queue coverage with synthetic data."""
import copy
import io
import json
from pathlib import Path
import threading
from urllib.parse import parse_qs, urlsplit

from PIL import Image
import pytest

from app import capabilities, config as cfg
from app.extensions import db
from app.models import BankImage, FaceDataset, FaceDatasetImage, ImageSourceAsset as Asset, ImageSourceJob as Job
from app.scrape import image_source_engines as engines
from app.services import image_bank_service as banks, image_sources as sources
from app.services import image_source_metadata as metadata
from app.services.image_source_import import import_job
from test_image_sources import cache

KEY = 'synthetic-civitai-credential'


def test_generation_maps_gallery_dl_fields():
    result = metadata.civitai_generation({
        'file': {'id': 42, 'postId': 11, 'width': 80, 'height': 96, 'nsfwLevel': 1,
                 'createdAt': '2026-01-01T00:00:00Z'},
        'user': {'username': 'synthetic-uploader'},
        'model': {'name': 'Example Checkpoint'},
        'version': {'name': 'v2', 'baseModel': 'SDXL'},
        'generation': {
            'meta': {'prompt': 'a glass sphere', 'negativePrompt': 'blur', 'Model hash': 'deadbeef',
                     'sampler': 'Euler', 'scheduler': 'Karras', 'steps': 25, 'cfgScale': 5.5,
                     'seed': 0, 'clipSkip': 2, 'civitaiResources': [{'modelVersionId': 55, 'weight': 0.7}]},
            'resources': [{'modelVersionId': 55, 'modelType': 'LORA', 'modelName': 'Example LoRA'}],
        },
    })
    assert result == {
        'civitai_image_id': 42, 'source_url': 'https://civitai.com/images/42',
        'post_id': 11, 'post_url': 'https://civitai.com/posts/11',
        'prompt': 'a glass sphere', 'negative_prompt': 'blur',
        'model_name': 'Example Checkpoint', 'model_version': 'v2', 'model_hash': 'deadbeef',
        'resources': [{'name': 'Example LoRA', 'type': 'LORA', 'weight': 0.7, 'version_id': 55}],
        'sampler': 'Euler', 'scheduler': 'Karras', 'steps': 25, 'cfg_scale': 5.5, 'seed': 0,
        'clip_skip': 2, 'width': 80, 'height': 96, 'base_model': 'SDXL',
        'nsfw_level': 1, 'username': 'synthetic-uploader', 'created_at': '2026-01-01T00:00:00Z',
    }
    assert metadata.civitai_generation(result) == result


@pytest.mark.parametrize('raw,prompt', [
    ({'image': {'id': 42, 'meta': {'prompt': 'a glass sphere', 'steps': None}}}, 'a glass sphere'),
    ({'id': 42, 'meta': {'prompt': 'a glass sphere'}}, 'a glass sphere'),
    ({'id': 42, 'generation': None}, None),
    ({'id': 42, 'generation': [], 'meta': {'resources': [None, {}, 'invalid']}}, None),
])
def test_generation_tolerates_partial_and_missing_data(raw, prompt):
    result = metadata.civitai_generation(raw)
    assert result['source_url'] == 'https://civitai.com/images/42'
    assert result['prompt'] == prompt
    assert all(result[key] is None for key in (
        'negative_prompt', 'model_name', 'model_version', 'model_hash', 'resources',
        'sampler', 'scheduler', 'steps', 'cfg_scale', 'seed', 'clip_skip',
        'width', 'height', 'base_model', 'nsfw_level', 'username', 'created_at', 'post_url'))


def test_preset_uses_installed_extractor_and_keeps_key_private(app, client, monkeypatch):
    from gallery_dl.extractor.civitai import CivitaiSearchImagesExtractor

    monkeypatch.setattr(cfg, 'secret', lambda name: KEY if name == 'CIVITAI_API_KEY' else None)
    monkeypatch.setattr(capabilities, 'probe_image_source_deps', lambda: {'ok': True})
    monkeypatch.setattr(sources, 'launch', lambda *args: None)
    query = 'waves + slate & glass'
    created = client.post('/api/image-sources/jobs', json={
        'provider': 'civitai', 'query': query, 'nsfw': 'Mature', 'sort': 'Most Comments',
        'period': 'Week', 'api_key': KEY,
    })
    assert created.status_code == 202
    job_id = created.get_json()['id']
    with app.app_context():
        job = db.session.get(Job, job_id)
        assert job.name == query and job.limit == 50 and job.destination == 'bank'
        assert parse_qs(urlsplit(job.url).query) == {'query': [query]}
        assert CivitaiSearchImagesExtractor.from_url(job.url) is not None
        assert json.loads(job.options_json) == {
            'engine': 'gallery-dl', 'media': 'images', 'extractor': '',
            'auto_import': True, 'nsfw': 'Mature', 'sort': 'Most Comments', 'period': 'Week',
        }
        options = sources.extractor_config(job, 'http://proxy.example.test')['extractor']['civitai']
        assert options['api-key'] == KEY and options['nsfw'] == 4
        assert options['quality'] == 'original=true'
        assert options['metadata'] == 'generation,version,post,tags'
        assert options['sleep-request'] == '1-2' and options['sleep-429'] > 0
    catalog = client.get('/api/image-sources')
    assert catalog.get_json()['civitai_key'] is True
    assert KEY not in catalog.get_data(as_text=True)
    assert KEY not in client.get(f'/api/image-sources/jobs/{job_id}').get_data(as_text=True)
    assert client.post('/api/image-sources/credentials/civitai', json={'api_key': KEY}).status_code == 400
    refused = client.post('/api/image-sources/jobs', json={'provider': 'civitai', 'query': KEY})
    assert refused.status_code == 400 and KEY not in refused.get_data(as_text=True)


@pytest.mark.parametrize('url, canonical, extractor_type', [
    ('https://www.civitai.com/search/images?query=slate', 'https://civitai.com/search/images?query=slate',
     'CivitaiSearchImagesExtractor'),
    ('https://www.civitai.com/images/?browsingLevel=31', 'https://civitai.com/images', 'CivitaiImagesExtractor'),
    ('https://civitai.com/images/42', 'https://civitai.com/images/42', 'CivitaiImageExtractor'),
])
def test_pasted_image_urls_match_preset_config(app, client, monkeypatch, url, canonical, extractor_type):
    from gallery_dl.extractor import civitai

    monkeypatch.setattr(cfg, 'secret', lambda name: KEY if name == 'CIVITAI_API_KEY' else None)
    monkeypatch.setattr(capabilities, 'probe_image_source_deps', lambda: {'ok': True})
    monkeypatch.setattr(sources, 'launch', lambda *args: None)
    preset = client.post('/api/image-sources/jobs', json={'provider': 'civitai', 'query': 'slate'})
    pasted = client.post('/api/image-sources/jobs', json={
        'provider': 'danbooru', 'url': url, 'destination': 'bank', 'engine': 'yt-dlp', 'media': 'videos',
    })
    assert preset.status_code == pasted.status_code == 202
    with app.app_context():
        job = db.session.get(Job, pasted.get_json()['id'])
        preset_job = db.session.get(Job, preset.get_json()['id'])
        assert job.provider == 'civitai' and job.url == canonical
        assert getattr(civitai, extractor_type).from_url(job.url) is not None
        assert json.loads(job.options_json) == json.loads(preset_job.options_json)
        assert sources.extractor_config(job, None)['extractor'] == sources.extractor_config(preset_job, None)['extractor']


@pytest.mark.parametrize('level', ['Soft', 'Mature', 'X'])
def test_signed_out_rejects_other_ratings(app, client, monkeypatch, level):
    monkeypatch.setattr(cfg, 'secret', lambda _: None)
    response = client.post('/api/image-sources/jobs', json={
        'provider': 'civitai', 'query': 'slate', 'nsfw': level,
    })
    assert response.status_code == 400 and 'Civitai API key' in response.get_json()['error']
    with app.app_context():
        assert Job.query.count() == 0


def test_search_worker_uses_current_api_and_filters_and_sorts(monkeypatch, capsys):
    from gallery_dl import config, extractor
    from gallery_dl.extractor.civitai import CivitaiSearchImagesExtractor, CivitaiTrpcAPI

    def image(image_id, rating, comments):
        return {'id': image_id, 'url': 'synthetic-uuid', 'name': 'original.png', 'type': 'image',
                'user': {'username': 'synthetic-uploader'}, 'nsfwLevel': rating,
                'createdAt': '2026-01-01T00:00:00Z', 'width': 80, 'height': 96,
                'stats': {'commentCount': comments}}

    def call(_api, endpoint, params):
        if endpoint == 'image.getGenerationData':
            return {'meta': {'prompt': f'a glass sphere {KEY}'}}
        assert endpoint == 'semanticImageSearch.search'
        assert params['query'] == 'waves & slate' and params['browsingLevel'] == 1
        assert params['types'] == ['image'] and 'postedAfter' in params
        return {'items': [image(41, 1, 3), image(42, 4, 99), image(43, 1, 6)]}

    monkeypatch.setattr(extractor, 'find', CivitaiSearchImagesExtractor.from_url)
    monkeypatch.setattr(CivitaiTrpcAPI, '_call', call)
    original_config = copy.deepcopy(config._config)
    try:
        assert engines.run({
            'url': metadata.search_url('civitai', 'waves & slate'), 'provider': 'civitai',
            'civitai_search': True, 'start': 0, 'limit': 1, 'proxy': 'http://proxy.example.test',
            'config': {'extractor': {'civitai': {'api-key': KEY, 'nsfw': 1, 'sort': 'Most Comments',
                                               'period': 'Week', 'metadata': 'generation'}}},
        }) == 0
    finally:
        config.clear()
        config._config.update(original_config)
    output = capsys.readouterr().out
    assert KEY not in output
    item = json.loads(output)[2]['acquisition_item']
    assert item['metadata']['civitai']['civitai_image_id'] == 43
    assert item['metadata']['civitai']['prompt'] == 'a glass sphere [redacted]'
    assert '/original=true/' in item['url']


def test_gallery_worker_uses_native_listing_and_filters_rating(monkeypatch, capsys):
    from gallery_dl import config, extractor
    from gallery_dl.extractor.civitai import CivitaiImagesExtractor, CivitaiTrpcAPI

    visible = {'id': 42, 'url': 'synthetic-uuid', 'name': 'original.png', 'type': 'image',
               'user': {'username': 'synthetic-uploader'}, 'nsfwLevel': 1,
               'createdAt': '2026-01-01T00:00:00Z', 'width': 80, 'height': 96}

    def call(api, endpoint, params, *_):
        assert api.headers['Authorization'] == f'Bearer {KEY}'
        if endpoint == 'image.getGenerationData':
            assert params == {'id': 42}
            return {'meta': {'seed': 42}}
        assert endpoint == 'image.getInfinite'
        assert params['browsingLevel'] == 1
        return {'items': [dict(visible, id=41, nsfwLevel=4), visible]}

    monkeypatch.setattr(extractor, 'find', CivitaiImagesExtractor.from_url)
    monkeypatch.setattr(CivitaiTrpcAPI, '_call', call)
    original_config = copy.deepcopy(config._config)
    try:
        assert engines.run({
            'url': 'https://civitai.com/images', 'provider': 'civitai', 'engine': 'gallery-dl',
            'start': 0, 'limit': 1, 'proxy': 'http://proxy.example.test',
            'config': {'extractor': {'civitai': {'api-key': KEY, 'nsfw': 1, 'metadata': 'generation'}}},
        }) == 0
    finally:
        config.clear()
        config._config.update(original_config)
    item = json.loads(capsys.readouterr().out)[2]['acquisition_item']
    assert item['metadata']['civitai']['civitai_image_id'] == 42
    assert item['metadata']['civitai']['seed'] == 42


@pytest.mark.parametrize('search', [True, False])
def test_worker_downloads_the_scanned_original_without_scanning_again(tmp_path, monkeypatch, capsys, search):
    from gallery_dl import config, extractor
    from gallery_dl.extractor.civitai import CivitaiImagesExtractor, CivitaiSearchImagesExtractor, CivitaiTrpcAPI
    from gallery_dl.job import DownloadJob

    url = 'https://cdn.example.test/original.png'
    key = 'a' * 64

    def download(job, requested_url):
        assert requested_url == url
        Path(job.pathfmt.temppath).write_bytes(b'synthetic original')
        return True

    extractor_type = CivitaiSearchImagesExtractor if search else CivitaiImagesExtractor
    monkeypatch.setattr(extractor, 'find', extractor_type.from_url)
    monkeypatch.setattr(CivitaiTrpcAPI, '_call', lambda *args: pytest.fail('download repeated the scan'))
    monkeypatch.setattr(DownloadJob, 'download', download)
    original_config = copy.deepcopy(config._config)
    try:
        assert engines.run({
            'url': metadata.search_url('civitai', 'slate') if search else 'https://civitai.com/images',
            'provider': 'civitai', 'civitai_search': search,
            'engine': 'gallery-dl', 'action': 'download', 'proxy': 'http://proxy.example.test',
            'keys': [key], 'originals': [{'key': key, 'url': url, 'extension': 'png'}],
            'directory': str(tmp_path), 'max_bytes': 1024, 'config': {'extractor': {}},
        }) == 0
    finally:
        config.clear()
        config._config.update(original_config)
    assert json.loads(capsys.readouterr().out) == [4, key, {'file': f'{key}.png'}]
    assert (tmp_path / f'{key}.png').read_bytes() == b'synthetic original'


def add_asset(job, image_id, shade=100, source_key=None):
    item = metadata.media_item('civitai', job.url, f'https://cdn.example.test/{shade}.png', {
        'file': {'id': image_id, 'postId': 8}, 'generation': {'meta': {'prompt': 'slate', 'seed': 42}},
        'extension': 'png',
    })
    asset = Asset(job_id=job.id, source_key=source_key or item['key'], url=item['url'],
                  kind='image', selected=True, metadata_json=json.dumps(item['metadata']))
    db.session.add(asset)
    db.session.flush()
    raw = io.BytesIO()
    Image.new('RGB', (80, 96), (shade, shade, shade)).save(raw, 'PNG')
    cache(job, asset, raw.getvalue())
    return asset


@pytest.mark.parametrize('url', [metadata.search_url('civitai', 'slate'), 'https://civitai.com/images/42'])
def test_import_writes_sidecar_and_dedupes_by_provenance_sidecar_and_job(app, url):
    with app.app_context():
        job = Job(user_id=cfg.LOCAL_USER, provider='civitai', url=url, destination='bank', name='Slate & Glass')
        db.session.add(job)
        db.session.commit()
        add_asset(job, 42)
        duplicate = add_asset(job, 42, 120, 'alternate-cache-key')
        import_job(job, threading.Event())
        assert duplicate.error == 'This Civitai image already exists in the Bank.'
        bank = banks.get_bank(job.user_id, job.target_id)
        row = BankImage.query.filter_by(bank_id=bank.id).one()
        path = Path(bank.source_path) / row.relpath
        assert path.parent.parent == cfg.bank_sources_root()
        assert path.parent.name == 'Slate _ Glass'
        assert list(banks._walk_image_relpaths(path.parent)) == [path.name]
        sidecar = json.loads(path.with_suffix('.json').read_text(encoding='utf-8'))
        assert sidecar['civitai_image_id'] == 42
        assert sidecar['prompt'] == 'slate' and sidecar['seed'] == 42
        assert json.loads(banks._source_metadata_storage(row.source_metadata))['civitai'] == sidecar
        for shade in (130, 140):
            another = Job(user_id=job.user_id, provider='civitai', url=job.url, destination='bank',
                          target_id=bank.id, name='Slate')
            db.session.add(another)
            db.session.flush()
            skipped = add_asset(another, 42, shade)
            import_job(another, threading.Event())
            assert skipped.error == duplicate.error
            assert BankImage.query.filter_by(bank_id=bank.id).count() == 1
            row.source_metadata = None
            db.session.commit()


@pytest.mark.parametrize('destination', ['bank', 'dataset'])
def test_two_searches_share_activity_and_auto_import(plugin_app_factory, tmp_path, monkeypatch, destination):
    app = plugin_app_factory(config_object={
        'SQLALCHEMY_DATABASE_URI': f'sqlite:///{(tmp_path / "queue.db").as_posix()}',
    })
    client = app.test_client()
    entered, proceed = threading.Event(), threading.Event()
    phases = []
    target_id = None
    if destination == 'dataset':
        with app.app_context():
            dataset = FaceDataset(user_id=cfg.LOCAL_USER, name='Example Dataset', trigger_word='test')
            db.session.add(dataset)
            db.session.commit()
            target_id = dataset.id
    target = {'destination': destination, 'target_id': target_id}

    def scan(job, cancel, control):
        phases.append((job.name, job.phase))
        entered.set()
        assert proceed.wait(5)
        add_asset(job, 42)

    def download(job, cancel, control):
        phases.append((job.name, job.phase))

    monkeypatch.setattr(cfg, 'secret', lambda _: None)
    monkeypatch.setattr(capabilities, 'probe_image_source_deps', lambda: {'ok': True})
    monkeypatch.setattr(sources, '_scan', scan)
    monkeypatch.setattr(sources, '_download', download)
    first = client.post('/api/image-sources/jobs', json={'provider': 'civitai', 'query': 'slate', **target})
    assert first.status_code == 202 and entered.wait(5)
    worker = sources.runtime(app)['worker']
    try:
        second = client.post('/api/image-sources/jobs', json={'url': 'https://civitai.com/images/42', **target})
        assert second.status_code == 202
        first_id, second_id = first.get_json()['id'], second.get_json()['id']
        data = client.get('/api/image-sources').get_json()
        assert data['civitai_key'] is False
        assert {job['id']: job['state'] for job in data['jobs']} == {first_id: 'running', second_id: 'queued'}
        activity = client.get('/api/system/activity').get_json()
        active_sources = [entry for entry in activity['running'] if entry['kind'] == 'image_sources']
        assert [(entry['label'], entry['detail']) for entry in active_sources] == [('Image Sources', '1 running, 1 queued')]
        assert client.post(f'/api/image-sources/jobs/{second_id}/stop').status_code == 202
    finally:
        proceed.set()
        worker.join(10)
    assert not worker.is_alive()
    assert phases == [('slate', 'scan'), ('slate', 'download')]
    result = client.get(f'/api/image-sources/jobs/{first_id}').get_json()
    assert (result['state'], result['phase'], result['imported_count']) == ('ready', 'import', 1)
    assert result['destination'] == destination
    assert client.get(f'/api/image-sources/jobs/{second_id}').get_json()['state'] == 'cancelled'
    if destination == 'dataset':
        with app.app_context():
            row = FaceDatasetImage.query.filter_by(dataset_id=target_id).one()
            assert json.loads(row.source_metadata)['civitai']['civitai_image_id'] == 42
