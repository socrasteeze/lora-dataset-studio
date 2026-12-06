"""Anima Auto captioning and retired engine compatibility."""
import json
import os

import pytest


def _kept(svc, ds):
    from app.models import FaceDatasetImage
    folder = svc._dataset_dir(ds.id)
    os.makedirs(folder, exist_ok=True)
    name = 'kept.webp'
    with open(os.path.join(folder, name), 'wb') as fh:
        fh.write(b'not-a-real-image')
    img = FaceDatasetImage(dataset_id=ds.id, source='import', status='keep',
                           filename=name, framing='face')
    svc.db.session.add(img)
    svc.db.session.commit()
    return img


@pytest.mark.parametrize('backend', ['pixai', 'pixai_hybrid'])
def test_saved_retired_backends_refuse_captioning(app, backend):
    from app.config import LOCAL_USER
    from app.services import face_dataset_service as svc

    with app.app_context():
        ds = svc.create_dataset(LOCAL_USER, 'Dataset', 'trigger', train_type='anima')
        img = _kept(svc, ds)
        ds.caption_options = json.dumps({'backend': backend})
        svc.db.session.commit()

        refusal = 'PixAI Tagger is no longer available'
        with pytest.raises(RuntimeError, match=refusal):
            svc.caption_images(LOCAL_USER, ds.id)
        with pytest.raises(RuntimeError, match=refusal):
            svc.preview_caption(LOCAL_USER, ds.id, img.id)
        with pytest.raises(ValueError, match='invalid captioning backend'):
            svc.set_caption_options(LOCAL_USER, ds.id, {'backend': backend})
        assert img.caption is None


@pytest.mark.parametrize('mode, draft, expected', [
    ('booru', 'smile, standing, 1girl', '1girl, solo, smile, standing'),
    ('prose', 'A short factual caption.', 'A short factual caption.'),
])
def test_anima_auto_skips_joycaption_and_uses_the_configured_model(
        app, monkeypatch, mode, draft, expected):
    from app.config import LOCAL_USER, save_config
    from app.models import FaceDatasetImage
    from app.services import face_dataset_service as svc
    from app.services import vision_llm
    import app.services.joycaption as joy

    seen = {}
    joy_calls = []

    def _joy(paths, **_k):
        joy_calls.append(list(paths))
        return {}

    def _describe(_data, prompt, **kw):
        seen['model'] = kw.get('model')
        seen['prompt'] = prompt
        return draft

    monkeypatch.setattr(joy, 'is_available', lambda: True)
    monkeypatch.setattr(joy, 'caption_images_joycaption', _joy)
    monkeypatch.setattr(vision_llm, 'describe_image', _describe)
    monkeypatch.setattr(vision_llm, 'unload_vision_model', lambda **_kw: None)
    with app.app_context():
        save_config({'captioning': {
            'backend': 'auto', 'anima_auto_model': 'anima-test-model'}})
        ds = svc.create_dataset(LOCAL_USER, 'Au', 'zchar_au', train_type='anima')
        img = _kept(svc, ds)
        n = svc.caption_images(LOCAL_USER, ds.id, mode=mode)
        row = svc.db.session.get(FaceDatasetImage, img.id)
        assert n == 1
        assert row.caption == expected
        if mode == 'booru':
            assert 'start with 1girl, solo' in seen['prompt']
        assert row.caption_origin == 'ollama'
        assert seen['model'] == 'anima-test-model'
        assert joy_calls == []
        plain = svc.create_dataset(LOCAL_USER, 'Z', 'zchar_z', train_type='zimage')
        _kept(svc, plain)
        svc.caption_images(LOCAL_USER, plain.id)
        assert joy_calls, 'a non-Anima Auto pass did not try JoyCaption'
