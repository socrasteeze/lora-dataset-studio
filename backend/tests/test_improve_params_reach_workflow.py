"""Proof that the "Upscale & improve" settings actually reach ComfyUI.

The knobs were exposed in Settings, but exposing a field proves nothing: the value
still has to survive the config read, the call site, and the workflow patch, and
land on the RIGHT node. This captures the exact workflow dict that would be sent
to ComfyUI at the queue_manager.add_job seam and checks each value on its node.

Node map of `improve skin.json`, verified against the shipped file:
  139 LoraLoaderModelOnly  -> strength_model : the enhancement LoRA (realistic detail)
  77  KSampler             -> steps in simple mode; Flux2Scheduler in flux2 mode
  174 ImageScaleToTotalPixels -> megapixels : the OUTPUT resolution
and lora_strength drives the consistency LoRA (klein.consistency_strength), which
anchors composition — it is NOT an identity LoRA.
"""
import json
import os
from unittest.mock import patch

import pytest
from PIL import Image


@pytest.fixture()
def captured(app, tmp_path):
    """Run an improve enqueue and hand back the workflow that would be submitted."""
    def run(enhancement_lora_installed=True, enqueue_overrides=None, **config):
        from app import config as cfg
        from app.services import klein_edit_helper as keh
        seen = {}

        src = tmp_path / 'src.png'
        Image.new('RGB', (1, 1), (10, 20, 30)).save(src, format='PNG')
        comfy_in = tmp_path / 'comfy_input'
        comfy_in.mkdir(exist_ok=True)
        # Node 139 carries klein/realistic.safetensors, which ships with NEITHER the
        # app nor the Klein install — enqueue_klein_edit bypasses the node when the
        # file is absent. Whether it is there decides if the strength does anything
        # at all, so the fixture makes that explicit instead of incidental.
        comfy = tmp_path / 'comfy'
        loras = comfy / 'models' / 'loras' / 'klein'
        loras.mkdir(parents=True, exist_ok=True)
        (loras / 'Flux2-Klein-9B-consistency-V2.safetensors').write_bytes(b'0')
        target = loras / 'realistic.safetensors'
        if enhancement_lora_installed:
            target.write_bytes(b'0')
        elif target.exists():
            target.unlink()
        cfg.save_config({'comfyui': {'base_dir': str(comfy)}})

        if config:
            cfg.save_config({'klein': config})
        with patch.object(keh.queue_manager, 'add_job',
                          side_effect=lambda **kw: seen.update(kw)), \
             patch.object(keh, '_comfy_input_dir', return_value=str(comfy_in)), \
             patch.object(keh, 'resolve_klein_unet', return_value='unet.safetensors'), \
             patch.object(keh, 'resolve_klein_vae', return_value='vae.safetensors'), \
             patch.object(keh, 'resolve_klein_text_encoder', return_value='te.safetensors'), \
             patch.object(keh, 'klein_missing_assets', return_value=[]), \
             patch.object(keh.random, 'randint', return_value=123):
            from app.services import face_dataset_service as fds
            if enqueue_overrides is None:
                fds._enqueue_improve(
                    'klein', user_id='local', source=None, source_path=str(src),
                    prompt='improve', label='', dataset=None, extra_metadata={})
            else:
                profile = fds._improve_enqueue_profile()
                profile.update(enqueue_overrides)
                keh.enqueue_klein_edit(
                    user_id='local', source_filename='src.png', source_path=str(src),
                    edit_prompt='improve', **profile)
        return seen['workflow_data']
    with app.app_context():
        yield run


def test_default_improve_values(captured):
    w = captured()
    assert w[w['77']['inputs']['sigmas'][0]]['inputs']['steps'] == 4
    assert w['139']['inputs']['strength_model'] == 0.0     # enhancement LoRA off
    assert w['174']['inputs']['megapixels'] == 2.0         # the historical 2 MP


