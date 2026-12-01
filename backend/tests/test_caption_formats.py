"""Caption format selection and Krea text policies without live inference."""
import json
from types import SimpleNamespace

import pytest

from app.services import face_dataset_service as svc, face_variations as fv
from app.services.caption_formats import resolve_format
from app.services.pixai_tagger import resolved_mode


@pytest.mark.parametrize(('family', 'expected'), [
    ('sdxl', 'booru'), ('anima', 'booru'), ('krea', 'krea'), ('zimage', 'prose'),
    ('flux', 'prose'), ('flux2klein', 'prose'), ('qwenimage21', 'prose'),
    ('unknown', 'prose'), (None, 'prose'),
])
def test_family_defaults(family, expected):
    assert resolve_format(family) == expected
    assert resolved_mode(family) == expected


def test_dataset_override_and_explicit_mode():
    ds = SimpleNamespace(train_type='krea', caption_options=None)
    assert svc.dataset_caption_format(ds) == 'krea'
    ds.train_type = 'sdxl'
    assert svc.dataset_caption_format(ds) == 'booru'
    ds.caption_options = json.dumps({'format': ' Prose '})
    assert svc.dataset_caption_format(ds) == 'prose'
    ds.train_type = 'anima'
    assert svc.dataset_caption_format(ds) == 'prose'
    assert svc.dataset_caption_format(ds, mode='krea') == 'krea'
    ds.caption_options = json.dumps({'format': ['invalid']})
    assert svc.caption_options(ds)['format'] == ''
    assert svc.dataset_caption_format(ds) == 'booru'


@pytest.mark.parametrize(('hair', 'expected'), [
    ('long dark brown hair tied up', 'long hair tied up'),
    ('red and black hair in a bun', 'hair in a bun'),
    ('purple ponytail', 'ponytail'),
    ('dark hair down', 'hair down'),
    ('black-and-white braids', 'braids'),
    ('brown, wavy hair', 'wavy hair'),
    ('hair down', 'hair down'),
    ('hair in a braid', 'hair in a braid'),
])
def test_krea_colour_cleanup_keeps_hairstyle(hair, expected):
    text = (f'Here is your caption: ohwx, a woman with {hair} and not wearing glasses '
            'sits on a bench in a blue jacket. The lighting is soft.')
    cleaned = fv.clean_krea_character_caption(text, trigger='ohwx')
    assert cleaned == (f'a woman with {expected} and not wearing glasses '
                       'sits on a bench in a blue jacket.')
    assert not fv.krea_has_identity_leak(cleaned)
    assert fv.caption_style(cleaned) == 'prose'


def test_krea_colour_cleanup_keeps_the_article_grammatical():
    assert fv.clean_krea_character_caption(
        'A person with an auburn ponytail wears glasses and a coat at a station.'
    ) == 'A person with a ponytail wears glasses and a coat at a station.'


@pytest.mark.parametrize('draft', [
    'A person whose hair is brown sits on a bench.',
    'A person with blue eyes sits on a bench.',
    'A person with lipstick sits on a bench.',
    'A person sits on a bench in soft lighting.',
    'The ohwx subject sits on a bench.',
    'person, jacket, reading, bench',
])
def test_krea_rejected_draft_stays_rejected(draft):
    ds = SimpleNamespace(train_type='krea', trigger_word='ohwx')
    _, clean = svc._dataset_caption_recipe(ds, {})
    assert svc._clean_caption_result(ds, draft, clean, 'krea') == ''


def test_krea_style_and_concept_keep_omission_rules():
    style = SimpleNamespace(train_type='krea', kind='style')
    prompt, clean = svc._dataset_caption_recipe(style, {})
    assert fv.KREA_SENTENCE_RULE in prompt
    assert clean('A photograph of a cat on a chair. It is indoors.') == 'A cat on a chair.'
    concept = SimpleNamespace(train_type='krea', kind='concept',
                              concept_desc='juggling', concept_terms=None)
    prompt, clean = svc._dataset_caption_recipe(concept, {})
    assert fv.KREA_SENTENCE_RULE in prompt and 'juggling' in prompt
    assert clean('A person juggling in a park.') == ''
    assert clean('A person wears a coat in a park. It is daytime.') == (
        'A person wears a coat in a park.')
