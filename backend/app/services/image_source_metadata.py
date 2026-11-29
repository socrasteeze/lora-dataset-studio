"""Bounded provenance for operator-started image acquisition."""
import hashlib
import json
import math
import re
import ipaddress
from urllib.parse import parse_qs, urlencode, urlsplit, urlunsplit


PROVIDERS = {
    'danbooru': ('Danbooru', 'danbooru.donmai.us'),
    'gelbooru': ('Gelbooru', 'gelbooru.com'),
    'e621': ('e621', 'e621.net'),
    'e926': ('e926', 'e926.net'),
    'rule34': ('Rule34', 'rule34.xxx'),
    'paheal': ('Paheal', 'rule34.paheal.net'),
    'pawchive': ('Pawchive', 'pawchive.pw'),
    'civitai': ('Civitai', 'civitai.com'),
}
IMAGE_EXTENSIONS = frozenset(('jpg', 'jpeg', 'png', 'webp', 'avif', 'gif'))
VIDEO_EXTENSIONS = frozenset(('mp4', 'webm', 'mov', 'm4v', 'mkv', 'avi', 'ts', 'm3u8', 'mpd'))
_PROVIDER_ID = re.compile(r'^[a-z0-9][a-z0-9._-]{0,252}$')
MAX_ITEMS = 1000
CIVITAI_LEVELS = {'None': 1, 'Soft': 2, 'Mature': 4, 'X': 24}
CIVITAI_SORTS = ('Most Reactions', 'Most Comments', 'Newest')
CIVITAI_PERIOD_DAYS = {'AllTime': 0, 'Year': 365, 'Month': 30, 'Week': 7, 'Day': 1}


def web_url(value):
    if not isinstance(value, str) or not 1 <= len(value) <= 4096:
        raise ValueError('Enter a valid HTTP or HTTPS URL.')
    if any(ord(char) < 33 or ord(char) == 127 for char in value):
        raise ValueError('The URL contains invalid characters.')
    try:
        parts = urlsplit(value)
        if (parts.scheme not in ('http', 'https') or not parts.hostname or parts.username is not None
                or parts.password is not None
                or parts.port not in (None, 80 if parts.scheme == 'http' else 443)):
            raise ValueError()
        host = parts.hostname.lower()
        if (host == 'localhost' or host.endswith(('.localhost', '.local', '.internal', '.home.arpa'))
                or '.' not in host and ':' not in host):
            raise ValueError()
        try:
            address = ipaddress.ip_address(host)
        except ValueError:
            address = None
        if address is not None and not address.is_global:
            raise ValueError()
    except ValueError as exc:
        raise ValueError('Enter a public HTTP or HTTPS URL without credentials.') from exc
    return urlunsplit((parts.scheme, parts.netloc.lower(), parts.path or '/', parts.query, ''))


def source_url(value):
    url = web_url(value.strip() if isinstance(value, str) else value)
    parts = urlsplit(url)
    host = parts.hostname.removeprefix('www.')
    provider = next((key for key, (_, domain) in PROVIDERS.items() if domain == host), None)
    if provider is None:
        provider = {'civitai.red': 'civitai', 'x.com': 'twitter', 'twitter.com': 'twitter', 'youtu.be': 'youtube',
                    'youtube.com': 'youtube'}.get(host, host)
    if any(key.lower().replace('-', '_') in ('api_key', 'token', 'password', 'access_token')
           for key in parse_qs(parts.query)):
        raise ValueError('Save credentials separately from the source URL.')
    return provider, urlunsplit((parts.scheme, parts.netloc.lower(), parts.path, parts.query, ''))


def provider_id(value):
    return isinstance(value, str) and _PROVIDER_ID.fullmatch(value) is not None