@pytest.mark.plugins('image_upscale')
def test_every_knob_lands_on_its_own_node(captured):
    w = captured(improve_scheduler='flux2', improve_base_lora_strength=0.75,
                 improve_steps=9, improve_megapixels=4)
    assert w['139']['inputs']['strength_model'] == 0.75
    assert w['174']['inputs']['megapixels'] == 4.0
    assert w['77']['class_type'] == 'SamplerCustomAdvanced'
    inputs = w['77']['inputs']
    assert set(inputs) == {'noise', 'guider', 'sampler', 'sigmas', 'latent_image'}
    assert inputs['latent_image'] == ['91', 0]
    assert w['8']['inputs']['samples'] == ['77', 0]
    for name, class_type, expected in (
        ('noise', 'RandomNoise', {'noise_seed': 123}),
        ('guider', 'CFGGuider', {'model': ['139', 0], 'positive': ['92', 0],
                                'negative': ['110', 0], 'cfg': 1}),
        ('sampler', 'KSamplerSelect', {'sampler_name': 'euler'}),
        ('sigmas', 'Flux2Scheduler', {'steps': 9, 'width': ['119', 0], 'height': ['120', 0]}),
    ):
        node_id, slot = inputs[name]
        assert node_id.isdigit()
        assert slot == 0
        assert w[node_id]['class_type'] == class_type
        assert w[node_id]['inputs'] == expected
        assert w[node_id]['_meta']['title']


def test_flux2_guider_uses_final_reference_and_model_links(captured, tmp_path):
    refs = [tmp_path / 'ref-1.png', tmp_path / 'ref-2.png']
    for path in refs:
        Image.new('RGB', (1, 1)).save(path)
    w = captured(enhancement_lora_installed=False,
                 enqueue_overrides={'extra_ref_paths': refs})
    guider = w[w['77']['inputs']['guider'][0]]['inputs']
    assert guider['positive'] == ['ds_ref2_latent', 0]
    assert w['ds_ref2_latent']['inputs']['conditioning'] == ['ds_ref1_latent', 0]
    assert w['ds_ref1_latent']['inputs']['conditioning'] == ['92', 0]
    assert guider['negative'] == ['110', 0]
    model_id, slot = guider['model']
    assert slot == 0
    assert w[model_id]['class_type'] == 'LoraLoaderModelOnly'
    assert w[model_id]['inputs']['model'] == ['114', 0]
    assert '139' not in w


@pytest.mark.parametrize('scheduler', [None, 'simple'])
def test_legacy_scheduler_keeps_ksampler(captured, scheduler):
    w = captured(enqueue_overrides={'scheduler': scheduler})
    assert w['77']['class_type'] == 'KSampler'
    assert w['77']['inputs']['scheduler'] == 'simple'
    assert w['77']['inputs']['model'] == ['102', 0]
    assert w['8']['inputs']['samples'] == ['77', 0]


@pytest.mark.plugins('image_upscale')
def test_improve_scheduler_config_defaults_and_fallback(app, client, captured):
    from app import config as cfg
    from app.services import face_dataset_service as fds
    from lds_image_upscale import klein_improve

    with app.app_context():
        assert fds._improve_enqueue_profile()['scheduler'] == 'flux2'
        for invalid in ('invalid', None, []):
            cfg.save_config({'klein': {'improve_scheduler': invalid}})
            assert fds._improve_enqueue_profile()['scheduler'] == 'flux2'
            assert klein_improve.profile()['scheduler'] == 'flux2'

        response = client.put('/api/settings?plugin=image_upscale', json={
            'config': {'klein': {'improve_scheduler': 'simple'}},
        })
        assert response.status_code == 200
        assert fds._improve_enqueue_profile()['scheduler'] == 'simple'
        assert captured()['77']['inputs']['scheduler'] == 'simple'


def test_output_size_is_what_makes_it_an_upscale(captured):
    """Node 174 rescales the source to a pixel budget BEFORE sampling, so it is the
    result's resolution. Hardcoded at 2 MP until now, which made "Upscale" produce
    the same size whatever you asked for."""
    assert captured(improve_megapixels=1)['174']['inputs']['megapixels'] == 1.0
    assert captured(improve_megapixels=6)['174']['inputs']['megapixels'] == 6.0


def test_the_consistency_lora_is_clamped_where_the_helper_clamps_it(captured):
    """It drives klein.consistency_strength, which enqueue_klein_edit caps at 1.5.
    Offering more in Settings would be a value the engine silently pulls back."""
    from app.services import face_dataset_service as fds
    from app import config as cfg
    cfg.save_config({'klein': {'improve_consistency_strength': 99}})
    assert fds._improve_float('improve_consistency_strength', 1.0, 1.5) == 1.5


