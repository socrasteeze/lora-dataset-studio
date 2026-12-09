"""Caption images with a cached Qwen3-VL snapshot using the JoyCaption protocol."""
from __future__ import annotations

import io
import json
import os
import sys
from pathlib import Path

from bank_image_guard import read_validated_bank_image
from infer_io import claim_result_stream
from joycaption_infer import DEFAULT_PROMPT, SYSTEM_PROMPT, _hub_dirs, _log

MODEL_ID = 'huihui-ai/Huihui-Qwen3-VL-8B-Instruct-abliterated'
_OUT = claim_result_stream(__name__)


def linearize_patch_embed(model):
    """Use a linear projection for Qwen3-VL's single-patch Conv3d."""
    try:
        patch_embed = model.model.visual.patch_embed
        proj = patch_embed.proj
    except AttributeError:
        return

    from torch import nn

    if (not isinstance(proj, nn.Conv3d) or proj.stride != proj.kernel_size
            or proj.padding != (0, 0, 0) or proj.dilation != (1, 1, 1) or proj.groups != 1):
        return

    class LinearPatchProjection(nn.Module):
        def __init__(self, weight, bias):
            super().__init__()
            self.weight = weight
            self.bias = bias

        def forward(self, patches):
            projected = nn.functional.linear(patches.flatten(1), self.weight.flatten(1), self.bias)
            return projected[:, :, None, None, None]

    patch_embed.proj = LinearPatchProjection(proj.weight, proj.bias).train(proj.training)


def cached_snapshot(hf_home=None):
    """Return a complete local snapshot without importing the model runtime."""
    for hub in _hub_dirs(hf_home):
        snapshots = Path(hub) / ('models--' + MODEL_ID.replace('/', '--')) / 'snapshots'
        try:
            entries = sorted(snapshots.iterdir())
        except OSError:
            continue
        for snap in entries:
            try:
                if not all((snap / name).is_file() for name in (
                        'config.json', 'preprocessor_config.json', 'video_preprocessor_config.json',
                        'chat_template.jinja', 'tokenizer.json', 'tokenizer_config.json')):
                    continue
                if (snap / 'model.safetensors').is_file():
                    return snap
                index = json.loads((snap / 'model.safetensors.index.json').read_text(encoding='utf-8'))
                shards = set(index['weight_map'].values())
                if shards and all((snap / shard).is_file() for shard in shards):
                    return snap
            except (OSError, ValueError, KeyError, TypeError, AttributeError):
                continue
    return None


def new_tokens(generated, input_ids):
    return generated[len(input_ids):]


def _emit(result):
    print(json.dumps(result), file=_OUT, flush=True)


def main():
    try:
        req = json.load(sys.stdin)
        images = [str(path) for path in (req.get('images') or [])]
        prompt = (req.get('prompt') or DEFAULT_PROMPT).strip()
        max_tokens = int(req.get('max_tokens') or 300)
        if not images:
            raise ValueError('no images')
    except (ValueError, TypeError, AttributeError) as exc:
        _emit({'captions': {}, 'errors': {'_input': str(exc)}})
        return 1

    captions, errors = {}, {}

    def fail(i, path, reason):
        errors[path] = reason
        _emit({'i': i, 'path': path, 'error': reason})
        _log(f'[joycaption] {i}/{len(images)} ERROR: {reason}')

    try:
        snapshot = cached_snapshot()
        if snapshot is None:
            raise RuntimeError('No complete Qwen3-VL snapshot in the local Hugging Face cache.')
        os.environ['HF_HUB_OFFLINE'] = '1'
        from PIL import Image
        import torch
        from transformers import AutoProcessor, Qwen3VLForConditionalGeneration

        _log('[joycaption] loading Qwen3-VL (bf16) from local cache')
        processor = AutoProcessor.from_pretrained(snapshot, local_files_only=True)
        model = Qwen3VLForConditionalGeneration.from_pretrained(
            snapshot, local_files_only=True, torch_dtype=torch.bfloat16,
            device_map='cuda:0').eval()
        linearize_patch_embed(model)
        messages = [
            {'role': 'system', 'content': [{'type': 'text', 'text': SYSTEM_PROMPT}]},
            {'role': 'user', 'content': [
                {'type': 'image'}, {'type': 'text', 'text': prompt}]},
        ]
        text = processor.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)
    except Exception as exc:  # noqa: BLE001 - report the load failure for every input
        reason = f'Qwen3-VL could not start: {type(exc).__name__}: {exc}'
        for i, path in enumerate(images, 1):
            fail(i, path, reason)
        _emit({'captions': captions, 'errors': errors})
        return 1

    _log(f'[joycaption] model loaded (Qwen3-VL), captioning {len(images)} image(s)')
    for i, path in enumerate(images, 1):
        try:
            payload = read_validated_bank_image(path)
            with Image.open(io.BytesIO(payload)) as opened:
                opened.thumbnail((1024, 1024), Image.Resampling.LANCZOS)
                image = opened.convert('RGB')
            inputs = processor(text=[text], images=[image], return_tensors='pt').to('cuda:0')
            with torch.inference_mode():
                generated = model.generate(**inputs, max_new_tokens=max_tokens, do_sample=False)
            caption = processor.decode(
                new_tokens(generated[0], inputs['input_ids'][0]),
                skip_special_tokens=True, clean_up_tokenization_spaces=False).strip()
            if not caption:
                raise ValueError('Qwen3-VL returned no caption.')
        except Exception as exc:  # noqa: BLE001 - continue with the next image
            fail(i, path, str(exc))
            continue
        captions[path] = caption
        _emit({'i': i, 'path': path, 'caption': caption})
        _log(f'[joycaption] {i}/{len(images)} ok ({len(caption)} chars)')

    _emit({'captions': captions, 'errors': errors})
    return 0


if __name__ == '__main__':
    sys.exit(main())
