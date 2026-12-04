"""Resolve compatible Qwen-Image-2.1 weights and queue one source-image edit."""

from __future__ import annotations
import logging
import os
import random
import uuid

from pathlib import Path

from lds_sdk import config as cfg
from lds_sdk import models as comfy_model_paths
from lds_sdk import comfy as comfy_fs
from lds_sdk.comfy import load_workflow as load_workflow_local, queue as queue_manager
from lds_sdk.models import (resolve_lora_path as _lora_abs,
                            normalize_ref as normalize_rel_model_name,
                            resolve_ref as resolve_model_ref)

logger = logging.getLogger(__name__)

# The graph ships with the plugin, next to its package.
WORKFLOW_CAMERA_PATH = Path(__file__).resolve().parents[1] / 'workflows' / 'qwen_camera_angles.json'

# Nodes the shipped graph MUST still contain. Checked before anything is staged
# or enqueued: a template edited into a different shape has to fail by name here
# rather than produce a job whose every tile dies in ComfyUI.
_REQUIRED_NODES = ('108', '109', '94', '93', '95', '41', '112', '106', '8', '113', '9')

CAMERA_TEXT_ENCODER_ACTION = 'studio_qwenimage21_text_encoder'
CAMERA_VAE_ACTION = 'studio_qwenimage21_vae'
CAMERA_REQUIRED = ('camera_model', 'camera_lora', CAMERA_TEXT_ENCODER_ACTION,
                   CAMERA_VAE_ACTION)

_MODEL_SUFFIXES = ('.safetensors', '.gguf', '.sft')
_UNET_TOKENS = ('qwen_image_2.1', 'qwen-image-2.1')
_OLD_UNET_TOKENS = ('qwen_image_edit', 'qwen-image-edit', 'qwenimageedit', '2509', '2511')
_OTHER_ENCODER_TOKENS = ('qwen_2.5_vl', 'qwen2.5_vl', 'qwen2_5_vl', 'qwen_3_8b',
                         'qwen3vl_4b', 'qwen3_vl_4b', 'qwen3-vl-4b')
_OTHER_VAE_TOKENS = ('qwen_image_vae', 'qwen-image-vae', 'qwen_image_1', 'krea_2')
_OTHER_LORA_TOKENS = (*_OLD_UNET_TOKENS, 'multiple-angles', 'multiple_angles',
                      'lightning')


class CameraModelsMissing(Exception):
    """Graph-critical Qwen assets are absent. Carries the Setup action keys, so
    the route can offer the very buttons that install them (same contract as
    KleinModelsMissing — the 409 the frontend already knows how to read)."""

    def __init__(self, missing):
        self.missing = list(missing)
        super().__init__('camera-angle models missing: ' + ', '.join(self.missing))


def _spec(action):
    from lds_sdk import setup as setup_installer
    return setup_installer.model_download_spec(action)


def _canonical(action):
    return _spec(action)['dest'][-1]


def _rel_dest(action):
    """The ComfyUI-relative name of a download's destination, subfolder included
    ('qwen/Qwen-...safetensors'). What a loader node wants."""
    return os.path.join(*_spec(action)['dest'][1:])


def _scan(comfy_type, canonical, tokens=(), rel_dest=None, *, alternatives=(), exclude=()):
    """Find the canonical file, then alternatives, then narrow filename matches.

    Token scans stop one level down to keep repeated readiness checks cheap in
    large LoRA trees. The loader can still use an explicitly pinned deeper file.
    """
    roots = list(comfy_model_paths.search_roots(comfy_type))
    preferred = (canonical, *alternatives)
    direct = (normalize_rel_model_name(rel_dest), canonical) if rel_dest else (canonical,)
    for name in direct:
        for root in roots:
            if os.path.isfile(os.path.join(root, name)):
                return name

    # Check immediate subfolders for exact names before accepting any token match.
    candidates = []
    for root in roots:
        try:
            names = sorted(os.listdir(root))
        except OSError:
            continue
        candidates.extend((root, n) for n in names)
        for sub in names:
            subdir = os.path.join(root, sub)
            if not os.path.isdir(subdir):
                continue
            try:
                candidates.extend((root, os.path.join(sub, n)) for n in sorted(os.listdir(subdir)))
            except OSError:
                continue
    for name in preferred:
        for root, rel in candidates:
            if os.path.basename(rel).casefold() == name.casefold() and os.path.isfile(os.path.join(root, rel)):
                return rel
    for root, rel in candidates:
        name = os.path.basename(rel).casefold()
        if (name.endswith(_MODEL_SUFFIXES) and any(t in name for t in tokens)
                and not any(t in name for t in exclude) and os.path.isfile(os.path.join(root, rel))):
            return rel
    return None


