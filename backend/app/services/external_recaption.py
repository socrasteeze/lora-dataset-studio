"""Recaption a folder LDS did not build, as Anima tags or Krea prose.

Write captions to a separate output folder and leave the source untouched.
Anima also writes a summary with the trigger, count tags and signature traits.
"""
from __future__ import annotations

import os
import re
from collections import Counter

_IMAGE_EXTS = ('.jpg', '.jpeg', '.png', '.webp')


def _norm(path: str) -> str:
    return os.path.normcase(os.path.realpath(path))


def _draft_tags(paths, *, signature_tags=(), ollama_model=None, progress=None) -> dict:
    """{path: raw tag line}, before identity and signature stripping. A known
    signature list also rides on the vision prompt as omit rules."""
    from .face_dataset_service import caption_paths
    from .face_variations import APPEARANCE_DEFAULTS, caption_prompt_for_anima, signature_omit_rule
    from .vision_ollama import anima_auto_vision_model
    return caption_paths(
        paths, prompt=caption_prompt_for_anima('booru', appearance=APPEARANCE_DEFAULTS)
        + signature_omit_rule(signature_tags),
        backend='ollama',
        ollama_model=ollama_model or anima_auto_vision_model(), progress=progress)


def _summary_name(output_dir, paths) -> str:
    """``<output folder name>.txt``, or ``<name>_shared.txt`` when an image has
    that stem, so the summary never replaces a real caption."""
    name = os.path.basename(os.path.normpath(output_dir)) or 'shared'
    stems = {os.path.normcase(os.path.splitext(os.path.basename(p))[0]) for p in paths}
    if os.path.normcase(name) in stems:
        name += '_shared'
    return name + '.txt'


def recaption_external_folder(source_dir, output_dir, trigger, *, format='anima',
                              signature_tags=None, ollama_model=None, progress=None) -> dict:
    """Caption every image directly inside ``source_dir`` into ``output_dir``.

    Anima uses the suggested traits when ``signature_tags`` is None. Krea uses
    explicit traits only. Both formats prefix the trigger once. Only Anima
    writes a summary, and only when at least one caption was written.
    """
    from .anima_booru import anima_character_tags, count_tags, normalize_anima_tag
    from .face_dataset_service import (
        caption_appearance_defaults, caption_paths, normalize_signature_tags,
    )
    from .face_variations import (
        APPEARANCE_DEFAULTS, clean_krea_character_caption, drop_identity_tags,
        drop_signature_sentences, drop_signature_tags, krea_character_caption_prompt,
        signature_omit_rule, suggest_signature_tags,
    )
    trigger = ' '.join(str(trigger or '').split())
    if not trigger:
        raise ValueError('Enter a trigger word.')
    if not source_dir or not os.path.isdir(source_dir):
        raise ValueError('The source folder does not exist.')
    if not output_dir:
        raise ValueError('Choose an output folder.')
    if _norm(output_dir) == _norm(source_dir):
        raise ValueError('The output folder must not be the source folder.')
    paths = sorted(
        os.path.join(source_dir, name) for name in os.listdir(source_dir)
        if name.lower().endswith(_IMAGE_EXTS)
        and os.path.isfile(os.path.join(source_dir, name)))
    if not paths:
        raise ValueError('The source folder has no images.')
    given = None if signature_tags is None else normalize_signature_tags(signature_tags)
    if format == 'krea':
        appearance = caption_appearance_defaults(None, 'krea')
        suggested = []
        chosen = given or []
        drafts = caption_paths(
            paths, prompt=krea_character_caption_prompt(appearance) + signature_omit_rule(chosen),
            backend='qwen3vl', progress=progress)
        trigger_prefix = re.compile(rf'^(?:{re.escape(trigger)}\s*[,;:]\s*)+', re.IGNORECASE)
    else:
        drafts = _draft_tags(paths, signature_tags=given or (), ollama_model=ollama_model,
                             progress=progress)
        suggested = suggest_signature_tags(list(drafts.values()))
        chosen = suggested if given is None else given
        trigger_tag = normalize_anima_tag(trigger)
    os.makedirs(output_dir, exist_ok=True)
    lines = []
    for path in paths:
        draft = drafts.get(path) or ''
        if format == 'krea':
            draft = trigger_prefix.sub('', draft.lstrip())
            caption = drop_signature_sentences(
                clean_krea_character_caption(draft, trigger, name='', appearance=appearance),
                chosen)
        else:
            tags = anima_character_tags(drop_signature_tags(
                drop_identity_tags(draft, keep_count_tags=True,
                                   appearance=APPEARANCE_DEFAULTS), chosen))
            caption = ', '.join(t for t in tags.split(', ') if t and t != trigger_tag)
        if not caption:
            continue
        stem = os.path.splitext(os.path.basename(path))[0]
        with open(os.path.join(output_dir, stem + '.txt'), 'w', encoding='utf-8') as fh:
            fh.write(f'{trigger}, {caption}\n')
        lines.append(caption)
    summary_file = summary = None
    if format == 'anima' and lines:
        usual = Counter(tuple(count_tags(line)) for line in lines).most_common(1)[0][0]
        shared = anima_character_tags(', '.join([*usual, *chosen]))
        summary = f'{trigger}, {shared}' if shared else trigger
        summary_file = os.path.join(output_dir, _summary_name(output_dir, paths))
        with open(summary_file, 'w', encoding='utf-8') as fh:
            fh.write(summary + '\n')
    return {'written': len(lines), 'skipped': len(paths) - len(lines),
            'output_dir': output_dir, 'suggested_signature_tags': suggested,
            'signature_tags': chosen, 'summary_file': summary_file, 'summary': summary}