def search_url(provider, tags):
    if provider == 'civitai':
        if not isinstance(tags, str) or not tags.strip() or len(tags.strip()) > 500:
            raise ValueError('Enter a query with at most 500 characters.')
        return f'https://civitai.com/search/images?{urlencode({"query": tags.strip()})}'
    if provider not in PROVIDERS or provider == 'pawchive':
        raise ValueError('Paste a source URL or choose a booru search preset.')
    if not isinstance(tags, str) or not tags.strip() or len(tags) > 2000:
        raise ValueError('Enter a tag query with at most 2000 characters.')
    host = PROVIDERS[provider][1]
    if provider in ('danbooru', 'e621', 'e926'):
        return f'https://{host}/posts?{urlencode({"tags": tags.strip()})}'
    if provider == 'paheal':
        from urllib.parse import quote
        return f'https://{host}/post/list/{quote(tags.strip(), safe="")}/1'
    return f'https://{host}/index.php?{urlencode({"page": "post", "s": "list", "tags": tags.strip()})}'


def _text(value, maximum=240):
    return str(value or '')[:maximum]


def _object(value):
    return value if isinstance(value, dict) else {}


def _scalar(*values, limit=240):
    for value in values:
        if isinstance(value, str) and value:
            return value[:limit]
        if type(value) is int or type(value) is float and math.isfinite(value):
            return value
    return None


def civitai_id(value):
    if type(value) is int or isinstance(value, str):
        value = str(value)
        if re.fullmatch(r'[1-9][0-9]{0,19}', value):
            return int(value)
    return None


def civitai_generation(meta):
    """Map gallery-dl and Civitai generation data to the bank sidecar schema."""
    meta = _object(meta)
    image = _object(meta.get('file')) or _object(meta.get('image'))
    generation = _object(meta.get('generation')) or _object(image.get('generation'))
    params = {**meta, **_object(image.get('meta')), **_object(meta.get('meta')),
              **generation, **_object(generation.get('meta'))}
    model, version = _object(meta.get('model')), _object(meta.get('version'))
    image_id = civitai_id(image.get('id') or meta.get('civitai_image_id') or meta.get('id'))
    post_id = civitai_id(_object(meta.get('post')).get('id') or image.get('postId')
                         or meta.get('postId') or meta.get('post_id'))
    resources = {}
    checkpoint = {}
    for group in (generation.get('resources'), params.get('resources'), params.get('civitaiResources')):
        for resource in (group[:80] if isinstance(group, list) else ()):
            entry = _object(resource)
            nested_version = _object(entry.get('modelVersion'))
            version_id = civitai_id(entry.get('modelVersionId') or entry.get('versionId')
                                    or entry.get('version_id') or nested_version.get('id'))
            name = _scalar(entry.get('modelName'), entry.get('name'))
            kind = _scalar(entry.get('modelType'), entry.get('type'))
            weight = _scalar(entry.get('strength'), entry.get('weight'))
            if version_id is None and name is None:
                continue
            key = version_id or (name, kind)
            previous = resources.get(key, {})
            resources[key] = {
                'name': _scalar(previous.get('name'), name), 'type': _scalar(previous.get('type'), kind),
                'weight': _scalar(previous.get('weight'), weight), 'version_id': version_id,
            }
            if str(kind).lower() in ('checkpoint', 'model'):
                checkpoint = {**{k: v for k, v in entry.items() if v is not None}, **checkpoint}
    hashes = _object(params.get('hashes'))
    files = version.get('files')
    file_hashes = next((_object(file.get('hashes')) for file in files if isinstance(file, dict)
                        and file.get('hashes')), {}) if isinstance(files, list) else {}
    source_url = f'https://civitai.com/images/{image_id}' if image_id else None
    return {
        'civitai_image_id': image_id,
        'source_url': source_url,
        'post_id': post_id,
        'post_url': f'https://civitai.com/posts/{post_id}' if post_id else None,
        'prompt': _scalar(params.get('prompt'), params.get('Prompt'), limit=8000),
        'negative_prompt': _scalar(params.get('negative_prompt'), params.get('negativePrompt'),
                                   params.get('Negative prompt'), limit=8000),
        'model_name': _scalar(params.get('model_name'), params.get('Model'), params.get('model'),
                              checkpoint.get('modelName'), checkpoint.get('name'), model.get('name')),
        'model_version': _scalar(params.get('model_version'), params.get('modelVersion'),
                                 checkpoint.get('versionName'), version.get('name')),
        'model_hash': _scalar(params.get('model_hash'), params.get('Model hash'), params.get('modelHash'),
                              hashes.get('model'), checkpoint.get('hash'),
                              file_hashes.get('SHA256'), file_hashes.get('AutoV2')),
        'resources': list(resources.values())[:80] or None,
        'sampler': _scalar(params.get('sampler'), params.get('Sampler')),
        'scheduler': _scalar(params.get('scheduler'), params.get('scheduleType'), params.get('Schedule type')),
        'steps': _scalar(params.get('steps'), params.get('Steps')),
        'cfg_scale': _scalar(params.get('cfg_scale'), params.get('cfgScale'), params.get('CFG scale')),
        'seed': _scalar(params.get('seed'), params.get('Seed')),
        'clip_skip': _scalar(params.get('clip_skip'), params.get('clipSkip'), params.get('Clip skip')),
        'width': _scalar(image.get('width'), params.get('width')),
        'height': _scalar(image.get('height'), params.get('height')),
        'base_model': _scalar(params.get('base_model'), params.get('baseModel'), image.get('baseModel'),
                              checkpoint.get('baseModel'), version.get('baseModel')),
        'nsfw_level': _scalar(image.get('nsfwLevel'), params.get('nsfwLevel'), params.get('nsfw_level')),
        'username': _scalar(_object(meta.get('user')).get('username'), image.get('username'),
                            _object(image.get('user')).get('username'), meta.get('username')),
        'created_at': _scalar(image.get('createdAt'), params.get('createdAt'), params.get('created_at')),
    }


