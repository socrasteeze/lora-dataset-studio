"""Stable pose IDs and QMA prompts for moving the viewpoint of a source image.

The Qwen-Image-2.1 QMA LoRA learns camera movement from pairs of viewpoints.
The 96 pose IDs are persisted with generated images and in the picker.
"""

TRIGGER = '<qma>'

# --- Azimuth: where the camera stands, around the subject ---------------------
# Zero degrees refers to the source image viewpoint.
AZIMUTHS = (
    {'id': 'front',       'degrees': 0,   'token': 'front view',                'label': 'Front'},
    {'id': 'front_right', 'degrees': 45,  'token': 'front-right quarter view',  'label': 'Front-right'},
    {'id': 'right',       'degrees': 90,  'token': 'right side view',           'label': 'Right side'},
    {'id': 'back_right',  'degrees': 135, 'token': 'back-right quarter view',   'label': 'Back-right'},
    {'id': 'back',        'degrees': 180, 'token': 'back view',                 'label': 'Back'},
    {'id': 'back_left',   'degrees': 225, 'token': 'back-left quarter view',    'label': 'Back-left'},
    {'id': 'left',        'degrees': 270, 'token': 'left side view',            'label': 'Left side'},
    {'id': 'front_left',  'degrees': 315, 'token': 'front-left quarter view',   'label': 'Front-left'},
)

# --- Elevation: how high the camera is ----------------------------------------
ELEVATIONS = (
    {'id': 'low',      'degrees': -30, 'token': 'low-angle shot',  'label': 'Low', 'hint': 'camera below, looking up'},
    {'id': 'eye',      'degrees': 0,   'token': 'eye-level shot',  'label': 'Eye level', 'hint': 'camera at subject height'},
    {'id': 'elevated', 'degrees': 30,  'token': 'elevated shot',   'label': 'Elevated', 'hint': 'camera slightly above'},
    {'id': 'high',     'degrees': 60,  'token': 'high-angle shot', 'label': 'High', 'hint': 'camera high, looking down'},
)

# --- Distance: how far the camera is ------------------------------------------
DISTANCES = (
    {'id': 'close',  'factor': 0.6, 'token': 'close-up',    'label': 'Close-up'},
    {'id': 'medium', 'factor': 1.0, 'token': 'medium shot', 'label': 'Medium'},
    {'id': 'wide',   'factor': 1.8, 'token': 'wide shot',   'label': 'Wide'},
)

POSE_COUNT = len(AZIMUTHS) * len(ELEVATIONS) * len(DISTANCES)   # 96

# The pose a bare picture is assumed to already be at. Two things read it: the
# picker opens with this ring lit as "you are here", and `is_reference_pose`
# below keeps the UI honest about a request that would re-render what you have.
REFERENCE_POSE = ('front', 'eye', 'medium')

# The only ceiling is the vocabulary itself: 96 distinct poses exist, and a
# request repeating one asked for one picture.
#
# There WAS an arbitrary 12 here, on the reasoning that a button which can spend
# twenty minutes of GPU should not do it quietly. The reasoning was half right
# and the remedy was wrong: eight sides at two distances is 16 — an ordinary,
# obviously reasonable request — and the cap refused it. A limit that blocks the
# normal case to prevent a rare one is not a safeguard, it is a bug with a
# justification. What the button actually owed was to say what it will cost, not
# to decide it: the picker states the view count and the minutes BEFORE the
# click, loudly past LONG_RUN_SECONDS, and every queued view is cancellable one
# by one from the system queue.
MAX_VIEWS_PER_RUN = POSE_COUNT

_BY_ID = {
    'azimuth': {a['id']: a for a in AZIMUTHS},
    'elevation': {e['id']: e for e in ELEVATIONS},
    'distance': {d['id']: d for d in DISTANCES},
}

# Refusals, worded as the surface should say them (the frontend mirrors these in
# utils/cameraAngles.js so a picture explains itself BEFORE the click).
NO_VIEWS_PICKED = 'pick at least one camera position'
# Only reachable from a malformed request: after de-duplication a selection
# cannot exceed the number of poses that exist.
TOO_MANY_VIEWS = f'there are only {POSE_COUNT} camera positions'
UNKNOWN_POSE = 'that camera position does not exist'
SOURCE_GONE = 'that image is no longer in the library'
SOURCE_FILE_GONE = 'that image file is no longer on disk'
SOURCE_NOT_DONE = 'this image is still rendering'
ALREADY_DERIVED = 'a camera view cannot itself be re-shot from another angle'


def pose_id(azimuth, elevation, distance):
    """The stable id of one pose. Stored on the produced row."""
    return f'{azimuth}/{elevation}/{distance}'


