import json, os
import pytest


UNSAFE_SECRET_CHARS = [
    pytest.param('\r', id='cr'),
    pytest.param('\n', id='lf'),
    pytest.param('\x00', id='nul'),
    pytest.param('\x0b', id='vertical-tab'),
    pytest.param('\x0c', id='form-feed'),
    pytest.param('\x1c', id='file-separator'),
    pytest.param('\x1d', id='group-separator'),
    pytest.param('\x1e', id='record-separator'),
    pytest.param('\x85', id='next-line'),
    pytest.param('\u2028', id='unicode-line-separator'),
    pytest.param('\u2029', id='unicode-paragraph-separator'),
    pytest.param('\t', id='other-control'),
    pytest.param('\u200b', id='unicode-format'),
]

def _fresh(monkeypatch, tmp_path):
    monkeypatch.setenv('LDS_DATA_DIR', str(tmp_path / 'data'))
    monkeypatch.setenv('LDS_CONFIG', str(tmp_path / 'config.json'))
    monkeypatch.setenv('LDS_ENV', str(tmp_path / '.env'))
    import app.config as config
    # Reset test state without replacing functions already imported by the SDK.
    monkeypatch.setattr(config, 'ENV_PATH', tmp_path / '.env')
    monkeypatch.setattr(config, '_cache', None)
    return config

def test_defaults_when_no_file(tmp_path, monkeypatch):
    config = _fresh(monkeypatch, tmp_path)
    assert config.get('server.port') == 5050
    assert config.get('engines.default') == 'klein'
    assert config.is_configured() is False

def test_the_launch_browser_tab_defaults_to_on(tmp_path, monkeypatch):
    """run.py gates the auto-open on this. It must read True when absent, so an
    existing config.json written before the setting shipped keeps opening a tab
    — an upgrade must not silently change how the app launches."""
    config = _fresh(monkeypatch, tmp_path)
    assert config.get('server.auto_open_browser') is True
    # And it survives a save that touches a DIFFERENT server key: the toggle
    # lives in the same section as the port, so a shallow merge there would
    # have wiped it.
    config.save_config({'server': {'port': 8080}})
    assert config.get('server.port') == 8080
    assert config.get('server.auto_open_browser') is True
    # Turning it off persists as a real False, not a dropped key.
    config.save_config({'server': {'auto_open_browser': False}})
    assert config.get('server.auto_open_browser') is False
    on_disk = json.loads((tmp_path / 'config.json').read_text(encoding='utf-8'))
    assert on_disk['server']['auto_open_browser'] is False

def test_save_and_reload_deep_merge(tmp_path, monkeypatch):
    config = _fresh(monkeypatch, tmp_path)
    config.save_config({'comfyui': {'api_url': 'http://10.0.0.2:8188'}})
    assert config.get('comfyui.api_url') == 'http://10.0.0.2:8188'
    assert config.get('server.port') == 5050          # untouched default survives
    assert config.is_configured() is True
    on_disk = json.loads((tmp_path / 'config.json').read_text(encoding='utf-8'))
    assert on_disk['comfyui']['api_url'] == 'http://10.0.0.2:8188'

def test_comfyui_dir_derivation(tmp_path, monkeypatch):
    config = _fresh(monkeypatch, tmp_path)
    assert config.comfyui_dir('loras') is None        # unconfigured
    base = tmp_path / 'Comfy'
    (base / 'models' / 'loras').mkdir(parents=True)
    config.save_config({'comfyui': {'base_dir': str(base)}})
    assert config.comfyui_dir('loras') == base / 'models' / 'loras'
    assert config.comfyui_dir('output') == base / 'output'

def test_aitoolkit_hf_home_without_dir(tmp_path, monkeypatch):
    config = _fresh(monkeypatch, tmp_path)
    cache = tmp_path / 'cache'
    config.save_config({'aitoolkit': {'dir': '', 'hf_home': f'  {cache}  '}})

    assert config.aitoolkit_path('hf_home') == cache