def normalize(value):
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except (ValueError, TypeError):
            return None
    if (not isinstance(value, dict) or not provider_id(value.get('platform'))
            or (value.get('platform') not in PROVIDERS and value.get('acquisition') is not True)):
        return None
    try:
        provider, page = source_url(value.get('source_url'))
    except ValueError:
        return None
    if value.get('acquisition') is not True and provider != value['platform']:
        return None
    result = {'platform': value['platform'], 'source_url': page,
              'post_id': _text(value.get('post_id'), 100),
              'media_id': _text(value.get('media_id'), 160),
              'rating': _text(value.get('rating'), 30)}
    if value.get('acquisition') is True:
        result.update(acquisition=True, engine=value.get('engine') if value.get('engine') in
                      ('gallery-dl', 'yt-dlp') else 'gallery-dl',
                      extension=_text(value.get('extension'), 12), generic=value.get('generic') is True)
    tags = value.get('tags')
    result['tags'] = {}
    budget = 24000
    if isinstance(tags, dict):
        for key, values in list(tags.items())[:12]:
            if not isinstance(values, list):
                continue
            group = []
            for tag in values[:300]:
                text = _text(tag, 160)
                size = len(json.dumps(text).encode())
                if size <= budget:
                    group.append(text)
                    budget -= size
            result['tags'][str(key)[:40]] = group
    for key in ('width', 'height'):
        v = value.get(key)
        if isinstance(v, int) and not isinstance(v, bool) and 0 < v <= 100000:
            result[key] = v
    origins = []
    origin_values = value.get('origins')
    for raw in (origin_values if isinstance(origin_values, list) else [])[:20]:
        try:
            origin_provider, origin_url = source_url(raw)
            if provider_id(origin_provider) and origin_url not in origins:
                origins.append(origin_url)
        except (ValueError, TypeError):
            continue
    result['origins'] = list(dict.fromkeys([page, *origins]))[:20]
    checksum = value.get('sha256')
    if isinstance(checksum, str) and re.fullmatch('[0-9a-fA-F]{64}', checksum):
        result['sha256'] = checksum.lower()
    if isinstance(value.get('creator'), str):
        result['creator'] = _text(value['creator'], 160)
    if isinstance(value.get('civitai'), dict):
        generation = civitai_generation(value['civitai'])
        if generation['civitai_image_id']:
            result['civitai'] = generation
    return result


