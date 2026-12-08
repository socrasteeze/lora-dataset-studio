"""Full-size PNG storage and provenance for Bank promotion."""
import io
import random
from pathlib import Path

import pytest
from PIL import ExifTags, Image, ImageCms, ImageOps, PngImagePlugin

from test_bank_dataset_metadata_transfer import _seed_analysis_caches


def _pattern(seed, mode='RGB', size=(160, 96)):
    return Image.frombytes(mode, size, random.Random(seed).randbytes(
        size[0] * size[1] * Image.getmodebands(mode)))


def _assert_png(path, expected):
    assert path.suffix == '.png'
    with Image.open(path) as stored:
        assert stored.format == 'PNG'
        assert stored.size == expected.size
        assert stored.mode == expected.mode
        assert stored.tobytes() == expected.tobytes()


@pytest.mark.parametrize('group', [False, True], ids=['single', 'group'])
def test_promotion_stores_full_size_pngs(app, tmp_path, group):
    from app.config import save_config
    from app.extensions import db
    from app.models import BankImage, FaceDatasetImage
    from app.services import face_dataset_service as datasets
    from app.services import image_bank_service as banks

    with app.app_context():
        save_config({'dataset_import': {'encoding': 'standard', 'max_side': 64}})
        assert datasets.import_encode_policy()['max_side'] == 64
        assert not datasets.import_encode_policy()['preserve']
        formats = [('jpg', 'RGB'), ('webp', 'RGB'), ('png', 'RGBA'), ('bmp', 'RGB')]
        folders = [tmp_path / f'bank-{index}' for index in range(2 if group else 1)]
        paths = {}
        for index, folder in enumerate(folders):
            folder.mkdir()
            for seed, (suffix, mode) in enumerate(formats):
                if seed % len(folders) != index:
                    continue
                path = folder / f'image-{seed}.{suffix}'
                options = {'lossless': False, 'quality': 45} if suffix == 'webp' else {}
                _pattern(seed, mode).save(path, **options)
            bank, _ = banks.create_bank('local', 'Group A', str(folder))
            if index == 0:
                lead = bank.id
            for row in BankImage.query.filter_by(bank_id=bank.id):
                row.status = 'keep'
                row.caption = 'fixture caption'
                paths[row.id] = folder / row.relpath
            db.session.commit()

        dataset = datasets.create_dataset('local', 'PNG target', 'fixture')
        if group:
            banks.start_group_promote(app, 'local', lead, dataset.id)
        else:
            banks.start_promote(app, 'local', lead, list(paths), dataset.id)

        rows = FaceDatasetImage.query.filter_by(dataset_id=dataset.id).all()
        assert {row.bank_image_id for row in rows} == paths.keys()
        assert len(rows) == len(formats)
        for row in rows:
            assert row.caption == 'fixture caption'
            with Image.open(paths[row.bank_image_id]) as source:
                _assert_png(Path(datasets._img_path(row)), source)


@pytest.mark.parametrize('mode', ['L', 'P'])
def test_promoted_png_retains_transparency_and_icc_only(app, mode):
    from app.extensions import db
    from app.models import FaceDatasetImage
    from app.services import face_dataset_service as datasets

    image = _pattern(0, mode)
    if mode == 'P':
        image.putpalette(bytes(range(256)) * 3)
    icc = ImageCms.ImageCmsProfile(ImageCms.createProfile('sRGB')).tobytes()
    exif = Image.Exif()
    exif[ExifTags.Base.Orientation] = 1
    exif[ExifTags.Base.ImageDescription] = 'fixture'
    text = PngImagePlugin.PngInfo()
    text.add_text('Comment', 'fixture')
    text.add_itxt('XML:com.adobe.xmp', '<fixture/>')
    raw = io.BytesIO()
    image.save(raw, 'PNG', transparency=1, icc_profile=icc,
               dpi=(200, 200), pnginfo=text, exif=exif)

    with app.app_context():
        dataset = datasets.create_dataset('local', 'PNG target', 'fixture')
        ids, failed = datasets.import_images(
            'local', dataset.id, [raw.getvalue()], store_as_png=True)
        assert len(ids) == 1 and failed == 0
        path = Path(datasets._img_path(db.session.get(FaceDatasetImage, ids[0])))
        with Image.open(raw) as source, Image.open(path) as stored:
            _assert_png(path, source)
            assert stored.info == {'transparency': 1, 'icc_profile': icc}
            assert stored.convert('RGBA').tobytes() == source.convert('RGBA').tobytes()


