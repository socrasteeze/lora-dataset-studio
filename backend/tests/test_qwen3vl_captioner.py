import io
import json
import sys
from types import SimpleNamespace
from unittest.mock import Mock

import pytest

from app import capabilities
from app.services import face_dataset_service, face_variations, joycaption
import qwen3vl_infer


@pytest.mark.parametrize(('backend', 'ready', 'expected'), [
    ('auto', True, 'qwen3vl'),
    ('auto', False, 'joycaption'),
    ('qwen3vl', True, 'qwen3vl'),
    ('qwen3vl', False, 'joycaption'),
    ('joycaption', True, 'joycaption'),
])
def test_first_engine(monkeypatch, backend, ready, expected):
    probe = Mock(return_value={'ok': ready})
    monkeypatch.setattr(joycaption, 'qwen3vl_availability', probe)
    assert joycaption.first_engine(backend) == expected
    if backend == 'joycaption':
        probe.assert_not_called()


def test_preview_validates_backend(monkeypatch):
    caption_paths = Mock(return_value={'image.png': 'A plain wall.'})
    monkeypatch.setattr(face_dataset_service, 'caption_paths', caption_paths)
    preview = face_dataset_service.preview_caption_path
    assert preview('image.png', backend='qwen3vl')['caption'] == 'A plain wall.'
    assert caption_paths.call_args.kwargs['backend'] == 'qwen3vl'
    with pytest.raises(ValueError, match='invalid captioning backend'):
        preview('image.png', backend='unknown')
    assert caption_paths.call_count == 1


def test_explicit_qwen3vl_unavailable_raises_without_fallback(monkeypatch, tmp_path):
    path = tmp_path / 'image.png'
    path.touch()
    monkeypatch.setattr(joycaption, 'qwen3vl_availability',
                        lambda: {'ok': False, 'detail': 'Snapshot missing.'})
    batch = Mock()
    monkeypatch.setattr(joycaption, 'caption_images_joycaption', batch)
    with pytest.raises(RuntimeError, match='Qwen3-VL backend is not available.*Snapshot missing'):
        face_dataset_service.caption_paths([str(path)], backend='qwen3vl')
    batch.assert_not_called()


def test_auto_streams_qwen3vl_origin(monkeypatch, tmp_path):
    path = tmp_path / 'image.png'
    path.touch()
    monkeypatch.setattr(joycaption, 'qwen3vl_availability', lambda: {'ok': True})

    def batch(paths, *, engine, on_caption, **kwargs):
        assert engine == 'qwen3vl'
        on_caption(paths[0], 'A plain wall.')
        return {paths[0]: 'A plain wall.'}

    monkeypatch.setattr(joycaption, 'caption_images_joycaption', batch)
    on_caption = Mock()
    outcome = {}
    assert face_dataset_service.caption_paths(
        [str(path)], backend='auto', on_caption=on_caption, outcome=outcome,
    ) == {str(path): 'A plain wall.'}
    on_caption.assert_called_once_with(str(path), 'A plain wall.', 'qwen3vl')
    assert outcome['first_choice'] == 'qwen3vl'


def test_generated_tokens_exclude_input():
    assert qwen3vl_infer.new_tokens([21, 32, 45, 56], [21, 32]) == [45, 56]


@pytest.mark.parametrize('bias', [True, False])
def test_linearize_patch_embed_matches_conv(bias):
    torch = pytest.importorskip('torch')
    patch_size = (2, 3, 3)
    proj = torch.nn.Conv3d(3, 5, patch_size, stride=patch_size, bias=bias).eval()
    patch_embed = SimpleNamespace(proj=proj)
    model = SimpleNamespace(model=SimpleNamespace(visual=SimpleNamespace(patch_embed=patch_embed)))
    patches = torch.randn(4, 3, *patch_size)

    qwen3vl_infer.linearize_patch_embed(model)

    assert patch_embed.proj is not proj
    result = patch_embed.proj(patches)
    assert result.shape == (4, 5, 1, 1, 1)
    torch.testing.assert_close(result, proj(patches), rtol=1e-5, atol=1e-6)


def test_linearize_patch_embed_skips_missing_path():
    model = SimpleNamespace()

    qwen3vl_infer.linearize_patch_embed(model)

    assert vars(model) == {}


def test_readiness_requires_all_cached_shards(monkeypatch, tmp_path):
    home = tmp_path / 'hf'
    monkeypatch.setattr(capabilities.cfg, 'aitoolkit_path', lambda _kind: home)
    monkeypatch.setattr(qwen3vl_infer, '_hub_dirs', lambda root=None: [home / 'hub'])
    snapshot = home / 'hub' / ('models--' + qwen3vl_infer.MODEL_ID.replace('/', '--')) / 'snapshots' / 'sample'
    snapshot.mkdir(parents=True)
    for name in ('config.json', 'preprocessor_config.json', 'video_preprocessor_config.json',
                 'chat_template.jinja', 'tokenizer.json', 'tokenizer_config.json'):
        (snapshot / name).touch()
    index = {'weight_map': {'weight': 'model-00001-of-00001.safetensors'}}
    (snapshot / 'model.safetensors.index.json').write_text(json.dumps(index), encoding='utf-8')
    assert not capabilities.probe_qwen3vl({'ok': True})['ok']
    (snapshot / 'model-00001-of-00001.safetensors').touch()
    assert capabilities.probe_qwen3vl({'ok': True})['ok']
    assert not capabilities.probe_qwen3vl({'ok': False})['ok']


def test_missing_snapshot_reports_each_image(monkeypatch, capsys):
    monkeypatch.setattr(qwen3vl_infer, 'cached_snapshot', lambda: None)
    monkeypatch.setattr(sys, 'stdin', io.StringIO('{"images":["a.png","b.png"]}'))
    assert qwen3vl_infer.main() == 1
    rows = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    assert [row['path'] for row in rows[:-1]] == ['a.png', 'b.png']
    assert rows[-1]['captions'] == {}
    assert all('local Hugging Face cache' in error for error in rows[-1]['errors'].values())


def test_krea_glasses_rule_requires_describe():
    rule = ('Always state glasses in one short clause: wearing glasses, wearing sunglasses, '
            'or not wearing glasses. Never skip it.')
    prompt = face_variations.krea_character_caption_prompt
    assert rule in prompt({'glasses': 'describe'})
    assert rule not in prompt({'glasses': 'omit'})