def test_aitoolkit_hf_home_derived_from_dir(tmp_path, monkeypatch):
    config = _fresh(monkeypatch, tmp_path)
    root = tmp_path / 'toolkit'
    config.save_config({'aitoolkit': {'dir': str(root), 'hf_home': '  '}})

    assert config.aitoolkit_path('hf_home') == root / 'hf-cache' / 'huggingface'


def test_aitoolkit_hf_home_unconfigured(tmp_path, monkeypatch):
    config = _fresh(monkeypatch, tmp_path)
    monkeypatch.delenv('LDS_PROFILE_ID', raising=False)
    config.save_config({'aitoolkit': {'dir': '', 'hf_home': ''}})

    assert config.aitoolkit_path('hf_home') is None


@pytest.mark.parametrize(('default_cache', 'named_cache', 'expected'), [
    pytest.param('shared-cache', '', 'shared-cache', id='default-explicit'),
    pytest.param('', '', 'toolkit/hf-cache/huggingface', id='default-derived'),
    pytest.param('shared-cache', 'named-cache', 'named-cache', id='named-explicit'),
])
def test_aitoolkit_hf_home_named_profile(tmp_path, monkeypatch, default_cache, named_cache, expected):
    config = _fresh(monkeypatch, tmp_path)
    default_config = tmp_path / 'default' / 'config.json'
    default_config.parent.mkdir()
    default_aitoolkit = {'dir': str(tmp_path / 'toolkit')}
    if default_cache:
        default_aitoolkit['hf_home'] = f'  {tmp_path / default_cache}  '
    default_config.write_text(json.dumps({'aitoolkit': default_aitoolkit}), encoding='utf-8')
    (tmp_path / 'profiles.json').write_text(json.dumps({'profiles': [
        {'id': 'named', 'paths': {'LDS_CONFIG': str(tmp_path / 'config.json')}},
        {'id': 'default', 'paths': {'LDS_CONFIG': str(default_config)}},
    ]}), encoding='utf-8')
    monkeypatch.setenv('LDS_PROFILES_HOME', str(tmp_path))
    monkeypatch.setenv('LDS_PROFILE_ID', 'named')
    config.save_config({'aitoolkit': {
        'dir': '',
        'hf_home': str(tmp_path / named_cache) if named_cache else '',
    }})

    assert config.aitoolkit_path('hf_home') == tmp_path / expected


def test_saved_secret_beats_a_stale_inherited_copy(tmp_path, monkeypatch):
    """start.bat's supervisor relaunches the server with the environment it
    started with. A secret replaced in Settings since then must come from .env,
    not from that stale copy; other variables keep the environment's precedence."""
    config = _fresh(monkeypatch, tmp_path)
    (tmp_path / '.env').write_text("HF_TOKEN='hf_new'\nLDS_PORT='6000'\n",
                                   encoding='utf-8')
    env = {'HF_TOKEN': 'hf_stale', 'LDS_PORT': '5050', 'VAST_API_KEY': 'kept'}
    assert config._prefer_env_file_secrets(tmp_path / '.env', env) == ['HF_TOKEN']
    assert env == {'HF_TOKEN': 'hf_new', 'LDS_PORT': '5050', 'VAST_API_KEY': 'kept'}
    assert config._prefer_env_file_secrets(tmp_path / 'missing.env', env) == []


def test_secrets_roundtrip(tmp_path, monkeypatch):
    config = _fresh(monkeypatch, tmp_path)
    monkeypatch.delenv('VAST_API_KEY', raising=False)
    assert config.secret('VAST_API_KEY') is None
    config.set_secrets({'VAST_API_KEY': 'sk-test-123'})
    assert config.secret('VAST_API_KEY') == 'sk-test-123'
    env_text = (config.ENV_PATH).read_text(encoding='utf-8')
    assert 'sk-test-123' in env_text


