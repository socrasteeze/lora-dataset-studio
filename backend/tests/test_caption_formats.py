"""Caption format selection and Krea text policies without live inference."""
import json
from types import SimpleNamespace

import pytest

from app.services import face_dataset_service as svc, face_variations as fv
from app.services.caption_formats import resolve_format


@pytest.mark.parametrize(('family', 'expected'), [
    ('sdxl', 'booru'), ('anima', 'booru'), ('krea', 'krea'), ('zimage', 'prose'),
    ('flux', 'prose'), ('flux2klein', 'prose'), ('qwenimage21', 'prose'),
    ('unknown', 'prose'), (None, 'prose'),
])
def test_family_defaults(family, expected):
    assert resolve_format(family) == expected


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
                       'sits on a bench in a blue jacket. The lighting is soft.')
    assert not fv.krea_has_identity_leak(cleaned)
    assert fv.caption_style(cleaned) == 'prose'


def test_krea_colour_cleanup_keeps_the_article_grammatical():
    assert fv.clean_krea_character_caption(
        'A person with an auburn ponytail wears glasses and a coat at a station.'
    ) == 'A person with a ponytail wears glasses and a coat at a station.'


@pytest.mark.parametrize('caption', [
    'A woman with long dark brown hair waves.',
    'A woman with a purple ponytail waves.',
    'A blonde woman waves.',
    'A woman waves. Her hair is purple.',
])
def test_krea_hair_colour_follows_hair_policy(caption):
    describe = {'hair': 'describe'}
    omit = {'hair': 'omit'}
    assert fv.clean_krea_character_caption(caption, appearance=describe) == caption
    assert not fv.krea_has_identity_leak(caption, appearance=describe)
    assert fv.clean_krea_character_caption(caption, appearance=omit) == 'A woman waves.'
    assert fv.krea_has_identity_leak(caption, appearance=omit)
    assert fv.krea_has_identity_leak(caption)


@pytest.mark.parametrize('draft', [
    'The ohwx subject sits on a bench.',
    'A person sits on a bench. The ohwx subject smiles.',
    'person, jacket, reading, bench',
    'person, jacket, reading, bench. A woman smiles.',
    'Eyes closed.',
    'Eyes closed. Mouth open.',
])
def test_krea_rejected_draft_stays_rejected(draft):
    ds = SimpleNamespace(train_type='krea', trigger_word='ohwx')
    _, clean = svc._dataset_caption_recipe(ds, {})
    assert svc._clean_caption_result(ds, draft, clean, 'krea') == ''


@pytest.mark.parametrize(('draft', 'expected'), [
    ('A person whose hair is brown sits on a bench.', 'A person whose hair is brown sits on a bench.'),
    ('A person with blue eyes sits on a bench.', 'A person with eyes sits on a bench.'),
    ('A person with lipstick sits on a bench.', 'A person with lipstick sits on a bench.'),
    ('A person sits on a bench in soft lighting.', 'A person sits on a bench in soft lighting.'),
])
def test_krea_recipe_preserves_usable_drafts(draft, expected):
    ds = SimpleNamespace(train_type='krea', trigger_word='ohwx')
    _, clean = svc._dataset_caption_recipe(ds, {})
    assert svc._clean_caption_result(ds, draft, clean, 'krea') == expected


