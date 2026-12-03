"""Job configs follow the run's dataset and recipe identity."""
import os
from types import SimpleNamespace
from unittest.mock import patch
import pytest


def _ds(train_type, train_variant=None):
    # Minimal stub satisfying _run_name / _safe_trigger / _train_type / _base_tag
    # / _krea_is_raw (train_variant None → Krea defaults to Raw).
    return SimpleNamespace(id=1, user_id='local', trigger_word='AgentCTest',
                           train_type=train_type, train_base_model=None,
                           train_variant=train_variant)


@pytest.fixture()
def training(app, tmp_path):
    with app.app_context():
        from app import config as cfg
        aitk = tmp_path / 'aitoolkit'
        (aitk / 'config' / 'generated').mkdir(parents=True)
        cfg.save_config({'aitoolkit': {'dir': str(aitk)}})
        from app.services import lora_training as lt
        yield lt, str(aitk / 'config' / 'generated')


def test_write_job_config_is_run_name_scoped(training):
    lt, generated = training
    with patch('app.services.lora_training.build_job_config', return_value={'x': 1}):
        p_zimage = lt.write_job_config(_ds('zimage'), 'folderA')
        p_krea = lt.write_job_config(_ds('krea'), 'folderB')            # default -> Raw
        p_krea_turbo = lt.write_job_config(_ds('krea', 'turbo'), 'folderC')
    assert os.path.basename(p_zimage) == (
        'ulocal_AgentCTest_Z-Image-Turbo.json')
    assert os.path.basename(p_krea) == 'ulocal_AgentCTest_Krea-2-Raw.json'
    assert os.path.basename(p_krea_turbo) == 'ulocal_AgentCTest_Krea-2-Turbo.json'
    # Raw and Turbo Krea configs must not clobber each other (incompatible weights).
    assert os.path.isfile(p_zimage) and os.path.isfile(p_krea) and os.path.isfile(p_krea_turbo)


def test_purge_removes_all_family_configs_but_not_sibling_trigger(training):
    lt, generated = training
    with patch('app.services.lora_training.build_job_config', return_value={'x': 1}):
        p1 = lt.write_job_config(_ds('zimage'), 'folderA')
        p2 = lt.write_job_config(_ds('krea'), 'folderB')
    assert p1 != p2 and os.path.isfile(p1) and os.path.isfile(p2)
    sibling = os.path.join(generated, 'ulocal_AgentCTest2.json')  # different trigger
    with open(sibling, 'w', encoding='utf-8') as fh:
        fh.write('{}')
    lt.purge_training_artifacts(_ds('zimage'))
    assert not os.path.isfile(p1) and not os.path.isfile(p2)
    assert os.path.isfile(sibling)  # trigger-boundary guard: AgentCTest2 survives


def test_job_configs_and_purge_respect_shared_trigger(training):
    from app.services import face_dataset_service as fds

    lt, _ = training
    first = fds.create_dataset('local', 'First', 'shared')
    with patch('app.services.lora_training.build_job_config', return_value={'first': True}):
        first_path = lt.write_job_config(first, 'dataset-a')
    second = fds.create_dataset('local', 'Second', 'shared')
    with patch('app.services.lora_training.build_job_config', return_value={'second': True}):
        second_path = lt.write_job_config(second, 'dataset-b')
    assert first_path != second_path
    assert os.path.isfile(first_path)
    assert lt.purge_training_artifacts(second) == [second_path]
    assert os.path.isfile(first_path)