def test_secret_printable_characters_roundtrip_exactly(tmp_path, monkeypatch):
    config = _fresh(monkeypatch, tmp_path)
    value = "sk printable # = ' \\\\ ü"

    config.set_secrets({'HF_TOKEN': value})

    monkeypatch.delenv('HF_TOKEN', raising=False)
    from dotenv import load_dotenv
    load_dotenv(config.ENV_PATH, override=True)
    assert config.secret('HF_TOKEN') == value


@pytest.mark.parametrize('separator', UNSAFE_SECRET_CHARS)
def test_set_secrets_rejects_controls_without_mutating_file_or_environment(
        tmp_path, monkeypatch, separator):
    config = _fresh(monkeypatch, tmp_path)
    config.ENV_PATH.write_bytes(b"CIVITAI_API_KEY='old-value'\n")
    before = config.ENV_PATH.read_bytes()
    monkeypatch.setenv('HF_TOKEN', 'runtime-before')
    monkeypatch.delenv('FLASK_DEBUG', raising=False)

    with pytest.raises(ValueError, match='single line'):
        config.set_secrets({
            'HF_TOKEN': f'new-value{separator}FLASK_DEBUG=1',
        })

    assert config.ENV_PATH.read_bytes() == before
    assert config.secret('HF_TOKEN') == 'runtime-before'
    assert 'FLASK_DEBUG' not in os.environ


@pytest.mark.parametrize('separator', [
    pytest.param('\x0b', id='vertical-tab'),
    pytest.param('\u2028', id='unicode-line-separator'),
])
def test_set_secrets_refuses_to_normalize_poisoned_existing_env(
        tmp_path, monkeypatch, separator):
    config = _fresh(monkeypatch, tmp_path)
    poisoned = f'HF_TOKEN=old{separator}FLASK_DEBUG=1\n'.encode('utf-8')
    config.ENV_PATH.write_bytes(poisoned)
    monkeypatch.delenv('CIVITAI_API_KEY', raising=False)
    monkeypatch.delenv('FLASK_DEBUG', raising=False)

    with pytest.raises(ValueError, match='existing .env'):
        config.set_secrets({'CIVITAI_API_KEY': 'safe-value'})

    assert config.ENV_PATH.read_bytes() == poisoned
    assert 'CIVITAI_API_KEY' not in os.environ
    assert 'FLASK_DEBUG' not in os.environ

def test_secret_strips_trailing_whitespace(tmp_path, monkeypatch):
    """A pasted key with a trailing newline/space must not corrupt the Bearer header."""
    config = _fresh(monkeypatch, tmp_path)
    monkeypatch.setenv('VAST_API_KEY', 'sk-test-123\n')
    assert config.secret('VAST_API_KEY') == 'sk-test-123'
    monkeypatch.setenv('VAST_API_KEY', '  sk-test-456  ')
    assert config.secret('VAST_API_KEY') == 'sk-test-456'

def test_local_user_constant(tmp_path, monkeypatch):
    config = _fresh(monkeypatch, tmp_path)
    assert config.LOCAL_USER == 'local'

def test_load_config_returns_defensive_copy(tmp_path, monkeypatch):
    config = _fresh(monkeypatch, tmp_path)
    cfg = config.load_config()
    cfg['server']['port'] = 9999          # caller mutation must not corrupt the cache
    assert config.get('server.port') == 5050


def test_legacy_krea_default_pair_migrates_on_read_and_persists_on_next_save(tmp_path, monkeypatch):
    path = tmp_path / 'config.json'
    path.write_text(json.dumps({'krea': {'grounding_px': 1024, 'ref_boost': 4.0}}),
                    encoding='utf-8')
    config = _fresh(monkeypatch, tmp_path)

    # Reads do not rewrite user configuration, but the corrected profile applies
    # immediately to generation on an upgraded install.
    assert config.get('krea.grounding_px') == 768
    assert config.get('krea.ref_boost') == 3.0
    assert config.get('krea.steps') == 11
    untouched = json.loads(path.read_text(encoding='utf-8'))
    assert untouched['krea'] == {'grounding_px': 1024, 'ref_boost': 4.0}

    # Its next ordinary Settings save records the one-time migration too.
    config.save_config({'server': {'port': 5051}})
    saved = json.loads(path.read_text(encoding='utf-8'))['krea']
    assert saved['grounding_px'] == 768
    assert saved['ref_boost'] == 3.0
    assert saved['steps'] == 11
    assert saved['calibration_version'] == config.KREA_CALIBRATION_VERSION


