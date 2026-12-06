"""Anima booru normalization: spaces, score tags, escaping, order, safety and counts."""
from types import SimpleNamespace

import pytest

from app.services.anima_booru import anima_character_tags, normalize_anima_tag
from app.services.face_variations import caption_has_identity_leak, drop_identity_tags


def test_underscores_become_spaces_except_score_tags():
    assert normalize_anima_tag('looking_at_viewer') == 'looking at viewer'
    assert normalize_anima_tag('best_quality') == 'best quality'
    assert normalize_anima_tag('score_9') == 'score_9'
    assert normalize_anima_tag('score_8_up') == 'score_8_up'
    assert normalize_anima_tag('SCORE_7_UP') == 'score_7_up'


def test_parentheses_are_escaped_once():
    assert normalize_anima_tag('tag_(variant)') == r'tag \(variant\)'
    assert normalize_anima_tag(r'tag_\(variant\)') == r'tag \(variant\)'
    assert normalize_anima_tag(r'already \(done\)') == r'already \(done\)'


def test_text_only_anima_cleanup_drops_provenance_and_keeps_visible_content():
    assert anima_character_tags(
        r'official_art, ai-generated, photoshop \(medium\), solo, 1girl, blue_dress') == (
            '1girl, solo, blue dress')


@pytest.mark.parametrize('tag', ['sidelocks', 'forelock', 'ahoge', 'grey_skin',
                               'blue_skin', 'colored_skin', 'shiny_skin',
                               'two-tone_skin', 'deep_skin', 'cracked_skin',
                               'patchwork_skin', 'metal_skin', 'gradient_skin',
                               'aqua_skin', 'silver_skin', 'darkened_skin',
                               'lightened_skin', 'striped_skin', 'gold_skin',
                               'split-color_skin', 'glowing_skin', 'light-skinned_palms'])
def test_locked_or_omitted_traits_do_not_survive_the_tag_cleaner(tag):
    assert drop_identity_tags('1girl, solo, ' + tag + ', blue_dress',
                              keep_count_tags=True) == '1girl, solo, blue_dress'


def test_hair_describe_is_preserved_while_skin_stays_locked():
    assert drop_identity_tags('sidelocks, blue_skin, hair_bow, looking_at_viewer',
                              appearance={'hair': 'describe'}) == (
                                  'sidelocks, hair_bow, looking_at_viewer')
    assert drop_identity_tags('sidelocks, hair_bow, skintight, looking_at_viewer',
                              appearance={'hair': 'omit'}) == (
                                  'hair_bow, skintight, looking_at_viewer')


def test_badge_detects_the_same_hair_family_without_a_custom_policy():
    assert caption_has_identity_leak('1girl, solo, sidelocks, blue dress')
    assert not caption_has_identity_leak('1girl, solo, sidelocks, blue dress',
                                         appearance={'hair': 'describe'})


def test_anima_empty_cleanup_never_restores_a_rejected_draft():
    from app.services import face_dataset_service as service
    assert service._clean_caption_result(SimpleNamespace(train_type='anima'),
                                         'blue eyes', lambda _text: '') == ''
    assert service._clean_caption_result(SimpleNamespace(train_type='sdxl'),
                                         'draft', lambda _text: '') == 'draft'