@pytest.mark.parametrize(('draft', 'expected'), [
    ('A woman smiles', 'A woman smiles.'),
    ('A woman smiles. She wears glasses', 'A woman smiles. She wears glasses.'),
    ('A woman smiles. She wears glasses! The ohwx subject waves.',
     'A woman smiles. She wears glasses.'),
    ('A woman smiles! She wears glasses?', 'A woman smiles! She wears glasses.'),
    ('A woman wears orange, hair in a bun and glasses.',
     'A woman wears orange, hair in a bun and glasses.'),
    ('A woman is wearing orange, hair in a bun and glasses.',
     'A woman is wearing orange, hair in a bun and glasses.'),
    ('She lies with her dark eyes closed.', 'She lies with her eyes closed.'),
    ('A woman with pale skin stands by the window.', 'A woman stands by the window.'),
    ('A woman with pale skin and glasses stands by the window.',
     'A woman with glasses stands by the window.'),
    ('A woman smiles at the camera, with pale skin, and waves.',
     'A woman smiles at the camera and waves.'),
    ('Her hair is brown and tied up. A woman smiles.',
     'Her hair is tied up. A woman smiles.'),
    ('A woman with hair dyed brown and glasses smiles.', 'A woman with glasses smiles.'),
    ('A woman with a black updo smiles.', 'A woman with an updo smiles.'),
    ('With pale skin. A woman stands by the window.', 'A woman stands by the window.'),
    ('A woman stands by the window. Pale skin visible.', 'A woman stands by the window.'),
    ('A 25-year-old woman named OHWXABC smiles.', 'A woman smiles.'),
    ('An 18-year-old woman known as OHWXABC smiles.', 'A woman smiles.'),
    ('A brunette raises her eyebrows.', 'A woman raises her eyebrows.'),
    ('A blonde woman stands by the window.', 'A woman stands by the window.'),
])
def test_krea_character_caption_cleanup(draft, expected):
    assert fv.clean_krea_character_caption(draft, trigger='ohwx') == expected


@pytest.mark.parametrize('caption', [
    'A woman poses in a skin-tight black dress.',
    'A woman wears a blush pink blouse.',
    'She raises her eyebrows in a playful mood.',
    'She wears light pink lipstick with natural lighting from the left.',
    'She rests an elbow on a stone foundation.',
    'She wears a small ear piercing and closes her eyes.',
    'She has a mole, a tattoo and a scar on bare skin.',
])
def test_krea_preserves_description_without_badge(caption):
    assert fv.clean_krea_character_caption(caption) == caption
    assert not fv.krea_has_identity_leak(caption)


@pytest.mark.parametrize('caption', [
    'A woman with brown hair waves.',
    'Her hair is brown and tied up.',
    'She lies with her dark eyes closed.',
    'She poses with pale skin.',
    'She smiles under an overlay showing skin tone.',
    'A person named OHWXABC waves.',
    'A person known as OHWXABC waves.',
    'A 25-year-old woman waves.',
    'Her ethnicity is mentioned.',
    'A redhead waves at the camera.',
])
def test_krea_flags_identity_descriptions(caption):
    assert fv.krea_has_identity_leak(caption)


def test_krea_substitutes_dataset_name_and_name_parts():
    name = 'OHWXABC OHWXDEF'
    draft = 'OHWXABC OHWXDEF smiles at the camera. A person waves to OHWXDEF and OHWXABC.'
    assert fv.clean_krea_character_caption(draft, name=name) == (
        'The subject smiles at the camera. A person waves to the subject and the subject.')
    assert fv.krea_has_identity_leak(draft, name=name)
    assert fv.krea_has_identity_leak('A person waves to OHWXDEF.', name=name)


def test_krea_character_prompt_and_signature_cleanup():
    ds = SimpleNamespace(train_type='krea', kind='character')
    prompt, clean = svc._dataset_caption_recipe(ds, {'signature_tags': ['scar']})
    assert fv.KREA_CHARACTER_SENTENCE_RULE in prompt
    assert 'one or two complete sentences' in prompt
    assert prompt.endswith(fv.signature_omit_rule(['scar']))
    assert clean('A woman has a scar on her shoulder. She stands in natural lighting.') == (
        'She stands in natural lighting.')


@pytest.mark.parametrize('saved', [{}, {'appearance': {}}])
def test_krea_character_uses_default_appearance(saved):
    ds = SimpleNamespace(train_type='krea', kind='character')
    prompt, clean = svc._dataset_caption_recipe(ds, saved)
    assert 'Always state the specific hair colour' in prompt
    assert 'Describe any visible makeup' in prompt
    assert 'Only name clearly visible products.' in prompt
    assert 'Omit facial hair' in prompt
    assert 'wearing glasses, wearing sunglasses, or not wearing glasses' in prompt
    assert 'a woman or a person' in prompt
    assert clean('A woman with long dark brown hair tied up and glasses sits in a blue jacket.') == (
        'A woman with long dark brown hair tied up and glasses sits in a blue jacket.')


