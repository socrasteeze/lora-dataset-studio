from datetime import datetime

import pytest
from PIL import Image


def _create_bank(client, folder):
    folder.mkdir()
    (folder / 'empty').mkdir()
    Image.new('RGB', (16, 16)).save(folder / 'image.png')
    response = client.post('/api/bank/create', json={
        'name': 'Sample Bank', 'folder': str(folder), 'read_only': True,
    })
    assert response.status_code == 200
    assert response.get_json()['archived'] is False
    return response.get_json()['id']


def _archive(client, bank_id, value):
    return client.patch(f'/api/bank/{bank_id}/archived', json={'archived': value})


def _source_snapshot(root):
    return {
        path.relative_to(root): (path.stat().st_mtime_ns, None if path.is_dir() else path.read_bytes())
        for path in (root, *root.rglob('*'))
    }


def _bank_snapshot(app):
    from app.extensions import db
    from app.models import BankImage, ImageBank

    with app.app_context():
        banks = db.session.execute(db.select(ImageBank.__table__).order_by(ImageBank.id))
        fields = [{key: value for key, value in row.items() if key != 'archived'}
                  for row in banks.mappings()]
        images = db.session.execute(db.select(BankImage.__table__).order_by(BankImage.id))
        return fields, images.all()


def test_archive_round_trip_only_updates_the_flag(client, app, tmp_path, monkeypatch):
    from app.extensions import db
    from app.models import ImageBank
    from app.services import bank_jobs, image_bank_service as banks

    folder = tmp_path / 'source'
    bank_id = _create_bank(client, folder)
    other_id = _create_bank(client, tmp_path / 'other')
    with app.app_context():
        db.session.get(ImageBank, bank_id).updated_at = datetime(2000, 1, 1)
        db.session.commit()
    before_source = _source_snapshot(folder)
    before_rows = _bank_snapshot(app)

    with monkeypatch.context() as patch:
        patch.setattr(banks, '_source_protection_change', lambda *_: pytest.fail('source protection changed'))
        with bank_jobs.mutation_lease(bank_id, 'scan'):
            response = _archive(client, bank_id, True)
    assert response.status_code == 200
    assert response.get_json() == {'archived': True}

    for archived in (True, False):
        response = _archive(client, bank_id, archived)
        assert response.status_code == 200
        assert response.get_json() == {'archived': archived}
        for url in ('/api/banks', '/api/banks?view=cards'):
            rows = {row['id']: row for row in client.get(url).get_json()['banks']}
            assert rows[bank_id]['archived'] is archived
            assert rows[other_id]['archived'] is False
        for url in (f'/api/bank/{bank_id}?sync=0&runtime=0', f'/api/bank/{bank_id}/workspace'):
            assert client.get(url).get_json()['archived'] is archived
        assert _source_snapshot(folder) == before_source
        assert _bank_snapshot(app) == before_rows


@pytest.mark.parametrize('body', [None, [], {}, {'archived': None}, {'archived': 'false'},
                                 {'archived': 0}, {'archived': 1}, {'archived': []}])
def test_archive_requires_a_boolean(client, body):
    assert client.patch('/api/bank/1/archived', json=body).status_code == 400


def test_archive_rejects_unknown_or_unowned_banks(client, app):
    from app.extensions import db
    from app.models import ImageBank

    with app.app_context():
        bank = ImageBank(user_id='other', name='Sample Bank', source_path='unused')
        db.session.add(bank)
        db.session.commit()
        bank_id = bank.id

    assert _archive(client, bank_id, True).status_code == 404
    assert _archive(client, bank_id + 1, True).status_code == 404
    with app.app_context():
        assert db.session.get(ImageBank, bank_id).archived is False


def test_archive_migration_defaults_existing_banks_to_active(client, app, tmp_path):
    from sqlalchemy import text

    from app import _apply_additive_migrations
    from app.extensions import db

    bank_id = _create_bank(client, tmp_path / 'source')
    with app.app_context():
        db.session.execute(text('ALTER TABLE image_bank DROP COLUMN archived'))
        db.session.commit()
        _apply_additive_migrations()
        _apply_additive_migrations()
    assert client.get(f'/api/bank/{bank_id}/workspace').get_json()['archived'] is False


def test_group_actions_resolve_members_in_the_archive_filter(client, app, monkeypatch):
    from app.extensions import db
    from app.models import ImageBank
    from app.services import bank_jobs, bank_queue, image_bank_service as banks

    with app.app_context():
        rows = [ImageBank(name='Sample Bank', source_path=f'source-{index}', archived=archived)
                for index, archived in enumerate((False, True, False))]
        db.session.add_all(rows)
        db.session.commit()
        lead, archived_id, active_id = [row.id for row in rows]
        dataset_id = banks.create_dataset('local', 'Sample Dataset', 'sample').id

    monkeypatch.setattr(bank_queue, 'enqueue_many', lambda *_args, **_kwargs: {})
    response = client.post(f'/api/bank-group/{lead}/queue', json={'archived': False})
    assert response.status_code == 202
    assert response.get_json()['members'] == [lead, active_id]
    response = client.post(f'/api/bank-group/{lead}/queue', json={})
    assert response.get_json()['members'] == [lead, archived_id, active_id]

    queried = []
    original = banks._promotable_query

    def track_query(bank_id, dataset_id):
        queried.append(bank_id)
        return original(bank_id, dataset_id)

    monkeypatch.setattr(banks, '_promotable_query', track_query)
    with bank_jobs.mutation_lease(archived_id, 'scan'):
        response = client.post(f'/api/bank-group/{lead}/promote', json={
            'dataset_id': dataset_id, 'archived': False,
        })
    assert response.status_code == 400
    assert queried == [lead, active_id]