def test_previous_krea_default_profile_migrates_but_a_v2_custom_profile_survives(
        tmp_path, monkeypatch):
    path = tmp_path / 'config.json'
    path.write_text(json.dumps({'krea': {
        'calibration_version': 2, 'grounding_px': 512, 'ref_boost': 1.0, 'steps': 10,
    }}), encoding='utf-8')
    config = _fresh(monkeypatch, tmp_path)
    assert config.get('krea.grounding_px') == 768
    assert config.get('krea.ref_boost') == 3.0
    assert config.get('krea.steps') == 11

    path.write_text(json.dumps({'krea': {
        'calibration_version': 2, 'grounding_px': 512, 'ref_boost': 0.5, 'steps': 8,
    }}), encoding='utf-8')
    config = _fresh(monkeypatch, tmp_path)
    assert config.get('krea.grounding_px') == 512
    assert config.get('krea.ref_boost') == 0.5
    assert config.get('krea.steps') == 8

    path.write_text(json.dumps({'krea': {
        'calibration_version': 2, 'grounding_px': 1024, 'ref_boost': 4.0, 'steps': 10,
    }}), encoding='utf-8')
    config = _fresh(monkeypatch, tmp_path)
    assert config.get('krea.grounding_px') == 1024
    assert config.get('krea.ref_boost') == 4.0
    assert config.get('krea.steps') == 10


def test_a_custom_legacy_krea_calibration_is_not_rewritten(tmp_path, monkeypatch):
    path = tmp_path / 'config.json'
    path.write_text(json.dumps({'krea': {'grounding_px': 768, 'ref_boost': 4.0}}),
                    encoding='utf-8')
    config = _fresh(monkeypatch, tmp_path)
    assert config.get('krea.grounding_px') == 768
    assert config.get('krea.ref_boost') == 4.0

    # An explicit post-update choice, even the old 1024 value, receives a marker
    # and is never mistaken for the historical untouched pair on a later reload.
    config.save_config({'krea': {'grounding_px': 1024}})
    config = _fresh(monkeypatch, tmp_path)
    assert config.get('krea.grounding_px') == 1024
    assert config.get('krea.ref_boost') == 4.0
    saved = json.loads(path.read_text(encoding='utf-8'))['krea']
    assert saved['calibration_version'] == config.KREA_CALIBRATION_VERSION


def test_a_legacy_krea_pair_with_custom_steps_is_not_rewritten(tmp_path, monkeypatch):
    path = tmp_path / 'config.json'
    path.write_text(json.dumps({'krea': {
        'grounding_px': 1024, 'ref_boost': 4.0, 'steps': 20,
    }}), encoding='utf-8')
    config = _fresh(monkeypatch, tmp_path)
    assert config.get('krea.grounding_px') == 1024
    assert config.get('krea.ref_boost') == 4.0
    assert config.get('krea.steps') == 20