def _configured(comfy_type, cfg_key, exclude):
    """Return a usable pin. Stale and known incompatible pins fall back to discovery."""
    value = (cfg.get(cfg_key) or '').strip()
    if not value:
        return None
    rel, status = resolve_model_ref(comfy_type, value)
    if status == 'ok' and not any(t in rel.lower() for t in exclude):
        return rel
    logger.warning('%s: pinned file is %s in %s. Falling back to automatic selection.',
                   cfg_key, 'incompatible' if status == 'ok' else status, comfy_type)
    return None


def resolve_camera_unet():
    return (_configured('diffusion_models', 'camera.unet', _OLD_UNET_TOKENS)
            or _scan('diffusion_models', _canonical('camera_model'), _UNET_TOKENS,
                     rel_dest=_rel_dest('camera_model'), exclude=_OLD_UNET_TOKENS))


def qwen_unet_candidates():
    groups = {}
    for relative, _path in comfy_model_paths.list_models('diffusion_models'):
        folder, name = os.path.split(relative)
        lower = name.lower()
        if (lower.endswith(_MODEL_SUFFIXES)
                and any(t in lower for t in _UNET_TOKENS)
                and not any(t in lower for t in _OLD_UNET_TOKENS)):
            groups.setdefault(folder, []).append(name)
    return [(folder, sorted(names)) for folder, names in sorted(groups.items())]


def camera_default_unet():
    return _canonical('camera_model')


def resolve_camera_text_encoder():
    spec = _spec(CAMERA_TEXT_ENCODER_ACTION)
    return (_configured('text_encoders', 'camera.text_encoder', _OTHER_ENCODER_TOKENS)
            or _scan('text_encoders', spec['dest'][-1],
                     ('qwen3vl_8b', 'qwen3_vl_8b', 'qwen3-vl-8b'),
                     alternatives=spec['legacy_names'], exclude=_OTHER_ENCODER_TOKENS))


def resolve_camera_vae():
    return (_configured('vae', 'camera.vae', _OTHER_VAE_TOKENS)
            or _scan('vae', 'texture_fix_vae_for_qwen_image_2.1_bf16.safetensors')
            or _scan('vae', _canonical(CAMERA_VAE_ACTION)))


def resolve_camera_lora():
    found = (_configured('loras', 'camera.angles_lora', _OTHER_LORA_TOKENS)
             or _scan('loras', _canonical('camera_lora'), ('qma-camera', 'qma_camera'),
                      rel_dest=_rel_dest('camera_lora'), exclude=_OTHER_LORA_TOKENS))
    if found:
        return normalize_rel_model_name(found), _lora_abs(found)
    return normalize_rel_model_name(_rel_dest('camera_lora')), None


DISTILLED_UNET_TOKENS = ('rapid', 'lightning', 'turbo', 'aio', 'distill',
                         'hyper', 'lcm', '4step', '4-step', '8step', '8-step')


def unet_is_distilled(unet_ref):
    """Recognize few-step builds by filename, independent of their folder."""
    name = os.path.basename(str(unet_ref or '').replace('\\', '/')).lower()
    return any(t in name for t in DISTILLED_UNET_TOKENS)


def sampling_settings(unet_ref):
    return (8, 1.0) if unet_is_distilled(unet_ref) else (30, 3.0)


def camera_missing_assets():
    return _missing_assets(resolve_camera_unet(), resolve_camera_lora()[1],
                           resolve_camera_text_encoder(), resolve_camera_vae())


