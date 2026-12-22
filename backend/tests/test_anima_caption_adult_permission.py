import pytest

from app.services.anima_booru import anima_character_tags
from app.services.face_variations import (
    APPEARANCE_DEFAULTS, caption_has_identity_leak, caption_prompt_for_anima,
    drop_identity_sentences, drop_identity_tags,
)


@pytest.mark.parametrize('mode', ['booru', 'prose'])
def test_anima_authorizes_precise_visible_anatomy(mode):
    prompt = caption_prompt_for_anima(mode, appearance=APPEARANCE_DEFAULTS)
    assert 'ADULT (NSFW) image and describing it is authorized' in prompt
    assert 'visible nudity, exposed body parts and sexual content' in prompt
    assert 'Omit breast size' in prompt
    if mode == 'booru':
        assert 'standard Danbooru anatomical tags' in prompt
        assert 'pubic hair' in prompt


def test_anima_keeps_anatomy_without_ratings_or_identity():
    anatomy = ('nude, completely nude, topless, nipples, areolae, pussy, penis, anus, '
               'pubic hair, armpit hair, body hair, bare skin, skin contact')
    draft = (f'solo, {anatomy}, nsfw, explicit, highres, score_9, masterpiece, '
             'long hair, blonde hair, hair between eyes, ponytail, large breasts, pale skin')
    tags = drop_identity_tags(draft, appearance=APPEARANCE_DEFAULTS, keep_count_tags=True)
    assert anima_character_tags(tags) == 'solo, ' + anatomy


@pytest.mark.parametrize('sentence', [
    'The subject is nude, showing nipples and pubic hair.',
    'The subject lies on a bed with bare skin.',
    'Armpit hair and body hair are visible.',
    'There is skin contact.',
    'There is skin-to-skin contact.',
])
def test_anatomy_is_not_an_identity_leak(sentence):
    assert drop_identity_sentences(sentence, appearance=APPEARANCE_DEFAULTS) == sentence
    assert not caption_has_identity_leak(sentence, appearance=APPEARANCE_DEFAULTS)


@pytest.mark.parametrize('trait', [
    'long hair', 'blonde hair', 'hair between eyes', 'a ponytail', 'pale skin',
    'smooth skin', 'bare skin tone', 'skin texture',
])
def test_anatomy_does_not_hide_identity(trait):
    sentence = f'The subject has pubic hair and {trait}.'
    assert not drop_identity_sentences(sentence, appearance=APPEARANCE_DEFAULTS)
    assert caption_has_identity_leak(sentence, appearance=APPEARANCE_DEFAULTS)
