"""API 1.9: bounded local render discovery for image restoration products."""


def gpu_vram_gb():
    from app.capabilities import gpu_vram_gb as operation
    return operation()


def resolve_comfyui_base(path):
    from app.capabilities import resolve_comfyui_base as operation
    return operation(path)


def fetch_object_info_classes():
    from app.utils.comfyui import fetch_object_info_classes as operation
    return operation()


def fetch_object_info_model_files():
    from app.utils.comfyui import fetch_object_info_model_files as operation
    return operation()


def fetch_object_info_enums(timeout=None):
    """API 1.23: inspect the loaded native sampler and model choices."""
    from app.utils.comfyui import fetch_object_info_enums as operation
    return operation(timeout=timeout)


def resolve_qwen21_restore():
    """Resolve local Qwen 2.1 restoration assets and shared Turbo settings."""
    from app.services.quick_set import resolve_qwen21_restore as operation
    return operation()


def visual_size_from_header(image):
    from app.services.image_encoding import visual_size_from_header as operation
    return operation(image)


def comfyui_reachable():
    from app.capabilities import probe_comfyui
    return bool(probe_comfyui().get('ok'))


__all__ = ['comfyui_reachable', 'fetch_object_info_classes', 'fetch_object_info_enums',
           'fetch_object_info_model_files',
           'gpu_vram_gb', 'resolve_comfyui_base', 'resolve_qwen21_restore',
           'visual_size_from_header']