def _missing_assets(*resolved):
    return [action for action, asset in zip(CAMERA_REQUIRED, resolved) if not asset]


def camera_ready(missing=None):
    return not (camera_missing_assets() if missing is None else missing)


def _comfy_input_dir() -> str:
    d = cfg.comfyui_dir('input')
    if not d:
        raise RuntimeError('ComfyUI is not configured')
    return str(d)


def enqueue_camera_view(user_id, source_filename, source_path, pose_prompt,
                        extra_metadata=None, seed=None,
                        model_name='qwen_camera_angle', standalone_job_id=None):
    """Stage the source, point the graph at the installed weights, enqueue ONE
    view. Returns the app job_id.

    One view per job on purpose. A single job rendering eight poses would share
    a seed, a failure and a queue slot: one bad pose would take the other seven
    with it, and the gallery could not show the first result until the last one
    finished. The picker's "8 views" is therefore eight jobs, and the pictures
    arrive one by one.
    """
    if not source_path or not os.path.exists(source_path):
        raise ValueError(f'source image not found: {source_filename}')
    workflow = load_workflow_local(str(WORKFLOW_CAMERA_PATH))
    if not workflow:
        raise ValueError('failed to load the camera-angle workflow')
    for node in _REQUIRED_NODES:
        if node not in workflow:
            raise ValueError(
                f'workflow node {node} missing from qwen_camera_angles.json')

    unet_ref = resolve_camera_unet()
    te_ref = resolve_camera_text_encoder()
    vae_ref = resolve_camera_vae()
    angles_lora, lora_path = resolve_camera_lora()
    missing = _missing_assets(unet_ref, lora_path, te_ref, vae_ref)
    if not camera_ready(missing):
        raise CameraModelsMissing(missing)

    comfy_input_dir = comfy_fs.ensure_input_usable(_comfy_input_dir())
    uid = uuid.uuid4().hex[:8]
    stem = os.path.splitext(os.path.basename(str(source_filename)))[0] or 'source'
    staged_source = comfy_fs.stage_input_image(
        source_path, f'camera_source_{uid}_{stem}.png', comfy_input_dir)
    comfy_input = os.path.basename(staged_source)
    staged_inputs = [comfy_input]

    workflow['41']['inputs']['image'] = comfy_input
    workflow['112']['inputs']['prompt'] = pose_prompt
    workflow['108']['inputs']['unet_name'] = unet_ref
    workflow['93']['inputs']['clip_name'] = te_ref
    workflow['95']['inputs']['vae_name'] = vae_ref
    workflow['109']['inputs']['lora_name'] = angles_lora
    sampler = workflow['106']['inputs']
    sampler['seed'] = int(seed) if seed is not None else random.randint(0, 2 ** 64 - 1)
    sampler['steps'], sampler['cfg'] = sampling_settings(unet_ref)

    # Each job needs its own prefix because LDS moves the output out of ComfyUI.
    workflow['9']['inputs']['filename_prefix'] = f'{user_id}_CameraAngle_{uid}'

    job_id = standalone_job_id or str(uuid.uuid4())
    # Two stamps for one workflow, because the completion routes ON THIS NAME:
    # 'qwen_camera_angle' rides `is_lora_test` back to the gallery table, while
    # 'qwen_camera_dataset' is in DATASET_IMAGE_JOB_NAMES and lands as a
    # FaceDatasetImage. One name for both would strand one lane's results —
    # the exact bug test_dataset_job_harvest exists to catch.
    meta = {'model_name': model_name}
    if extra_metadata:
        meta.update(extra_metadata)
    meta['staged_inputs'] = staged_inputs
    if standalone_job_id:
        comfy_fs.add_plugin_job('camera_angles', 'is_camera_studio',
                                user_id=str(user_id), workflow_data=workflow,
                                prompt=pose_prompt, job_id=job_id, metadata=meta)
    else:
        queue_manager.add_job(job_type='image', user_id=str(user_id), workflow_data=workflow,
                              prompt=pose_prompt, job_id=job_id, metadata=meta)
    return job_id