def test_v3_krea_default_profile_migrates_but_a_v3_custom_profile_survives(
        tmp_path, monkeypatch):
    """An untouched v3 profile (512 / 0.25 / 8) follows the current defaults.

    v3 matched neither earlier calibrated pair (v1 = 1024/4.0, v2 = 512/1.0).
    The rewrite copies DEFAULTS, so it lands on the current profile rather than
    on the v4 triple it skipped. A dial the user moved is left alone.
    """
    path = tmp_path / 'config.json'
    path.write_text(json.dumps({'krea': {
        'calibration_version': 3, 'grounding_px': 512, 'ref_boost': 0.25, 'steps': 8,
    }}), encoding='utf-8')
    config = _fresh(monkeypatch, tmp_path)
    assert config.get('krea.grounding_px') == 768
    assert config.get('krea.ref_boost') == 3.0
    assert config.get('krea.steps') == 11

    # One dial moved by hand = a profile the user owns. Untouched, in full.
    path.write_text(json.dumps({'krea': {
        'calibration_version': 3, 'grounding_px': 512, 'ref_boost': 2.0, 'steps': 8,
    }}), encoding='utf-8')
    config = _fresh(monkeypatch, tmp_path)
    assert config.get('krea.grounding_px') == 512
    assert config.get('krea.ref_boost') == 2.0
    assert config.get('krea.steps') == 8


def test_v4_krea_default_profile_migrates_but_a_custom_profile_survives(
        tmp_path, monkeypatch):
    """v4 shipped 1024 / 4.0 / 12. That exact stored triple moves to v5.

    v5 keeps grounding at 1024 and changes the pull to 2.0 and the steps to 8.
    One dial off that triple is a choice and is left alone, including a steps
    value that happens to equal the new default.
    """
    path = tmp_path / 'config.json'
    path.write_text(json.dumps({'krea': {
        'calibration_version': 4, 'grounding_px': 1024, 'ref_boost': 4.0, 'steps': 12,
    }}), encoding='utf-8')
    config = _fresh(monkeypatch, tmp_path)
    assert config.get('krea.grounding_px') == 768
    assert config.get('krea.ref_boost') == 3.0
    assert config.get('krea.steps') == 11
    untouched = json.loads(path.read_text(encoding='utf-8'))['krea']
    assert untouched['ref_boost'] == 4.0
    assert untouched['steps'] == 12

    path.write_text(json.dumps({'krea': {
        'calibration_version': 4, 'grounding_px': 1024, 'ref_boost': 3.0, 'steps': 12,
    }}), encoding='utf-8')
    config = _fresh(monkeypatch, tmp_path)
    assert config.get('krea.grounding_px') == 1024
    assert config.get('krea.ref_boost') == 3.0
    assert config.get('krea.steps') == 12

    path.write_text(json.dumps({'krea': {
        'calibration_version': 4, 'grounding_px': 768, 'ref_boost': 4.0, 'steps': 12,
    }}), encoding='utf-8')
    config = _fresh(monkeypatch, tmp_path)
    assert config.get('krea.grounding_px') == 768
    assert config.get('krea.ref_boost') == 4.0
    assert config.get('krea.steps') == 12

    path.write_text(json.dumps({'krea': {
        'calibration_version': 4, 'grounding_px': 1024, 'ref_boost': 4.0, 'steps': 8,
    }}), encoding='utf-8')
    config = _fresh(monkeypatch, tmp_path)
    assert config.get('krea.grounding_px') == 1024
    assert config.get('krea.ref_boost') == 4.0
    assert config.get('krea.steps') == 8


def test_a_fresh_install_gets_the_current_krea_profile(tmp_path, monkeypatch):
    """No config.json at all: what a brand-new install actually generates with."""
    config = _fresh(monkeypatch, tmp_path)
    assert config.get('krea.base_model') == ''
    assert config.get('krea.grounding_px') == 768
    assert config.get('krea.ref_boost') == 3.0
    assert config.get('krea.steps') == 11
    assert config.get('krea.identity_lora') == 'krea/krea2_identity_edit_v2.safetensors'
    assert config.get('krea.identity_lora_strength') == 1.0
    assert config.get('krea.calibration_version') == 6


def test_krea_v5_preserves_custom_pull():
    from app import config
    stored = {'krea': dict(calibration_version=5, grounding_px=1024, ref_boost=1.25, steps=8)}
    result = config._migrate_krea_pose_profile({'krea': dict(stored['krea'])}, stored)
    assert result['krea'] == dict(calibration_version=6, grounding_px=768, ref_boost=1.25, steps=11)
