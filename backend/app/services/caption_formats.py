"""Training-family defaults for dataset caption formats."""

CAPTION_FORMATS = ('prose', 'booru', 'krea')
_FAMILY_DEFAULTS = {'sdxl': 'booru', 'anima': 'booru', 'krea': 'krea'}


def normalize_format(value) -> str:
    value = value.strip().lower() if isinstance(value, str) else ''
    return value if value in CAPTION_FORMATS else ''


def resolve_format(train_type, mode=None, override=None) -> str:
    family = (train_type or '').strip().lower()
    return normalize_format(mode) or normalize_format(override) or _FAMILY_DEFAULTS.get(
        family, 'prose')