def test_a_broken_config_still_submits_a_valid_workflow(captured):
    """A hand-edited config must degrade the pass, never break the enqueue."""
    w = captured(improve_steps='nonsense', improve_megapixels=None,
                 improve_base_lora_strength=[])
    assert w[w['77']['inputs']['sigmas'][0]]['inputs']['steps'] == 4
    assert w['174']['inputs']['megapixels'] == 2.0
    assert w['139']['inputs']['strength_model'] == 0.0
    json.dumps(w)          # still serialisable, i.e. still submittable


def test_a_raised_strength_with_no_lora_file_is_an_ERROR_not_a_silent_skip(captured):
    """The behaviour this whole investigation was about. Bypassing a missing LoRA is
    right at strength 0 — the node would contribute nothing. But doing it while the
    user deliberately raised the strength is what made the setting look broken: the
    job ran, the result was unchanged, and nothing said why. It is now reported as a
    missing ASSET, which is also what triggers the auto-download."""
    from app.services.klein_edit_helper import KleinModelsMissing
    with pytest.raises(KleinModelsMissing) as err:
        captured(enhancement_lora_installed=False, improve_base_lora_strength=0.8)
    assert 'klein_enhancement_lora' in err.value.missing


@pytest.mark.parametrize('sep,expected', [
    ('/',  'klein/realistic.safetensors'),      # a Linux install (container)
    ('\\', 'klein\\realistic.safetensors'),     # a Windows install
])
def test_a_workflow_name_is_respelled_for_the_host_that_opens_it(sep, expected):
    """`improve skin.json` was exported from a Windows ComfyUI, so node 139 carries
    ``klein\\realistic.safetensors``. On a Linux install a backslash is a legal
    FILENAME character, not a separator: the probe asked for the single file
    ``klein\\realistic.safetensors`` inside models/loras, missed the one really in
    ``klein/``, and "Upscale & improve" answered "Klein needs klein_enhancement_lora,
    I've started downloading it" — over a file already on disk, forever (reported by
    @_nofaceman, Discord). Every OTHER model reference already went through this
    normalisation (resolve_model_ref, _resolve_lora_abs_path); node 139 was the one
    hole, which is exactly why that one file looked broken while all the others
    loaded. `sep` is injectable so the Linux contract is pinned from a Windows host
    and the reverse — the defect was invisible on the OS it was written on."""
    from app.services.klein_edit_helper import normalize_rel_model_name
    assert normalize_rel_model_name('klein\\realistic.safetensors', sep=sep) == expected
    assert normalize_rel_model_name('klein/realistic.safetensors', sep=sep) == expected


def test_the_installed_base_lora_survives_at_a_raised_strength(captured):
    """The case no test covered: file present AND strength raised. Only the two
    ABSENT-file cases were pinned, so a node 139 that silently stopped resolving
    could not fail any test. Also asserts the name handed to ComfyUI is spelled with
    the host separator — a LoraLoader validates against `folder_paths`, which lists
    with os.sep, so a foreign spelling fails validation even once the file is found."""
    w = captured(enhancement_lora_installed=True, improve_base_lora_strength=0.8)
    assert w['139']['inputs']['strength_model'] == 0.8
    assert w['139']['inputs']['lora_name'] == os.path.join('klein', 'realistic.safetensors')


def test_strength_zero_with_no_lora_file_stays_a_quiet_skip(captured):
    """Nothing is lost by not loading a LoRA nobody asked to apply, so this must NOT
    become an error — otherwise a stock install could no longer improve at all."""
    w = captured(enhancement_lora_installed=False, improve_base_lora_strength=0)
    assert '139' not in w
    assert w['174']['inputs']['megapixels'] == 2.0     # the pass still runs


@pytest.mark.parametrize('absolute', [False, True])
def test_picked_enhancement_lora_wins_over_the_default(captured, tmp_path, absolute):
    from app.services import klein_edit_helper as keh

    picked = tmp_path / 'comfy' / 'models' / 'loras' / 'klein' / 'custom.safetensors'
    picked.parent.mkdir(parents=True)
    picked.write_bytes(b'0')
    relative = os.path.join('klein', picked.name)
    workflow = captured(enhancement_lora=str(picked) if absolute else relative)
    assert workflow['139']['inputs']['lora_name'] == relative
    assert keh._klein_asset_paths()['klein_enhancement_lora'] == str(picked)
    assert 'klein_enhancement_lora' not in keh.klein_missing_assets()
    assert keh.klein_override_status()['enhancement_lora']['found'] is True
