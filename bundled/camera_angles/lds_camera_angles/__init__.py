"""Register Camera angles, a local Qwen-Image-2.1 source-image workflow."""
from . import qwen_camera_helper as qch

__version__ = '1.2.0'

DOWNLOADS = {
    'camera_model': {
        'url': 'https://huggingface.co/Comfy-Org/Qwen-Image-2.1/resolve/main/diffusion_models/qwen_image_2.1_int8_convrot.safetensors',
        'dest': ('diffusion_models', 'qwen21', 'qwen_image_2.1_int8_convrot.safetensors'),
        'min_free_gb': 8, 'gated': False, 'min_bytes': 7256783064,
        'expected_bytes': 7256783064,
        'license_url': 'https://huggingface.co/Qwen/Qwen-Image-2.1/blob/main/LICENSE',
    },
    'camera_lora': {
        'url': 'https://huggingface.co/gribbliest/qwen-image-2.1-qma-camera-angles/resolve/main/qwen-image-2.1-qma-camera-angles.safetensors',
        'dest': ('loras', 'qwen21', 'qwen-image-2.1-qma-camera-angles.safetensors'),
        'min_free_gb': 1, 'gated': False, 'min_bytes': 318820224,
        'expected_bytes': 318820224,
        'license_url': 'https://huggingface.co/gribbliest/qwen-image-2.1-qma-camera-angles',
    },
}


def register(ctx):
    from .routes import bp
    from .views import with_camera_pose_phrase
    from . import studio

    ctx.app.extensions['camera_angles.context'] = ctx
    ctx.register_blueprint(bp, url_prefix='/api')     # the URLs the screens already call
    ctx.register_job_handler('is_camera_studio', studio.completed, presentation={
        'title': 'Camera view', 'surface': 'Camera angles', 'engine': 'Qwen-Image-2.1',
        'cancel_scope': 'job',
    })
    for key, spec in DOWNLOADS.items():
        ctx.register_model_download(key, **spec)
    # No integrity lane yet (`camera_invalid` is not a capability): named
    # anyway so the planner reads None today and the verdicts the day the
    # validator learns these files.
    ctx.register_install_group('camera', qch.CAMERA_REQUIRED,
                               missing_key='camera_missing', invalid_key='camera_invalid')
    ctx.register_probe('comfyui.camera_missing', qch.camera_missing_assets)
    ctx.register_probe('comfyui.camera_ready', qch.camera_ready)
    # The angle is the one fact the captioner cannot see: re-injected at every
    # stamp, so it survives every re-caption.
    ctx.register_hook('caption.stamp', lambda text, img: with_camera_pose_phrase(img, text))
    ctx.register_model_slot('camera_unet', folder_type='diffusion_models',
                            hint='ComfyUI’s Qwen-Image-2.1 diffusion model folders',
                            candidates=qch.qwen_unet_candidates)