def media_item(provider, listing_url, url, meta):
    url = web_url(url.removeprefix('ytdl:'))
    actual = str(meta.get('acquisition_provider') or meta.get('category') or provider).lower()
    if provider_id(actual):
        provider = actual
    ext = str(meta.get('extension') or urlsplit(url).path.rsplit('.', 1)[-1]).lower()
    kind = ('archive' if ext == 'zip' else 'image' if ext in IMAGE_EXTENSIONS
            else 'video' if ext in VIDEO_EXTENSIONS else 'file')
    if meta.get('preview_only'):
        return None
    civitai = civitai_generation(meta) if provider == 'civitai' and kind == 'image' else None
    post_id = _text(meta.get('id') or meta.get('post_id') or meta.get('media_id')
                    or meta.get('tweet_id') or meta.get('gallery_id') or meta.get('gid'), 100)
    host = PROVIDERS.get(provider, ('', urlsplit(listing_url).hostname))[1]
    if civitai and civitai['civitai_image_id']:
        page = civitai['source_url']
        post_id = str(civitai['post_id'] or '')
    elif provider in ('danbooru', 'e621', 'e926') and post_id:
        page = f'https://{host}/posts/{post_id}'
    elif provider in ('gelbooru', 'rule34') and post_id:
        page = f'https://{host}/index.php?{urlencode({"page": "post", "s": "view", "id": post_id})}'
    elif provider == 'paheal' and post_id:
        page = f'https://{host}/post/view/{post_id}'
    elif provider == 'pawchive' and meta.get('service') and meta.get('user') and post_id:
        from urllib.parse import quote
        page = (f'https://{host}/{quote(str(meta["service"]), safe="")}/user/'
                f'{quote(str(meta["user"]), safe="")}/post/{quote(post_id, safe="")}')
    else:
        page = meta.get('webpage_url') or meta.get('post_url') or listing_url
    try:
        page = source_url(page)[1]
    except ValueError:
        page = listing_url
    tags = meta.get('tags')
    if civitai and isinstance(tags, list):
        tags = [tag if isinstance(tag, str) else _object(_object(tag).get('tag')).get('name')
                or _object(tag).get('name') for tag in tags]
        tags = [tag for tag in tags if isinstance(tag, str)]
    if isinstance(tags, str):
        tags = {'general': tags.split()}
    elif isinstance(tags, list):
        tags = {'general': tags}
    elif not isinstance(tags, dict):
        tags = {}
    tags = dict(tags)
    for name in ('artist', 'character', 'copyright', 'general', 'meta', 'species'):
        raw = meta.get(f'tags_{name}') or meta.get(f'tag_string_{name}')
        if raw:
            tags[name] = raw.split() if isinstance(raw, str) else raw
    metadata = normalize({'platform': provider, 'source_url': page, 'acquisition': True,
                          'engine': meta.get('acquisition_engine', 'gallery-dl'), 'extension': ext,
                          'generic': meta.get('acquisition_generic') is True,
                          'post_id': post_id, 'media_id': meta.get('hash') or meta.get('md5') or post_id,
                          'tags': tags, 'rating': meta.get('rating'),
                          'civitai': civitai,
                          'width': civitai['width'] if civitai else meta.get('width'),
                          'height': civitai['height'] if civitai else meta.get('height'),
                          'creator': civitai['username'] if civitai else _text(meta.get('artist') or meta.get('photographer')
                                           or meta.get('uploader') or meta.get('username') or meta.get('user'), 160)})
    if metadata is None:
        return None
    # Stable source identity precedes temporary CDN tokens. Attachment identity
    # distinguishes multiple files in one Pawchive post.
    identity = [provider, post_id, meta.get('hash') or meta.get('md5'),
                meta.get('num'), meta.get('filename'), urlsplit(url).path]
    if civitai and civitai['civitai_image_id']:
        identity = [provider, civitai['civitai_image_id']]
    key = hashlib.sha256(json.dumps(identity, sort_keys=True, default=str).encode()).hexdigest()
    metadata['media_id'] = _text((civitai or {}).get('civitai_image_id')
                                 or meta.get('hash') or meta.get('md5') or key, 160)
    preview = meta.get('preview')
    thumbnail = (meta.get('preview_url') or meta.get('thumbnail') or meta.get('sample_url')
                 or (preview.get('url') if isinstance(preview, dict) else None))
    if not isinstance(thumbnail, str):
        thumbnail = None
    if thumbnail:
        try:
            thumbnail = web_url(thumbnail)
        except ValueError:
            thumbnail = None
    return {'key': key, 'url': url, 'thumbnail': thumbnail,
            'kind': kind, 'extension': ext, 'metadata': metadata}