@pytest.mark.parametrize('mode, orientation', [('RGB', 1), ('RGB', 6), ('CMYK', 1)],
                         ids=['unchanged', 'exif-rotation', 'mode-conversion'])
def test_png_promotion_rebinds_only_compatible_metadata(app, mode, orientation):
    from app.extensions import db
    from app.models import BankImage, FaceDatasetImage, ImageBank
    from app.services import bank_transfer_metadata as transfer
    from app.services import face_dataset_service as datasets
    from app.services import image_bank_service as banks

    raw = io.BytesIO()
    exif = Image.Exif()
    exif[ExifTags.Base.Orientation] = orientation
    _pattern(0, mode, (40, 20)).save(raw, 'JPEG', exif=exif)
    payload = raw.getvalue()
    source_fingerprint = transfer.content_fingerprint_bytes(payload)
    pixels_unchanged = mode == 'RGB' and orientation == 1

    with app.app_context():
        dataset = datasets.create_dataset('local', 'Upload', 'upload')
        ids, failed = datasets.import_images('local', dataset.id, [payload])
        assert len(ids) == 1 and failed == 0
        row = db.session.get(FaceDatasetImage, ids[0])
        original = Path(datasets._img_path(row))
        assert original.suffix == '.jpg' and original.read_bytes() == payload
        row.source = 'generated'
        row.variation_label = 'fixture variation'
        row.caption_short = 'short fixture caption'
        row.face_score = 0.81
        row.face_state = 'scorable'
        row.upscale_ratio = 1.25
        db.session.commit()

        bank_id = banks.start_dataset_import(app, 'local', dataset.id, 'PNG carrier')
        bank = db.session.get(ImageBank, bank_id)
        carrier = BankImage.query.filter_by(bank_id=bank_id).one()
        carrier.analysis_fingerprint = source_fingerprint
        carrier.face_state = 'scorable'
        carrier.face_det = 0.91
        carrier.aesthetic_score = 7.2
        db.session.commit()
        _seed_analysis_caches(bank, [carrier])

        target = datasets.create_dataset('local', 'PNG target', 'fixture')
        banks.start_promote(app, 'local', bank_id, [carrier.id], target.id)
        promoted = FaceDatasetImage.query.filter_by(dataset_id=target.id).one()
        path = Path(datasets._img_path(promoted))
        with Image.open(raw) as source, Image.open(path) as stored:
            _assert_png(path, ImageOps.exif_transpose(source).convert('RGB'))
            assert stored.size == ((20, 40) if orientation == 6 else (40, 20))
            assert not stored.getexif()
        assert original.read_bytes() == payload
        png_fingerprint = transfer.content_fingerprint_path(path)
        assert png_fingerprint != source_fingerprint
        snapshot = transfer.parse_snapshot(promoted.bank_analysis_snapshot)
        assert snapshot['fingerprint'] == png_fingerprint
        assert bool(snapshot['cache_ref']) == pixels_unchanged
        assert snapshot['analysis']['aesthetic_score'] == (7.2 if pixels_unchanged else None)
        assert snapshot['analysis']['face_det'] == (0.91 if pixels_unchanged else None)
        envelope = transfer.parse_transfer_metadata(promoted.transfer_metadata)
        assert envelope['dataset_fingerprint'] == png_fingerprint
        for field in ('dataset_analysis_fingerprint', 'bank_fingerprint'):
            assert envelope[field] == (png_fingerprint if pixels_unchanged else source_fingerprint)
        assert (promoted.source, promoted.variation_label, promoted.caption_short) == (
            'generated', 'fixture variation', 'short fixture caption')
        assert (promoted.face_score, promoted.face_state, promoted.upscale_ratio) == (
            (0.81, 'scorable', 1.25) if pixels_unchanged else (None, None, None))
