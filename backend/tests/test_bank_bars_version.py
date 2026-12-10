"""Rows measured by the old black-only border detector are re-measured by a
plain Scan (no full rescan), once, through the bars_version marker."""
from app.extensions import db
from app.models import BankImage
from test_bank_provenance import _rows, _scan, detailed, letterboxed
from test_image_bank import _mkbank


def test_plain_scan_re_measures_rows_from_the_old_detector(client, tmp_path, app):
    bank_id, _src = _mkbank(client, tmp_path, {'a.jpg': letterboxed(),
                                               'b.jpg': detailed(seed=11)})
    _scan(client, bank_id)
    with app.app_context():
        for row in BankImage.query.filter_by(bank_id=bank_id).all():
            row.bars_version = None       # what a build before this one left
            row.bars_ratio = 0.0
        db.session.commit()
    _scan(client, bank_id)                # plain scan, rescan off
    with app.app_context():
        rows = _rows(bank_id)
        assert rows['a.jpg'].bars_ratio > 0.2
        assert all(r.bars_version == 2 for r in rows.values())
    # ...and once re-measured, the rows leave the scan pool again.
    with app.app_context():
        from app.services import image_bank_service as banks
        todo = (BankImage.query.filter_by(bank_id=bank_id)
                .filter(banks._scan_todo_clause()).count())
        assert todo == 0
