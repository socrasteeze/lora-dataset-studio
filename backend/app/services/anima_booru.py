"""Anima booru tag order and escaping."""
from __future__ import annotations

import re

_SCORE_RE = re.compile(r'^score_\d+(?:_up)?$', re.I)
_YEAR_RE = re.compile(r'^year \d{4}$')
_COUNT_RE = re.compile(
    r'^(?:solo|solo focus|multiple girls|multiple boys|no humans|'
    r'\d+\+?(?:girl|girls|boy|boys|other|others))$')

_QUALITY = frozenset({
    'masterpiece', 'best quality', 'high quality', 'normal quality',
    'low quality', 'worst quality',
})
_META = frozenset({
    'highres', 'absurdres', 'lowres', 'incredibly absurdres',
    'official art', 'ai-generated', 'ai generated', 'photoshop \\(medium\\)',
})
_SAFETY = frozenset({
    'safe', 'sensitive', 'nsfw', 'explicit', 'general', 'questionable',
})


def _escape_parens(text: str) -> str:
    """Escape ``(`` and ``)`` once. An already-escaped pair is left alone."""
    out = []
    i = 0
    while i < len(text):
        ch = text[i]
        if ch == '\\' and i + 1 < len(text) and text[i + 1] in '()':
            out.append(text[i:i + 2])
            i += 2
            continue
        if ch in '()':
            out.append('\\' + ch)
        else:
            out.append(ch)
        i += 1
    return ''.join(out)


def normalize_anima_tag(tag: str) -> str:
    """One booru tag in Anima form.

    ``score_9`` and ``score_8_up`` keep their underscores. Every other
    underscore becomes a space. Parentheses are escaped, and a backslash that
    is already there is not doubled.
    """
    raw = ' '.join((tag or '').split())
    if not raw:
        return ''
    compact = raw.replace(' ', '_')
    if _SCORE_RE.fullmatch(compact):
        return compact.lower()
    spaced = ' '.join(raw.replace('_', ' ').split())
    return _escape_parens(spaced.lower())


def anima_character_tags(caption: str) -> str:
    """A character tag line in final shape: count tags first, then the rest in
    their order. Quality, score, meta, year and rating tags are removed, and
    each tag is put in Anima form (see normalize_anima_tag). A lone 1girl, 1boy
    or 1other gains ``solo``: vision models drop it even when told to write it."""
    counts, rest = [], []
    for raw in (caption or '').replace('\n', ',').split(','):
        tag = normalize_anima_tag(raw.strip().rstrip('.'))
        if not tag or tag in counts or tag in rest:
            continue
        if (tag in _QUALITY or tag in _META or tag in _SAFETY
                or tag == 'newest' or _YEAR_RE.fullmatch(tag) or _SCORE_RE.fullmatch(tag)):
            continue
        (counts if _COUNT_RE.fullmatch(tag) else rest).append(tag)
    if len(counts) == 1 and counts[0] in ('1girl', '1boy', '1other'):
        counts.append('solo')
    # Subject counts precede solo/focus tags, regardless of confidence ordering.
    counts.sort(key=lambda tag: tag in ('solo', 'solo focus'))
    return ', '.join(counts + rest)


def count_tags(caption: str) -> list:
    """The count tags of a tag line (``1girl``, ``solo``, ``multiple boys``),
    in Anima form and in their order."""
    tags = (normalize_anima_tag(raw.strip()) for raw in (caption or '').split(','))
    return [tag for tag in tags if _COUNT_RE.fullmatch(tag)]
