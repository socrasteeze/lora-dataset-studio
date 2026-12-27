"""Kaloscope 3.0 preview. Only the scoring worker loads the model."""
import hashlib
import io
import os
from pathlib import Path
import shutil
import tempfile
from urllib.request import urlopen

_URL = 'https://huggingface.co/heathcliff01/Kaloscope3.0-preview/resolve/main/best.pt'
_SHA256 = 'c370c49c7a7c1a68b2942b8b3aab080c25384a67c9d652d2005e15c8ab8860dd'


def _verify(path):
    if path.stat().st_size != 602927635:
        raise ValueError('Wrong Kaloscope checkpoint size')
    digest = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(block)
    if digest.hexdigest() != _SHA256:
        raise ValueError('Wrong Kaloscope checkpoint hash')


def _checkpoint(root):
    base = Path(root) if root else Path(__file__).resolve().parents[2] / 'data' / 'models'
    folder = base.resolve() / 'kaloscope-3.0'
    if folder.drive.lower() == 'c:':
        raise ValueError('Kaloscope requires a non-system model directory')
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / 'best.pt'
    if path.exists():
        _verify(path)
    else:
        with tempfile.TemporaryDirectory(dir=folder) as tmp:
            part = Path(tmp) / 'best.pt'
            with urlopen(_URL, timeout=60) as response, part.open('wb') as out:
                shutil.copyfileobj(response, out, 1024 * 1024)
            _verify(part)
            os.replace(part, path)
    return path


def _backbone(state):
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
            ('blocks.', 'model.layer.'), ('attn.proj', 'attention.o_proj'),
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
    import torch
    from torch import nn
    from torchvision import transforms
    from transformers import DINOv3ViTConfig, DINOv3ViTModel
    from PIL import Image, ImageOps

    state = torch.load(_checkpoint(root), map_location='cpu', weights_only=False)['model']
    model = DINOv3ViTModel(DINOv3ViTConfig(
        hidden_size=768, num_hidden_layers=12, num_attention_heads=12,
        intermediate_size=3072, patch_size=16, num_register_tokens=4,
        query_bias=True, key_bias=True, value_bias=True, proj_bias=True))
    model.load_state_dict(_backbone(state))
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