def parse_pose(value):
    """`'right/low/medium'` -> `('right', 'low', 'medium')`, or None.

    Returns None rather than raising for ANY malformed input: this parses
    values that arrive from a request body and from old database rows, and the
    caller's job is to refuse with UNKNOWN_POSE, not to crash on a typo.
    """
    if not isinstance(value, str):
        return None
    parts = value.split('/')
    if len(parts) != 3:
        return None
    az, el, di = (p.strip() for p in parts)
    if (az not in _BY_ID['azimuth'] or el not in _BY_ID['elevation']
            or di not in _BY_ID['distance']):
        return None
    return (az, el, di)


def is_reference_pose(pose):
    """True when this pose IS the picture's own viewpoint.

    Not refused — asking for it is the control that proves the lane works, and
    a user comparing engines wants it. The surface merely says what it is.
    """
    return parse_pose(pose) == REFERENCE_POSE if isinstance(pose, str) else tuple(pose) == REFERENCE_POSE


def pose_prompt(azimuth, elevation, distance):
    """The prompt for one pose, in the LoRA's published grammar.

    Raises ValueError on an unknown component — a silently-dropped token would
    produce a picture at some OTHER angle and store it under the name of the one
    that was asked for, which is worse than an error.
    """
    try:
        a = _BY_ID['azimuth'][azimuth]
        e = _BY_ID['elevation'][elevation]
        d = _BY_ID['distance'][distance]
    except KeyError:
        raise ValueError(UNKNOWN_POSE)
    return f"{TRIGGER} {a['token']} {e['token']} {d['token']}"


def pose_caption_phrase(pose):
    """The training-caption fragment for a pose — or None when it adds nothing.

    THE POINT: what a caption does not describe binds to the trigger word. A
    back view left uncaptioned teaches the LoRA that the character IS
    back-facing; describing the angle is what keeps it promptable. And the
    angle is the one thing the captioner cannot be trusted to see — measured on
    this repo's own probes, VLMs mis-describe viewpoints even when they are
    told — while WE know it exactly, because it was requested.

    Azimuth and elevation only, never the distance: framing is visible in the
    picture and the captioner already describes it; the camera position behind
    the picture is what it cannot know.

    None for the front/eye components (the reference pose is how ordinary
    photos already look — "seen from the front" on every image is noise, and a
    caption of pure noise would still block nothing).
    """
    parsed = parse_pose(pose) if isinstance(pose, str) else (
        tuple(pose) if pose else None)
    if parsed is None:
        return None
    az, el, _di = parsed
    parts = []
    if az != 'front':
        parts.append({
            'front_right': 'seen from the front-right',
            'right': 'seen from the right side',
            'back_right': 'seen from the back-right',
            'back': 'seen from behind',
            'back_left': 'seen from the back-left',
            'left': 'seen from the left side',
            'front_left': 'seen from the front-left',
        }[az])
    if el != 'eye':
        parts.append({
            'low': 'low camera angle',
            'elevated': 'slightly elevated camera angle',
            'high': 'high camera angle',
        }[el])
    return ', '.join(parts) or None


def pose_label(azimuth, elevation, distance):
    """What the tile says under the picture. Human, not the model's tokens."""
    a = _BY_ID['azimuth'].get(azimuth)
    e = _BY_ID['elevation'].get(elevation)
    d = _BY_ID['distance'].get(distance)
    if not (a and e and d):
        raise ValueError(UNKNOWN_POSE)
    return f"{a['label']} · {e['label']} · {d['label']}"


def catalog():
    """Everything the picker needs, in ONE payload.

    The frontend holds its own copy of the vocabulary (it has to — the dial is
    drawn from the degrees), and `test_camera_catalog_contract.py` reads both
    sides so the two cannot drift.
    """
    return {
        'trigger': TRIGGER,
        'azimuths': [dict(a) for a in AZIMUTHS],
        'elevations': [dict(e) for e in ELEVATIONS],
        'distances': [dict(d) for d in DISTANCES],
        'pose_count': POSE_COUNT,
        'max_views': MAX_VIEWS_PER_RUN,
        'reference_pose': pose_id(*REFERENCE_POSE),
    }


def normalize_requested(poses):
    """Validate a requested list of pose ids -> list of tuples, de-duplicated.

    Order is the caller's, minus repeats: a picker that sends the same pose
    twice asked for one picture, not two, and charging the GPU for the
    duplicate would be a bug the user cannot see.
    """
    if not isinstance(poses, (list, tuple)):
        raise ValueError(NO_VIEWS_PICKED)
    out, seen = [], set()
    for raw in poses:
        parsed = parse_pose(raw)
        if parsed is None:
            raise ValueError(UNKNOWN_POSE)
        if parsed in seen:
            continue
        seen.add(parsed)
        out.append(parsed)
    if not out:
        raise ValueError(NO_VIEWS_PICKED)
    if len(out) > MAX_VIEWS_PER_RUN:
        raise ValueError(TOO_MANY_VIEWS)
    return out