def test_krea_describe_hair_requests_colour_and_style():
    prompt = fv.krea_character_caption_prompt({'hair': 'describe'})
    assert 'specific hair colour' in prompt and 'not just dark or light' in prompt
    assert 'highlights, ombre or two-tone hair' in prompt
    assert 'roots from ends' in prompt
    assert 'length, texture (straight, wavy, curly) and arrangement' in prompt
    assert fv.KREA_CHARACTER_SENTENCE_RULE in prompt


@pytest.mark.parametrize('caption', [
    'A woman with dark brown hair with blonde highlights smiles.',
    'A person with hair tied in a bun smiles.',
    'Her long wavy ombre hair fades from brown roots to blonde ends.',
])
def test_krea_describe_keeps_hair_details(caption):
    assert fv.clean_krea_character_caption(caption, appearance={'hair': 'describe'}) == caption


@pytest.mark.parametrize('appearance', [{'hair': 'omit'}, {'makeup': 'describe'}])
def test_krea_saved_policy_keeps_hair_omit_in_prompt_and_cleaner(appearance):
    ds = SimpleNamespace(train_type='krea', kind='character', caption_options=json.dumps({
        'appearance': appearance,
    }))
    prompt, clean = svc._dataset_caption_recipe(ds, svc.caption_options(ds))
    assert 'Omit hairstyle, hair length, hair colour, and how hair falls.' in prompt
    assert 'Always state the specific hair colour' not in prompt
    assert clean('A woman with long dark brown hair waves.') == 'A woman waves.'


@pytest.mark.parametrize(('train_type', 'format_override', 'hair'), [
    ('flux', '', 'omit'),
    ('flux', 'krea', 'describe'),
    ('krea', 'prose', 'describe'),
])
def test_character_hair_default_follows_format_or_family(train_type, format_override, hair):
    ds = SimpleNamespace(train_type=train_type, kind='character', caption_options=json.dumps({
        'format': format_override,
    }))
    opts = svc.caption_options(ds)
    prompt, clean = svc._dataset_caption_recipe(ds, opts)
    expected_prompt = ('Always state the specific hair colour'
                       if format_override == 'krea' else fv.caption_prompt_for(
                           'prose', appearance={**fv.APPEARANCE_DEFAULTS, 'hair': hair}))
    assert expected_prompt in prompt
    draft = 'A woman has long dark brown hair. She waves.'
    cleaned = clean(draft)
    assert cleaned
    assert ('long dark brown hair' in cleaned) == (hair == 'describe')


def test_krea_character_prompt_omits_hair_colour_without_a_policy():
    assert 'Omit hairstyle, hair length, hair colour, and how hair falls.' in (
        fv.krea_character_caption_prompt(None))


def test_krea_character_uses_saved_appearance_in_prompt_and_cleaner():
    ds = SimpleNamespace(train_type='krea', kind='character')
    prompt, clean = svc._dataset_caption_recipe(ds, {'appearance': {
        'hair': 'describe', 'makeup': 'omit', 'facial_hair': 'describe', 'glasses': 'omit',
    }})
    assert 'Always state the specific hair colour' in prompt
    assert 'Omit eye colour, skin tone, face shape, age, ethnicity, names' in prompt
    assert 'Omit hairstyle' not in prompt
    assert 'Omit glasses and sunglasses' in prompt
    assert 'Omit makeup and nails.' in prompt
    assert 'beard, stubble, or a clean-shaven face' in prompt
    assert 'wearing glasses, wearing sunglasses, or not wearing glasses' not in prompt
    assert 'Describe any visible makeup' not in prompt
    assert clean(
        'A person with long dark brown hair tied up, wearing lipstick and glasses, sits in a coat.'
    ) == 'A person with long dark brown hair tied up sits in a coat.'
    assert clean('A person with stubble and sunglasses wears a coat.') == (
        'A person with stubble wears a coat.')


