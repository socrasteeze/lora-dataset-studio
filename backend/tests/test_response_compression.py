import gzip
from io import BytesIO

import pytest
from flask import send_file


ACCEPT = {'Accept-Encoding': 'gzip'}
BODY = b'example ' * 512


def test_json_negotiates_gzip_and_preserves_vary(app, client):
    @app.get('/api/example')
    def example():
        return {'text': BODY.decode()}, {'Vary': 'Origin'}

    plain = client.get('/api/example')
    refused = client.get('/api/example', headers={'Accept-Encoding': 'gzip;q=0'})
    compressed = client.get('/api/example', headers=ACCEPT)
    for response in (plain, refused):
        assert 'Content-Encoding' not in response.headers
        assert 'Accept-Encoding' in response.vary
        assert response.data == plain.data
    assert compressed.headers['Content-Encoding'] == 'gzip'
    assert gzip.decompress(compressed.data) == plain.data
    assert compressed.content_length == len(compressed.data) < len(plain.data)
    assert {'Origin', 'Cookie', 'Accept-Encoding'} <= set(compressed.vary)


@pytest.mark.parametrize('suffix', ['js', 'css'])
def test_hashed_asset_gzip_and_revalidation(client, monkeypatch, suffix):
    def asset(directory, filename):
        return send_file(BytesIO(BODY), download_name=filename, etag='example')

    monkeypatch.setattr('app.send_from_directory', asset)
    url = f'/assets/index-Ab12_cd3.{suffix}'
    compressed = client.get(url, headers=ACCEPT)
    assert gzip.decompress(compressed.data) == BODY
    assert compressed.headers['Cache-Control'] == 'public, max-age=31536000, immutable'
    assert compressed.get_etag() == ('example', True)
    cached = client.get(url, headers={**ACCEPT, 'If-None-Match': compressed.headers['ETag']})
    assert cached.status_code == 304
    assert cached.data == b''
    assert 'Accept-Encoding' in cached.vary
    assert 'immutable' not in client.get('/assets/plain.js').cache_control
    assert client.get('/').cache_control.no_store


def test_image_file_is_not_compressed(app, client):
    @app.get('/api/example-image')
    def image():
        return send_file(BytesIO(BODY), mimetype='image/webp')

    response = client.get('/api/example-image', headers=ACCEPT)
    assert 'Content-Encoding' not in response.headers
    assert response.data == BODY
