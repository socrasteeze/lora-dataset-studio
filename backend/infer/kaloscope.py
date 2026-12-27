"""Kaloscope 3.0 preview. Only the scoring worker loads the model."""
import hashlib
import io
import os
from pathlib import Path

CHECKPOINT_DEST = ('kaloscope-3.0', 'best.pt')
CHECKPOINT_BYTES = 602927635
CHECKPOINT_SHA256 = 'c370c49c7a7c1a68b2942b8b3aab080c25384a67c9d652d2005e15c8ab8860dd'


class CheckpointError(ValueError):
    """A checkpoint problem with a short, path-free message."""


def checkpoint_path(root):
    base = Path(root) if root else Path(__file__).resolve().parents[2] / 'data' / 'models'
    path = base.resolve().joinpath(*CHECKPOINT_DEST)
    drive = path.resolve().drive.rsplit('\\', 1)[-1]
    system_drive = os.environ.get('SystemDrive') or 'C:'
    if drive.lower() == system_drive.lower():
        raise CheckpointError('Kaloscope needs a model folder off the system drive')
    return path


def verify_checkpoint(path):
    invalid = 'Kaloscope model is damaged, run Setup'
    try:
        if path.stat().st_size != CHECKPOINT_BYTES:
            raise CheckpointError(invalid)
        digest = hashlib.sha256()
        with path.open('rb') as stream:
            for block in iter(lambda: stream.read(1024 * 1024), b''):
                digest.update(block)
    except FileNotFoundError as exc:
        raise CheckpointError('Kaloscope model missing, run Setup') from exc
    except OSError as exc:
        raise CheckpointError('Kaloscope model cannot be read') from exc
    if digest.hexdigest() != CHECKPOINT_SHA256:
        raise CheckpointError(invalid)


def _backbone(state, target_keys):
    # Transformers 4 exposes layers directly. Transformers 5 nests them under model.
    layer_prefix = 'model.layer.'
    if 'layer.0.norm1.weight' in target_keys and 'model.layer.0.norm1.weight' not in target_keys:
        layer_prefix = 'layer.'
    weights = {}
    for key, value in state.items():
        if not key.startswith('backbone.') or key.endswith(('rope_embed.periods', 'bias_mask')):
            continue
        name = key.removeprefix('backbone.')
        if name == 'mask_token':
            value = value.reshape(1, 1, 768)
        if name in ('mask_token', 'cls_token'):
            name = 'embeddings.' + name
        for src, dest in (
            ('storage_tokens', 'embeddings.register_tokens'),
            ('patch_embed.proj', 'embeddings.patch_embeddings'),
            ('blocks.', layer_prefix), ('attn.proj', 'attention.o_proj'),
            ('ls1.gamma', 'layer_scale1.lambda1'), ('ls2.gamma', 'layer_scale2.lambda1'),
            ('mlp.fc1', 'mlp.up_proj'), ('mlp.fc2', 'mlp.down_proj'),
        ):
            name = name.replace(src, dest)
        if 'attn.qkv' in name:
            for proj, chunk in zip('qkv', value.chunk(3, dim=0)):
                weights[name.replace('attn.qkv', f'attention.{proj}_proj')] = chunk
        else:
            weights[name] = value
    return weights


def load(root):
    path = checkpoint_path(root)
    verify_checkpoint(path)

    import torch
    from torch import nn
    from torchvision import transforms
    from transformers import DINOv3ViTConfig, DINOv3ViTModel
    from PIL import Image, ImageOps

    state = torch.load(path, map_location='cpu', weights_only=False)['model']
    model = DINOv3ViTModel(DINOv3ViTConfig(
        hidden_size=768, num_hidden_layers=12, num_attention_heads=12,
        intermediate_size=3072, patch_size=16, num_register_tokens=4,
        query_bias=True, key_bias=True, value_bias=True, proj_bias=True))
    model.load_state_dict(_backbone(state, model.state_dict().keys()))
    projector = nn.Sequential(nn.Linear(1536, 1536), nn.GELU(), nn.Linear(1536, 256))
    projector.load_state_dict({k.removeprefix('projector.'): v for k, v in state.items()
                               if k.startswith('projector.')})
    device = 'cuda' if torch.cuda.is_available() else 'cpu'
    model.eval().to(device)
    projector.eval().to(device)
    transform = transforms.Compose([
        transforms.Resize(512), transforms.CenterCrop(512), transforms.ToTensor(),
        transforms.Normalize((.485, .456, .406), (.229, .224, .225)),
    ])

    def prepare(payload):
        with Image.open(io.BytesIO(payload)) as image:
            image = ImageOps.exif_transpose(image).convert('RGBA')
            white = Image.new('RGBA', image.size, 'white')
            return transform(Image.alpha_composite(white, image).convert('RGB'))

    @torch.inference_mode()
    def embed(payloads):
        batch = torch.stack([prepare(data) for data in payloads]).to(device)
        tokens = model(pixel_values=batch).last_hidden_state
        pooled = torch.cat((tokens[:, 0], tokens[:, 5:].mean(1)), dim=1)
        return nn.functional.normalize(projector(pooled), dim=1).cpu().numpy()

    return embed