@pytest.mark.parametrize(('appearance', 'draft', 'expected'), [
    ({'hair': 'describe'}, 'An Asian woman named SAMPLE123 with long dark brown hair tied up '
     'wears a coat. A 24-year-old woman with pale skin sits by the window.',
     'A woman with long dark brown hair tied up wears a coat. A woman sits by the window.'),
    ({'hair': 'omit'}, 'A woman with bangs sits under soft light.',
     'A woman sits under soft light.'),
    ({'hair': 'omit'}, 'A woman with her hair tied into a bun sits on a bench.',
     'A woman sits on a bench.'),
    ({'hair': 'omit'}, 'A woman wears glasses. Her hair falls around her shoulders.',
     'A woman wears glasses.'),
    ({'hair': 'omit'}, 'A woman with long hair. She waves.',
     'She waves.'),
    ({'hair': 'omit'}, 'A woman with hair down sits and reads in soft light.',
     'A woman sits and reads in soft light.'),
    ({'glasses': 'omit'}, 'A woman wearing glasses and a blue coat sits at a station.',
     'A woman wearing a blue coat sits at a station.'),
    ({'glasses': 'omit'}, 'A woman is not wearing glasses and sits at a station.',
     'A woman sits at a station.'),
    ({'glasses': 'omit'}, "A woman isn't wearing glasses and sits at a station.",
     'A woman sits at a station.'),
    ({'glasses': 'omit'}, 'She wears sunglasses under soft light.',
     'She is under soft light.'),
    ({'glasses': 'omit'}, 'She is wearing glasses while reading on a bench.',
     'She is reading on a bench.'),
    ({'makeup': 'omit'}, 'A woman with red lipstick and painted nails poses in a blue coat.',
     'A woman poses in a blue coat.'),
    ({'makeup': 'omit'}, 'A woman wears lipstick, a blue coat, and jeans at a station.',
     'A woman wears a blue coat, and jeans at a station.'),
    ({'makeup': 'omit'}, 'A woman wears a blush pink blouse and rests on a stone foundation.',
     'A woman wears a blush pink blouse and rests on a stone foundation.'),
    ({'facial_hair': 'omit'}, 'A clean-shaven man in a red jacket reads on a bench.',
     'A man in a red jacket reads on a bench.'),
    ({'facial_hair': 'omit'}, 'A man with a full beard sits in a black coat.',
     'A man sits in a black coat.'),
])
def test_krea_appearance_cleanup_preserves_the_scene(appearance, draft, expected):
    assert fv.clean_krea_character_caption(draft, appearance=appearance) == expected
    assert not fv.krea_has_identity_leak(expected, appearance=appearance)


@pytest.mark.parametrize(('family', 'caption'), [
    ('hair', 'A person with a ponytail poses in a skin-tight dress.'),
    ('makeup', 'A person wearing mascara poses in a blush pink blouse.'),
    ('facial_hair', 'A person with a beard poses in a jacket.'),
    ('glasses', 'A person wearing sunglasses poses on a bench.'),
])
def test_krea_leak_detector_watches_only_omitted_families(family, caption):
    assert fv.krea_has_identity_leak(caption, appearance={family: 'omit'})
    assert not fv.krea_has_identity_leak(caption, appearance={family: 'describe'})
    assert not fv.krea_has_identity_leak(caption)


def test_krea_leak_detector_keeps_its_locked_rules_with_appearance():
    appearance = {'hair': 'describe'}
    assert fv.krea_has_identity_leak('A woman with blue eyes waves.', appearance=appearance)
    assert fv.krea_has_identity_leak('A woman with pale skin waves.', appearance=appearance)
    assert fv.krea_has_identity_leak('A 24-year-old woman waves.', appearance=appearance)
    assert fv.krea_has_identity_leak('An Asian woman waves.', appearance=appearance)
    assert fv.krea_has_identity_leak('A woman named SAMPLE123 waves.', appearance=appearance)
    assert fv.krea_has_identity_leak('FIXTURE123 waves.', name='FIXTURE123', appearance=appearance)
    assert not fv.krea_has_identity_leak(
        'A woman with long hair wears a blush pink blouse. Her sleeves expose bare skin.',
        appearance=appearance)


def test_krea_short_caption_uses_the_saved_appearance_policy():
    ds = SimpleNamespace(train_type='krea', kind='character', caption_options=json.dumps({
        'appearance': {'hair': 'describe', 'glasses': 'omit'},
    }))
    draft = 'A person with long brown hair and glasses reads on a bench.'
    assert svc._scrub_short_like_long(ds, draft, 'krea') == (
        'A person with long brown hair reads on a bench.')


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
