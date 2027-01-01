import gzip
import os
import re
import logging
import mimetypes
import sqlite3
import hashlib
import hmac
import json
from pathlib import Path
from flask import (
    Flask, Request, current_app, jsonify, request, send_from_directory)
from sqlalchemy import event
from sqlalchemy.engine import Engine
from .extensions import db, csrf
from . import config as cfg

FRONTEND_DIST = cfg.REPO_ROOT / 'frontend' / 'dist'
logger = logging.getLogger(__name__)

# --- No dialog may ever block this process ----------------------------------
# The app spawns interpreters it does not control: the capability probes and
# the install verifications run whatever python the user configured (or a test
# fabricated). On Windows, CreateProcess on a BROKEN executable — a stub, a
# truncated download, a text file with an .exe name — does not always return an
# error: the invalid-16-bit-image path raises a MODAL MessageBox inside the
# PARENT's CreateProcess call and waits for a click that a server (or a hidden
# console, or a CI runner) can never deliver. Caught live: the whole test suite
# frozen inside `_import_ok`, native stack ending MessageBoxW ←
# RaiseInvalid16BitExeError ← CreateProcessInternalW, over a 4-byte fake
# python.exe a fixture had written. Whether the dialog appears depends on the
# error mode INHERITED from whoever launched us, so it strikes some launch
# contexts and spares others — the worst kind of intermittent.
#
# SetErrorMode at import time makes every process that hosts this package —
# the server, its re-exec, every pytest worker — state the server truth: fail
# with a code, never ask a human. SEM_FAILCRITICALERRORS is the documented
# suppressor for exactly that hard-error box; the other two keep Windows from
# raising WER/open-file dialogs on our behalf. Idempotent, a no-op elsewhere.
if os.name == 'nt':
    try:
        import ctypes
        _SEM_FAILCRITICALERRORS = 0x0001
        _SEM_NOGPFAULTERRORBOX = 0x0002
        _SEM_NOOPENFILEERRORBOX = 0x8000
        ctypes.windll.kernel32.SetErrorMode(
            _SEM_FAILCRITICALERRORS | _SEM_NOGPFAULTERRORBOX
            | _SEM_NOOPENFILEERRORBOX)
    except Exception:      # noqa: BLE001 — a hardening step must never block startup
        logger.debug('SetErrorMode unavailable', exc_info=True)

# --- Content types for our own static files ---------------------------------
# Flask/Werkzeug label every file they send with `mimetypes.guess_type()`. On
# Windows that module seeds itself from the registry
# (HKEY_CLASSES_ROOT\<ext>\Content Type), which ANY installed program is free to
# overwrite — so the type a browser is told depends on what else happens to be on
# the machine. When `.js` has been rewritten to `text/plain`, the browser refuses
# to execute the bundle and the app opens on a blank page with nothing at all in
# the server log. Reported, diagnosed AND fixed by gessyoo (GitHub #12); the same
# lottery has been observed hitting `.mjs` on a different machine, so this is not
# one broken PC.
#
# The cure is to never ask the registry what our own files are. Every value below
# is the standard one — the very value Python's built-in table carries when no
# registry is involved — so on a healthy machine (and on Linux/macOS) this pins
# what was already being served and changes nothing observable. It only ever
# repairs a downgrade; it never invents a type for an extension we don't ship.
_STATIC_MIME_TYPES = {
    '.html': 'text/html',
    '.js': 'text/javascript',      # RFC 9239; browsers execute this and
    '.mjs': 'text/javascript',     # application/javascript identically
    '.css': 'text/css',
    '.json': 'application/json',
    '.map': 'application/json',     # source maps: devtools-only, never executed
    '.webmanifest': 'application/manifest+json',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
    '.png': 'image/png',
    '.bmp': 'image/bmp',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.avif': 'image/avif',
    '.ico': 'image/vnd.microsoft.icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.otf': 'font/otf',
    '.wasm': 'application/wasm',
    '.txt': 'text/plain',
}


def pin_static_mime_types():
    """Force the standard content type for every extension the frontend ships.

    `mimetypes.add_type(..., strict=True)` writes into the same table
    `guess_type()` reads, and it is applied AFTER the registry has been loaded
    (`add_type` initialises the database first, then overwrites the entry), so
    the pinned value wins over whatever the registry said. Verified rather than
    assumed — see backend/tests/test_static_mime_types.py.

    Idempotent and called twice on purpose: at import time (so ANY entry point —
    backend/run.py, the packaged launcher, a WSGI server, a test importing
    create_app — is covered without having to remember) and again from
    create_app(), because a `mimetypes.init()` executed later by any other
    library rebuilds that table from the registry and would silently drop the
    pins.
    """
    for ext, ctype in _STATIC_MIME_TYPES.items():
        mimetypes.add_type(ctype, ext, strict=True)


pin_static_mime_types()

# HEIC/HEIF photos decode in THIS process, where images enter the app, for the
# same reason as above: every entry point is covered without having to remember.
# Pillow's plugin registry is process-wide and nothing resets it, so once is enough.
from .services import heif_decoder  # noqa: E402 - after the module-level setup above
heif_decoder.register()

_DEFAULT_DATASET_ARCHIVE_MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024
_DEFAULT_DATASET_ARCHIVE_MULTIPART_OVERHEAD_BYTES = 1024 * 1024
_DATASET_ARCHIVE_UPLOAD_ENDPOINTS = frozenset({
    'datasets.dataset_backup_import',
    'datasets.dataset_import_zip',
    # 'Back up everything' restore accepts a master archive that can be as large
    # as the whole library — it needs the same raised request ceiling.
    'backup.full_restore',
})
# A compute peer returning its output: a dataset zip on the way out, a LoRA
# checkpoint on the way back. Both routinely clear the 64 MiB browser ceiling,
# and this body is streamed to disk a chunk at a time rather than buffered, so
# the ceiling buys nothing here. Authenticated by ClusterDevice bearer, so it is
# not reachable by a browser that wandered in.
_PEER_ARTIFACT_UPLOAD_ENDPOINTS = frozenset({'cluster.peer_upload_artifact'})
# NOT None: Flask reads `None` as "fall back to MAX_CONTENT_LENGTH", so setting
# the request attribute to None would silently keep the 64 MiB ceiling. A finite
# ceiling is also the honest answer — a peer is authenticated, not trusted with
# the Primary's disk.
_DEFAULT_PEER_ARTIFACT_MAX_UPLOAD_BYTES = 16 * 1024 * 1024 * 1024

# Photos dropped into a dataset are the same kind of legitimately large upload,
# and this app is not a public service: the files come off the user's own disk,
# on their own machine. The generic 64 MiB ceiling is a web default written for
# a stranger's client, and applying it here refused five to eight body shots
# with "upload too large" (_nofaceman, Discord). What DOES bound this route is
# its own rule — 20 files per import, because with auto head-crop each image
# goes through a vision pass that holds ComfyUI for the whole batch. So the
# ceiling only has to cover twenty photographs: 512 MiB is 25 MiB each, past
# any camera master, and the env var is there for someone who shoots bigger.
_DEFAULT_DATASET_IMPORT_MAX_UPLOAD_BYTES = 512 * 1024 * 1024
_DATASET_IMPORT_UPLOAD_ENDPOINTS = frozenset({'datasets.dataset_import'})


class ArchiveAwareRequest(Request):
    """Give the archive-upload and peer-artifact endpoints a raised ceiling.

    The limit has to be in place before anything reads the body, and
    Flask-WTF reads ``request.form`` in its own ``before_request`` hook, so a
    hook of ours would have to win a registration race to be of any use.
    Assigning ``request.max_content_length`` from that hook also depends on the
    property being settable, which it only became in Flask 3.1: on any older
    Flask the assignment raises ``AttributeError`` and every archive/peer
    upload answers 500.

    Declaring the ceiling on the request class instead removes both problems.
    It is read lazily, whenever the body is first touched and however early
    that is, and it never writes to a framework property. The geometry is
    unchanged: the ordinary ``MAX_CONTENT_LENGTH`` still governs every other
    endpoint.
    """

    #: Honours an explicit per-request assignment first, so this class stays a
    #: drop-in for the Flask >= 3.1 behaviour it replaces.
    _forced_max_content_length = None

    @property
    def max_content_length(self):
        if self._forced_max_content_length is not None:
            return self._forced_max_content_length
        if current_app:
            registry = current_app.extensions.get('lds_plugins')
            limit = registry.request_limits.get(self.endpoint) if registry else None
            if limit:
                from .auth_policy import plugin_available
                if plugin_available(limit[0]):
                    return limit[1]
        if self.endpoint in _DATASET_ARCHIVE_UPLOAD_ENDPOINTS and current_app:
            archive_max = int(
                current_app.config['DATASET_ARCHIVE_MAX_UPLOAD_BYTES'])
            overhead = max(0, int(
                current_app.config['DATASET_ARCHIVE_MULTIPART_OVERHEAD_BYTES']))
            return archive_max + overhead
        if self.endpoint in _PEER_ARTIFACT_UPLOAD_ENDPOINTS and current_app:
            return int(current_app.config['PEER_ARTIFACT_MAX_UPLOAD_BYTES'])
        if self.endpoint in _DATASET_IMPORT_UPLOAD_ENDPOINTS and current_app:
            return int(current_app.config['DATASET_IMPORT_MAX_UPLOAD_BYTES'])
        return super().max_content_length

    @max_content_length.setter
    def max_content_length(self, value):
        self._forced_max_content_length = value

    def _raise_if_declared_body_is_too_large(self):
        """Apply the selected ceiling on Flask/Werkzeug versions before 2.3.

        Older Werkzeug guarded multipart parsing but its raw ``get_data``
        stream did not consult Flask's ``MAX_CONTENT_LENGTH`` at all.  Keep the
        same endpoint-aware limit for both entry paths so an ordinary upload
        cannot bypass its 64 MiB ceiling merely by using a non-form body.
        """
        limit = self.max_content_length
        if (limit is not None and self.content_length is not None
                and self.content_length > limit):
            from werkzeug.exceptions import RequestEntityTooLarge
            raise RequestEntityTooLarge()

    def _load_form_data(self):
        self._raise_if_declared_body_is_too_large()
        return super()._load_form_data()

    def get_data(self, *args, **kwargs):
        self._raise_if_declared_body_is_too_large()
        return super().get_data(*args, **kwargs)


def _positive_env_int(name, default):
    """Read a positive integer without making a bad optional env var fatal."""
    try:
        value = int((os.environ.get(name) or '').strip())
    except (TypeError, ValueError):
        return default
    return value if value > 0 else default


# How long a connection waits for the single SQLite write lock before giving up
# with "database is locked". A bank pass writes in batches for minutes while the
# user curates another bank, so 5 s was routinely exceeded and the curating click
# died as a 500. 15 s comfortably covers a well-behaved batch commit; a wait that
# long means a background job is misbehaving (holding the transaction across slow
# work), which is a bug to fix at the source, not to paper over with a bigger
# number. utils.dbbusy adds the retry + honest-503 layers on top.
SQLITE_BUSY_TIMEOUT_MS = 15000


def _busy_timeout_ms() -> int:
    """The wait actually applied, honouring LDS_SQLITE_BUSY_TIMEOUT_MS.

    The override exists for ONE purpose: hunting a holder. At 15 s a
    misbehaving pass is absorbed by the wait and only its victims are visible;
    at 500 ms it surfaces in seconds. That is a debugging posture, not a
    setting — left low, ordinary clicks fail during normal batch saves — so the
    shipped constant above stays the default and the env var is the opt-in.
    """
    return _positive_env_int('LDS_SQLITE_BUSY_TIMEOUT_MS', SQLITE_BUSY_TIMEOUT_MS)



def _path_basename_key(path):
    """Case-folded file name of a bank-relative path, or NULL when missing."""
    if path is None:
        return None
    return str(path).replace('\\', '/').rsplit('/', 1)[-1].casefold()


def _path_dirname_key(path):
    """Case-folded parent of a bank-relative path, or NULL when missing."""
    if path is None:
        return None
    return str(path).replace('\\', '/').rpartition('/')[0].casefold()


def _configure_sqlite_connection(dbapi_con, _connection_record):
    """Apply the app's SQLite guarantees to every newly-opened connection.

    This listener is registered once, at module import, instead of once per
    ``create_app`` call.  App-factory tests and embedded launches can therefore
    create several Flask apps without stacking duplicate engine listeners.
    """
    if not isinstance(dbapi_con, sqlite3.Connection):
        return
    dbapi_con.create_function('path_basename_key', 1, _path_basename_key,
        deterministic=True)
    dbapi_con.create_function('path_dirname_key', 1, _path_dirname_key,
        deterministic=True)
    cur = dbapi_con.cursor()
    try:
        if cur.execute('PRAGMA query_only').fetchone()[0]:
            return
        cur.execute('PRAGMA foreign_keys=ON')
        cur.execute('PRAGMA journal_mode=WAL')
        cur.execute(f'PRAGMA busy_timeout={_busy_timeout_ms()}')
        cur.execute('PRAGMA synchronous=NORMAL')
    finally:
        cur.close()


event.listen(Engine, 'connect', _configure_sqlite_connection)

# Additive schema migrations. `db.create_all()` creates missing TABLES but never
# ALTERs an existing one, so a column added to a model after the DB was first
# created stays invisible. Each entry is applied idempotently (skipped when the
# column already exists) and is additive only — never a drop. Names/types are
# hardcoded constants (no user input) → safe to interpolate into the ALTER.
_SCHEMA_ADDITIONS = (
    ('face_dataset', 'storage_root', 'TEXT'),
    ('face_dataset', 'storage_basename', 'VARCHAR(64)'),
    ('face_dataset', 'folder_category', 'VARCHAR(16)'),
    ('video_dataset', 'folder_category', 'VARCHAR(16)'),
    ('bank_queue_entry', 'operation', 'VARCHAR(48)'),
    ('bank_queue_entry', 'operation_payload', 'TEXT'),
    ('bank_image', 'profile_history', 'TEXT'),
    ('face_dataset_image', 'bank_profile_history', 'TEXT'),
    ('video_dataset', 'best_settings', 'TEXT'),
    ('cloud_training_run', 'video_preview_key', 'VARCHAR(36)'),
    ('video_test_clip', 'generation_settings', 'TEXT'),
    ('video_test_clip', 'end_image', 'VARCHAR(255)'),
    ('video_test_clip', 'user_id', 'VARCHAR(255)'),
    ('video_test_clip', 'references_json', 'TEXT'),
    ('video_test_clip', 'ref_base', 'VARCHAR(16)'),
    ('video_test_clip', 'ref_image_size', 'VARCHAR(8)'),
    ('video_dataset', 'trigger_word', 'VARCHAR(100)'),
    ('video_clip', 'caption_fields', 'TEXT'),
    ('video_clip', 'caption_tokens', 'INTEGER'),
    ('video_test_clip', 'vfi_of', 'INTEGER'),
    # The clip a studio clip was neural-rendered FROM (DLSS 5), same reading as vfi_of.
    ('video_test_clip', 'nr_of', 'INTEGER'),
    ('video_test_clip', 'nr_params', 'TEXT'),
    # ⏱ How long the queue spent on the clip, seconds (see the model).
    ('video_test_clip', 'render_seconds', 'FLOAT'),
    # ⚡ Which acceleration LoRA the clip ran with (see ACCELERATIONS).
    ('video_test_clip', 'accel', 'VARCHAR(16)'),
    # ⏭ The clip a continuation was joined behind (see the model).
    ('video_test_clip', 'continues_of', 'INTEGER'),
    ('video_test_clip', 'aspect', "VARCHAR(16) DEFAULT 'auto'"),
    ('face_dataset', 'kind', 'VARCHAR(16)'),
    ('face_dataset', 'subject_type', 'VARCHAR(16)'),
    ('face_dataset', 'concept_desc', 'TEXT'),
    ('face_dataset', 'concept_terms', 'TEXT'),
    ('face_dataset', 'ref_original_filename', 'VARCHAR(255)'),
    ('face_dataset', 'fidelity', 'VARCHAR(8)'),
    ('face_dataset', 'train_settings', 'TEXT'),
    ('face_dataset', 'scoped_training_artifacts', 'BOOLEAN'),
    ('face_dataset', 'train_slider', 'TEXT'),
    # Historical rows are LoRA runs. A non-null server default makes the ALTER
    # safe on populated SQLite databases and keeps raw SQL readers truthful.
    ('face_dataset', 'training_mode', "VARCHAR(32) NOT NULL DEFAULT 'lora'"),
    ('face_dataset', 'train_vae_path', 'TEXT'),
    ('face_dataset', 'train_te_path', 'TEXT'),
    # Per-family memory of (base, variant) — see models.FaceDataset. Additive and
    # nullable: a dataset that predates it simply has nothing remembered yet, and
    # keeps the base/variant it already had on the family it already had.
    ('face_dataset', 'train_family_bases', 'TEXT'),
    # Per-family memory of the family-SCOPED train_settings keys (timestep_type).
    # Additive and nullable, same contract: a dataset that predates it has
    # nothing remembered and keeps exactly the settings it already had.
    ('face_dataset', 'train_family_settings', 'TEXT'),
    ('face_dataset', 'prompt_suffix', 'TEXT'),
    ('face_dataset', 'prompt_suffixes', 'TEXT'),
    ('face_dataset', 'caption_options', 'TEXT'),
    ('face_dataset', 'klein_model', 'VARCHAR(255)'),
    # NOTE — `face_dataset.internal` was added here for a feature that was
    # removed before it ever shipped in a release. Databases created while it
    # existed still carry the column; it is nullable, nothing reads or writes it,
    # and it is deliberately NOT dropped: SQLite's DROP COLUMN is unavailable on
    # older engines and would rewrite the table for no gain. Do not reuse the
    # name for anything else — an old database would hand you stale values.
    ('face_dataset_image', 'caption_short', 'TEXT'),
    ('face_dataset_image', 'fail_reason', 'TEXT'),
    # Failure kind (refused/empty/error) separates provider refusals from
    # actual failures. Existing rows remain NULL: retain their message
    # without assigning them to a counter category.
    ('face_dataset_image', 'fail_kind', 'VARCHAR(16)'),
    ('face_dataset_image', 'parent_image_id', 'INTEGER'),
    ('face_dataset_image', 'derivation_kind', 'VARCHAR(32)'),
    ('face_dataset_image', 'upscale_ratio', 'REAL'),
    ('face_dataset_image', 'watermark_state', 'VARCHAR(16)'),
    ('face_dataset_image', 'watermark_bbox', 'TEXT'),
    ('face_dataset_image', 'watermark_regions', 'TEXT'),
    # Who ruled ('detector' | 'vision') and with what score. Existing rows stay
    # NULL — read as "before the source was recorded", never attributed to a
    # route at random (same rule the bank's identical pair already follows).
    ('face_dataset_image', 'watermark_source', 'VARCHAR(16)'),
    ('face_dataset_image', 'watermark_score', 'REAL'),
    # 🔤 Find text pass memory (NULL | 'none' | 'detected' | 'error'). Existing
    # rows stay NULL — "never scanned", which is true of them.
    ('face_dataset_image', 'text_state', 'VARCHAR(16)'),
    ('face_dataset_image', 'source_metadata', 'TEXT'),
    # Back-link to the bank_image a promotion copied here. Existing rows keep
    # NULL: a bank that was promoted before this column existed still relies on
    # its own promoted_dataset_id pointer (see _promotable_query).
    ('face_dataset_image', 'bank_image_id', 'INTEGER'),
    # Cached image content hash (run snapshots). Existing rows stay NULL and are
    # hashed on the next launch that includes them — nothing to backfill, and a
    # database that never gains these columns simply keeps the old behaviour.
    ('face_dataset_image', 'content_sig', 'VARCHAR(24)'),
    ('face_dataset_image', 'content_sig_stat', 'VARCHAR(40)'),
    # Versioned, byte-fingerprinted Bank analysis used by the durable Bank <-> Dataset
    # transfer path. Legacy Dataset rows simply have no snapshot to restore.
    ('face_dataset_image', 'bank_analysis_snapshot', 'TEXT'),
    ('face_dataset_image', 'transfer_metadata', 'TEXT'),
    ('training_run_record', 'settings', 'TEXT'),
    ('training_run_record', 'local_run_name', 'TEXT'),
    # Full launch freeze: caption text, per-image content hashes, environment.
    # NULL on every run recorded before it existed — the compare panel says so.
    ('training_run_record', 'snapshot', 'TEXT'),
    ('training_run_record', 'parent_record_id', 'INTEGER'),
    ('training_run_record', 'resumed_from', 'INTEGER'),
    ('training_run_record', 'lineage_origin', 'VARCHAR(16)'),
    ('training_run_record', 'note', 'TEXT'),
    ('training_preset', 'dataset_kind', 'VARCHAR(16)'),
    ('training_preset', 'variants', 'TEXT'),
    # Which table `cloud_training_run.dataset_id` points into. Deliberately
    # NULLABLE with no server default: every historical run predates the column
    # and must be READ as 'face_dataset' rather than rewritten by a migration —
    # see services/cloud_run_dataset.table_of, the only reader of this value.
    ('cloud_training_run', 'dataset_table', 'VARCHAR(32)'),
    ('lora_test_image', 'error', 'TEXT'),
    ('lora_test_image', 'resolution_multiplier', 'REAL'),
    ('lora_test_image', 'sampler_preset', 'VARCHAR(24)'),
    # Per-run Krea hi-res fix and app-side finishing (models.LoraTestImage).
    # NULL on every cell that predates them = "the setting / off", so a 🔄 resume
    # of an old cell renders exactly what it rendered.
    ('lora_test_image', 'hires_scale', 'REAL'),
    ('lora_test_image', 'hires_denoise', 'REAL'),
    ('lora_test_image', 'finish_sharpen', 'REAL'),
    ('lora_test_image', 'finish_grain', 'REAL'),
    # WHICH checkpoint produced this image, written at generation time instead of
    # re-parsed from the filename on every render. Existing rows stay NULL until
    # services.checkpoint_link_backfill attributes the ones it can prove.
    ('lora_test_image', 'record_id', 'INTEGER'),
    ('lora_test_image', 'step', 'INTEGER'),
    # ✨ Upscale & improve run from the ◉ Canvas lightbox: the result is a row of
    # this table (so the board can pin it) that is NOT a Test Studio cell.
    # `derivation_kind` is what every studio query excludes on — see
    # models.LoraTestImage and lora_test_studio._cells(). Existing rows read NULL,
    # which means "an ordinary cell", so a database that predates this keeps
    # behaving exactly as it did.
    ('lora_test_image', 'parent_image_id', 'INTEGER'),
    ('lora_test_image', 'derivation_kind', 'VARCHAR(32)'),
    # ✨ What the improve pass RAN WITH (JSON) — written at enqueue time so the
    # ↩ "Use these improve settings" restore never has to guess. Nullable:
    # rows that predate it restore what they do record (prompt, extra_loras).
    ('lora_test_image', 'improve_profile', 'TEXT'),
    # 📷 The camera position a view was rendered at ('right/low/medium').
    ('lora_test_image', 'camera_pose', 'VARCHAR(64)'),
    ('face_dataset_image', 'camera_pose', 'VARCHAR(64)'),
    # ⚙ What a generated dataset row was made with (JSON, stamped at enqueue).
    ('face_dataset_image', 'generation_meta', 'TEXT'),
    ('face_dataset_image', 'face_swap_original', 'VARCHAR(255)'),
    # Bank V2 scoring pass — the image_bank/bank_image tables shipped in the Beta,
    # so these columns need the additive path (db.create_all never ALTERs an
    # existing table).
    ('bank_image', 'aesthetic_score', 'REAL'),
    ('bank_image', 'nsfw_score', 'REAL'),
    ('bank_image', 'style_cluster', 'INTEGER'),
    ('bank_image', 'watermark_state', 'VARCHAR(16)'),
    ('bank_image', 'caption', 'TEXT'),
    # Structured source provenance survives Bank <-> Dataset transfers. Existing
    # rows remain NULL, just like they were before source attribution was added.
    ('bank_image', 'source_metadata', 'TEXT'),
    ('bank_image', 'semantic_dup_group', 'INTEGER'),
    # The visible semantic_dup_group is a projection of the selected engine.
    # These nullable lanes retain both partitions across engine switches.
    ('bank_image', 'clip_semantic_dup_group', 'INTEGER'),
    ('bank_image', 'siglip2_semantic_dup_group', 'INTEGER'),
    ('bank_image', 'framing', 'VARCHAR(8)'),
    # Bank watermark CLEANING (two manual levels) — the detected bbox is now kept
    # (the scan used to parse it and throw it away) and the cleaned blob's method
    # is recorded. Additive: existing banks keep their rows, they just carry NULLs.
    ('bank_image', 'watermark_bbox', 'TEXT'),
    ('bank_image', 'watermark_clean_method', 'VARCHAR(16)'),
    # Hand-edited watermark mask (JSON list of normalized boxes), the bank's half
    # of the dataset's watermark_regions. Additive: a database that never gains it
    # simply has no hand-edited mask and both levels keep routing on the bbox.
    ('bank_image', 'watermark_regions', 'TEXT'),
    # Which detector produced the watermark verdict, and its raw score. Both stay
    # NULL on every row scanned before the dedicated detector existed — those rows
    # are vision-model verdicts we cannot retro-label, and the panel says
    # "unknown" for them rather than inventing a source.
    ('bank_image', 'watermark_source', 'VARCHAR(16)'),
    ('bank_image', 'watermark_score', 'REAL'),
    # 🔤 Find text pass memory (NULL | 'none' | 'detected' | 'error'). Existing
    # rows stay NULL — "never scanned", which is true of them.
    ('bank_image', 'text_state', 'VARCHAR(16)'),
    # Bank provenance pass — effective resolution, letterbox, JPEG quality and the
    # ai/camera/unknown origin. Same additive path: existing banks keep every row
    # and simply carry NULLs until the next quality scan fills them in.
    ('bank_image', 'detail_ratio', 'REAL'),
    ('bank_image', 'bars_ratio', 'REAL'),
    ('bank_image', 'jpeg_quality', 'REAL'),
    ('bank_image', 'origin', 'VARCHAR(8)'),
    ('bank_image', 'origin_evidence', 'VARCHAR(24)'),
    # Which border detector measured bars_ratio. NULL = the old black-only one,
    # so a plain Scan (not a full rescan) re-measures those rows once.
    ('bank_image', 'bars_version', 'INTEGER'),
    # 🎨 Medium (what the picture is MADE of) and the confidence gap behind it,
    # plus the face pass's yaw. Additive: a database that never gains them keeps
    # every row and simply reports "not classified" / "not measured".
    ('bank_image', 'medium', 'VARCHAR(16)'),
    ('bank_image', 'medium_margin', 'REAL'),
    ('bank_image', 'face_yaw', 'REAL'),
    # Exact-byte authority shared by every Bank analysis lane.  Existing rows
    # stay NULL and enter the explicit legacy compatibility path until a pass
    # re-attests them; inventing a backfill hash would falsely bless stale data.
    ('bank_image', 'analysis_fingerprint', 'VARCHAR(64)'),
    ('bank_image', 'watermark_fingerprint', 'VARCHAR(64)'),
    # ⬆ Promote's second destination: the bank a selection was copied into.
    # Additive and independent of promoted_dataset_id — a database that never
    # gains it simply never shows the "promoted to a bank" badge.
    ('bank_image', 'promoted_bank_id', 'INTEGER'),
    ('bank_image', 'transfer_metadata', 'TEXT'),
    # Manual quarter-turn of a bank image (degrees clockwise, NULL = untouched).
    # Additive: a database that never gains it simply has no rotated images.
    ('bank_image', 'rotation', 'INTEGER'),
    # 🏷️ WD14 tag pass. Additive and nullable: a bank tagged by a build that has
    # these columns still opens on one that does not — it just shows no facets.
    ('bank_image', 'tags', 'TEXT'),
    ('bank_image', 'tags_text', 'TEXT'),
    ('bank_image', 'tags_state', 'VARCHAR(16)'),
    ('bank_image', 'pixai_cache_key', 'VARCHAR(64)'),
    # ✂ Crop / ✨ Upscale & improve made in the Bank itself: which edit produced
    # the current derived blob, which generation of it is on disk, and the turn
    # that was baked into it. Additive — a database that never gains them simply
    # has no bank-side edits and resolves images exactly as before.
    ('bank_image', 'edit_method', 'VARCHAR(16)'),
    ('bank_image', 'edit_generation', 'INTEGER'),
    ('bank_image', 'edit_baked_rotation', 'INTEGER'),
    ('bank_image', 'edit_history', 'TEXT'),
    ('bank_image', 'edit_sequence', 'INTEGER'),
    # Where a face_cluster id came from: NULL = the embeddings pass computed it
    # (what every existing row means), 'asserted' = a "this subfolder is one
    # person" declaration wrote it with no inference. Additive: a database that
    # never gains it simply has no assertions and clusters exactly as before.
    ('bank_image', 'face_cluster_origin', 'VARCHAR(10)'),
    # WHO wrote a caption: NULL = never recorded | 'asserted' (a human) |
    # 'joycaption'/'ollama'/'wd14'/'qwen3vl' (the engine). Deliberately NO server default: NULL is
    # the value that carries meaning here, and back-filling every existing row
    # with 'joycaption' or with 'asserted' would BOTH be a claim nobody measured
    # — the first would make Re-caption destroy hand-written work it just
    # promised to spare, the second would freeze every bank that exists today.
    # A row that predates the column keeps NULL, is re-captioned as it always
    # was, and is counted on screen as "origin never recorded". See
    # services/caption_origin.py.
    ('bank_image', 'caption_origin', 'VARCHAR(16)'),
    ('face_dataset_image', 'caption_origin', 'VARCHAR(16)'),
    ('face_dataset_image', 'caption_short_origin', 'VARCHAR(16)'),
    # Browser recovery must not attach old drafts/uploads to reused row IDs.
    ('face_dataset', 'instance_id', 'VARCHAR(32)'),
    ('image_bank', 'instance_id', 'VARCHAR(32)'),
    ('bank_image', 'instance_id', 'VARCHAR(32)'),
    ('face_dataset_image', 'instance_id', 'VARCHAR(32)'),
    ('face_dataset_image', 'identity_snapshot', 'TEXT'),
    ('bank_image', 'identity_snapshot', 'TEXT'),
    ('identity_assignment', 'content_hash', 'VARCHAR(64)'),
    ('image_bank', 'pipeline_report', 'TEXT'),
    # "One bank per subfolder": the loose-files bank is rooted at the parent but
    # must NOT recurse when its live folder is re-walked (see refresh_bank).
    ('image_bank', 'root_only', 'BOOLEAN'),
    ('image_bank', 'keep_separate', 'BOOLEAN'),
    ('image_bank', 'read_only', 'BOOLEAN NOT NULL DEFAULT 0'),
    ('image_bank', 'archived', 'BOOLEAN NOT NULL DEFAULT 0'),
    ('face_dataset', 'trained', 'BOOLEAN NOT NULL DEFAULT 0'),
    ('face_dataset', 'trained_at', 'DATETIME'),
    ('face_dataset', 'trained_output_dir', 'TEXT'),
    ('face_dataset', 'lora_family_override', 'TEXT'),
    ('face_dataset', 'finalized_at', 'DATETIME'),
    ('training_run_record', 'archived_output_dir', 'TEXT'),
    ('cloud_training_run', 'checkpoint_storage_dir', 'TEXT'),
    ('image_bank', 'source_owned', 'BOOLEAN'),
    ('image_source_job', 'target_instance_id', 'VARCHAR(32)'),
    ('image_source_job', 'save_folder', 'TEXT'),
    # When each pass last completed. A bank that predates it keeps NULL and
    # simply reports "never recorded" until its next pass writes a row.
    ('image_bank', 'last_passes', 'TEXT'),
    # Folders the user hid from an open bank. NULL = the whole tree is visible,
    # which is what every bank that predates the column already did.
    ('image_bank', 'excluded_folders', 'TEXT'),
    # Per-Bank semantic engine. The non-null default makes every historical row
    # byte-for-byte compatible with the CLIP behaviour it already had.
    ('image_bank', 'style_engine', "VARCHAR(16) NOT NULL DEFAULT 'kaloscope'"),
    ('image_bank', 'kaloscope_k', 'INTEGER NOT NULL DEFAULT 0'),
    ('image_bank', 'semantic_engine', "VARCHAR(16) NOT NULL DEFAULT 'clip'"),
    # Cloud stop that cannot lie: the moment the user asked for a stop, kept in
    # the database so the supervisor can terminate a pod whose monitor thread
    # never honoured it. Additive — existing runs simply carry NULL.
    ('cloud_training_run', 'stop_requested_at', 'DATETIME'),
    # 🖼🖼 Canvas: which side-by-side group a pinned image is fused into, and
    # where in it. Additive and nullable — a board that predates them simply has
    # no groups on it, and every pinned picture keeps the geometry it had.
    ('canvas_image_node', 'group_id', 'VARCHAR(40)'),
    ('canvas_image_node', 'group_pos', 'INTEGER'),
    # How much of a peer run's REMOTE log has already been mirrored. Without it
    # the watcher's cursor restarted at 0 after an app restart and appended the
    # whole run's log to the mirror a second time. NOT NULL DEFAULT 0 so a row
    # written before this column reads as "nothing mirrored yet" rather than
    # NULL, which the offset arithmetic would have to special-case.
    ('peer_training_run', 'log_offset', 'INTEGER NOT NULL DEFAULT 0'),
    # When the far machine confirmed the start. Nullable ON PURPOSE, and NULL is
    # load-bearing: it means "no start was ever confirmed for this run". A row
    # that predates the column reads NULL too, which is why the guard that
    # consults it also requires the run to have never been seen live.
    ('peer_training_run', 'started_at', 'DATETIME'),
    # 🎬 Video wave 2: the metrics scan's raw per-clip summary. Additive so a
    # video bank cut by wave 1 keeps every clip and simply reads "not measured".
    ('video_clip', 'metrics_json', 'TEXT'),
    # 🎬 Video wave 3: whether this shot's frames were embedded for 🔎 Search.
    # Additive so a bank cut and measured by the earlier waves keeps every clip
    # and simply reads "not searchable yet" until the pass runs.
    ('video_clip', 'embed_state', 'VARCHAR(12)'),
    # 🎬 Video wave 5: the shot's caption and whether a human has touched it.
    # Additive, so every bank cut by the earlier waves keeps its clips and simply
    # reads "not captioned yet".
    ('video_clip', 'caption', 'TEXT'),
    ('video_clip', 'caption_state', 'VARCHAR(12)'),
    # Which checkpoint wrote the caption. Additive: rows captioned before the
    # model became configurable read NULL, which is honest — nobody recorded it.
    ('video_clip', 'caption_model', 'VARCHAR(120)'),
    ('video_clip', 'caption_style', 'VARCHAR(16)'),
    # 🕸 Scrape → video bank: where a downloaded rush came from. Additive, and
    # NULL is the honest value for every file a user pointed a bank at by hand —
    # their origin was never recorded and must not be invented.
    ('video_source', 'source_metadata', 'TEXT'),
    # 🎬 Find shots v2: the detector's threshold, overridable per bank and per
    # file. NULL means "inherit", which is deliberately NOT the same as 0.0 —
    # every bank that predates this simply keeps the global default it was cut
    # with, and nothing is re-cut behind anyone's back.
    ('video_bank', 'shot_threshold', 'REAL'),
    ('video_source', 'shot_threshold', 'REAL'),
    # Whether this file's per-frame probabilities are cached on disk. A source
    # detected before the cache existed reads NULL, which is exactly right: it
    # cannot be re-cut instantly and the UI offers it a real pass instead.
    ('video_source', 'probs_state', 'VARCHAR(12)'),
    # 🩻 What the container says about the squeeze — the video stream's bit rate
    # and codec profile, read by the same probe that reads the geometry. Both
    # additive and nullable: a bank probed before these existed keeps every
    # number it had and shows a dash for these two until it is re-probed, which
    # is the honest state. NULL is also the CORRECT permanent answer for a
    # container that carries no per-stream bit rate (MKV and WebM routinely do
    # not), so nothing may ever read a NULL here as "not probed yet".
    ('video_source', 'bit_rate', 'INTEGER'),
    ('video_source', 'profile', 'VARCHAR(32)'),
    # Cut or dissolve, and how wide, at each end of a shot. NULL on every clip
    # cut before the detector's second head was kept — no label rather than a
    # guessed one.
    ('video_clip', 'transition_json', 'TEXT'),
    # Studio "Trigger word" checkbox: False = this cell's prompt was sent
    # without the dataset's trigger word. NULL on every row that predates the
    # column — those were all launched with the trigger injected, so NULL must
    # keep meaning "injected", never "unknown".
    ('lora_test_image', 'inject_trigger', 'BOOLEAN'),
)

# Indexes that only a FRESH database ever got. `index=True` on a model column is
# honoured by db.create_all() when it creates the table; on a database that
# already existed, the additive path above adds the COLUMN and nothing else — so
# every install that predates one of these columns has been scanning without its
# index ever since. These are exactly the _SCHEMA_ADDITIONS columns declared
# index=True in models.py, under SQLAlchemy's own default name (ix_<table>_<col>),
# so a fresh database finds them already there and does nothing.
_INDEX_ADDITIONS = (
    ('face_dataset_image', 'bank_image_id'),
    ('bank_image', 'semantic_dup_group'),
    ('bank_image', 'style_cluster'),
    ('bank_image', 'framing'),
    ('bank_image', 'origin'),
    ('bank_image', 'tags_state'),
    ('bank_image', 'medium'),
    ('lora_test_image', 'record_id'),
    ('lora_test_image', 'parent_image_id'),
    # Both lineage pointers of the video studio are declared index=True; vfi_of
    # shipped without this line, so a database older than it had no index —
    # the additive ALTER creates the column, only this list creates the index.
    ('video_test_clip', 'vfi_of'),
    ('video_test_clip', 'nr_of'),
    ('video_test_clip', 'continues_of'),
    # Same gap, found by the same crossing (an additive column declared
    # index=True with no index line): closed while the list was open.
    ('training_run_record', 'parent_record_id'),
)


def _apply_additive_migrations():
    from sqlalchemy import text
    for table, col, col_type in _SCHEMA_ADDITIONS:
        try:
            existing = {row[1] for row in db.session.execute(text(f'PRAGMA table_info({table})'))}
            if col not in existing:
                db.session.execute(text(f'ALTER TABLE {table} ADD COLUMN {col} {col_type}'))
                db.session.commit()
        except Exception:
            db.session.rollback()  # a failed ALTER must never block boot
    _backfill_recovery_ids()
    _ensure_instance_id_unique()
    # Before the engine selector there was only ``semantic_dup_group`` and its
    # space was necessarily CLIP.  Copy that visible partition into the durable
    # lane (or into SigLIP2 for Banks already switched by an intermediate build)
    # so the first switch after this migration cannot erase existing work.  The
    # NULL guard makes this safe and idempotent on every boot.
    try:
        db.session.execute(text("""
            UPDATE bank_image
               SET clip_semantic_dup_group = semantic_dup_group
             WHERE clip_semantic_dup_group IS NULL
               AND semantic_dup_group IS NOT NULL
               AND bank_id IN (
                   SELECT id FROM image_bank
                    WHERE LOWER(TRIM(COALESCE(semantic_engine, 'clip')))
                          != 'siglip2'
               )
        """))
        db.session.execute(text("""
            UPDATE bank_image
               SET siglip2_semantic_dup_group = semantic_dup_group
             WHERE siglip2_semantic_dup_group IS NULL
               AND semantic_dup_group IS NOT NULL
               AND bank_id IN (
                   SELECT id FROM image_bank
                    WHERE LOWER(TRIM(COALESCE(semantic_engine, 'clip')))
                          = 'siglip2'
               )
        """))
        db.session.commit()
    except Exception:
        db.session.rollback()  # legacy backfill is best-effort, boot stays open
    # Same loop, same discipline: idempotent (IF NOT EXISTS), additive only, and
    # fail-open — a database that cannot take an index still boots, just slower.
    for table, col in _INDEX_ADDITIONS:
        try:
            db.session.execute(text(
                f'CREATE INDEX IF NOT EXISTS ix_{table}_{col} ON {table} ({col})'))
            db.session.commit()
        except Exception:
            db.session.rollback()
    _ensure_schema_version()


# The additive list above is the migration generation. create_all installs
# missing tables, including bank collections. This row records that those
# steps have run. It does not rewrite user rows, and a newer stamp is kept.
SCHEMA_VERSION = 1


def _ensure_schema_version():
    from sqlalchemy import text
    db.session.execute(text(
        'CREATE TABLE IF NOT EXISTS schema_meta ('
        'id INTEGER PRIMARY KEY CHECK (id = 1), '
        'schema_version INTEGER NOT NULL)'))
    row = db.session.execute(text(
        'SELECT schema_version FROM schema_meta WHERE id = 1')).first()
    if row is None:
        db.session.execute(text(
            'INSERT INTO schema_meta (id, schema_version) VALUES (1, :version)'),
            {'version': SCHEMA_VERSION})
    elif int(row[0]) < SCHEMA_VERSION:
        db.session.execute(text(
            'UPDATE schema_meta SET schema_version = :version WHERE id = 1'),
            {'version': SCHEMA_VERSION})
    db.session.commit()


def _backfill_recovery_ids():
    """Assign recovery identities once, including rows in legacy databases."""
    from sqlalchemy import text
    for table in ('face_dataset', 'image_bank', 'bank_image', 'face_dataset_image'):
        columns = {row[1] for row in db.session.execute(text(f'PRAGMA table_info({table})'))}
        if 'instance_id' not in columns:
            continue
        db.session.execute(text(
            f'UPDATE {table} SET instance_id = lower(hex(randomblob(16))) '
            "WHERE instance_id IS NULL OR trim(instance_id) = ''"))
    db.session.commit()


def _ensure_instance_id_unique():
    """Upgraded databases got instance_id as a plain column. Enforce uniqueness
    the way a fresh create_all already does. Duplicate values are reported and
    left in place — this does not delete rows."""
    from sqlalchemy import text
    for table in ('face_dataset', 'image_bank', 'bank_image', 'face_dataset_image'):
        try:
            columns = {row[1] for row in db.session.execute(
                text(f'PRAGMA table_info({table})'))}
            if 'instance_id' not in columns:
                continue
            duplicate = db.session.execute(text(
                f'SELECT instance_id FROM {table} '
                "WHERE instance_id IS NOT NULL AND trim(instance_id) != '' "
                'GROUP BY instance_id HAVING COUNT(*) > 1 LIMIT 1')).first()
            if duplicate is not None:
                logger.error(
                    'instance_id duplicates in %s; unique index not created', table)
                continue
            db.session.execute(text(
                f'CREATE UNIQUE INDEX IF NOT EXISTS ux_{table}_instance_id '
                f'ON {table} (instance_id)'))
            db.session.commit()
        except Exception:
            db.session.rollback()
            logger.exception('instance_id unique index failed for %s', table)


def _cleanup_orphaned_lora_test_images():
    """Remove Studio rows left by legacy databases without enforced FKs.

    New databases cascade these rows and the service explicitly removes them,
    but old releases could leave them behind after deleting their dataset.
    ``NOT EXISTS`` only targets rows whose parent is provably absent.
    """
    from sqlalchemy import text
    # A legacy Studio row may still own a live queue job. Cancel only when the
    # linkage is unambiguous: exact job_id plus the Studio metadata and matching
    # dataset_id. Unknown/mismatched jobs are deliberately left untouched; a
    # bare legacy job_id is not enough authority to cancel unrelated work.
    columns = {
        row[1] for row in db.session.execute(text(
            'PRAGMA table_info(lora_test_image)'))
    }
    cancelled_jobs = 0
    if 'job_id' in columns:
        orphan_links = db.session.execute(text(
            'SELECT job_id, dataset_id FROM lora_test_image '
            'WHERE job_id IS NOT NULL AND NOT EXISTS ('
            'SELECT 1 FROM face_dataset '
            'WHERE face_dataset.id = lora_test_image.dataset_id)'
        )).all()
        if orphan_links:
            from .models import ImageGenerationQueue
            for job_id, dataset_id in orphan_links:
                job = ImageGenerationQueue.query.filter_by(job_id=job_id).first()
                if not job or job.status in ('completed', 'failed', 'cancelled'):
                    continue
                try:
                    metadata = json.loads(job.job_metadata or '{}')
                except (TypeError, ValueError):
                    metadata = {}
                if not (metadata.get('is_lora_test') is True
                        and metadata.get('model_name') == 'zimage_lora_test'
                        and str(metadata.get('dataset_id')) == str(dataset_id)):
                    continue
                job.update_status('cancelled')
                cancelled_jobs += 1
    result = db.session.execute(text(
        'DELETE FROM lora_test_image '
        'WHERE NOT EXISTS ('
        'SELECT 1 FROM face_dataset '
        'WHERE face_dataset.id = lora_test_image.dataset_id)'
    ))
    db.session.commit()
    if result.rowcount is not None and result.rowcount > 0:
        logger.warning('startup cleanup removed %d orphaned LoRA Studio row(s)',
                       result.rowcount)
    if cancelled_jobs:
        logger.warning('startup cleanup cancelled %d safely-linked Studio job(s)',
                       cancelled_jobs)

def create_app(config_object=None):
    # Re-assert the static content types: cheap, idempotent, and it survives a
    # `mimetypes.init()` run by any library imported since this module loaded.
    pin_static_mime_types()
    app = Flask(__name__, static_folder=None)
    app.request_class = ArchiveAwareRequest
    data_dir = Path(os.environ.get('LDS_DATA_DIR', str(cfg.REPO_ROOT / 'data')))
    data_dir.mkdir(parents=True, exist_ok=True)
    app.config.update(
        SECRET_KEY=cfg.secret_key(),
        # The resolved data folder, for anything that reasons about the folder
        # itself rather than the database in it — run.py's one-server-per-data-
        # folder lock is the first customer.
        LDS_DATA_DIR=str(data_dir),
        SQLALCHEMY_DATABASE_URI=f"sqlite:///{data_dir / 'studio.db'}",
        SQLALCHEMY_ENGINE_OPTIONS={'connect_args': {'check_same_thread': False}},
        MAX_CONTENT_LENGTH=64 * 1024 * 1024,
        # ZIP imports legitimately exceed the ordinary upload ceiling.  The exact
        # archive-file cap stays separate from multipart framing overhead so the
        # route can enforce the former after Werkzeug has spooled the upload.
        DATASET_ARCHIVE_MAX_UPLOAD_BYTES=_positive_env_int(
            'LDS_DATASET_ARCHIVE_MAX_UPLOAD_BYTES',
            _DEFAULT_DATASET_ARCHIVE_MAX_UPLOAD_BYTES),
        DATASET_ARCHIVE_MULTIPART_OVERHEAD_BYTES=(
            _DEFAULT_DATASET_ARCHIVE_MULTIPART_OVERHEAD_BYTES),
        # The photo-import ceiling (see _DEFAULT_DATASET_IMPORT_MAX_UPLOAD_BYTES):
        # a local drop of twenty photographs, not a stranger's request.
        DATASET_IMPORT_MAX_UPLOAD_BYTES=_positive_env_int(
            'LDS_DATASET_IMPORT_MAX_UPLOAD_BYTES',
            _DEFAULT_DATASET_IMPORT_MAX_UPLOAD_BYTES),
        DATASET_ARCHIVE_SPOOL_MEMORY_BYTES=8 * 1024 * 1024,
        # A compute peer handing back a checkpoint or pulling a dataset zip.
        PEER_ARTIFACT_MAX_UPLOAD_BYTES=_positive_env_int(
            'LDS_PEER_ARTIFACT_MAX_UPLOAD_BYTES',
            _DEFAULT_PEER_ARTIFACT_MAX_UPLOAD_BYTES),
    )
    app.config.update(config_object or {})
    if 'SESSION_COOKIE_NAME' not in (config_object or {}):
        # Cookies ignore ports. Other local Flask/LDS apps must not overwrite
        # this install's signed session while a CSRF-protected request retries.
        # The persistent key keeps the name stable across restarts without
        # exposing a machine path or sharing a session with another install.
        key = app.secret_key
        scope = hmac.new(key.encode('utf-8') if isinstance(key, str) else key,
                         b'lds-session-cookie', hashlib.sha256).hexdigest()[:16]
        app.config['SESSION_COOKIE_NAME'] = f'lds_session_{scope}'

    # File logging (skipped under TESTING): every module logger flows into
    # data/app.log (rotating, 2 MB x 2) so the in-app log viewer — and a novice
    # reporting a bug — always has something to read, launcher or not (the
    # portable launcher additionally captures raw stdout into data/server.log).
    if not app.config.get('TESTING'):
        import logging
        from logging.handlers import RotatingFileHandler
        root = logging.getLogger()
        log_path = str(data_dir / 'app.log')
        if not any(isinstance(h, RotatingFileHandler)
                   and getattr(h, 'baseFilename', '') == os.path.abspath(log_path)
                   for h in root.handlers):
            fh = RotatingFileHandler(log_path, maxBytes=2 * 1024 * 1024,
                                     backupCount=2, encoding='utf-8')
            fh.setFormatter(logging.Formatter(
                '%(asctime)s %(levelname)s %(name)s: %(message)s'))
            fh.setLevel(logging.INFO)
            root.addHandler(fh)
            if root.level > logging.INFO or root.level == logging.NOTSET:
                root.setLevel(logging.INFO)
        # Terminal activity stream: dedicated non-propagating logger so job
        # narration reaches the console without putting every 2 s poll on
        # stderr or into app.log. See activity_console module docstring.
        try:
            from .services import activity_console
            activity_console.attach()
            activity_console.start_heartbeat(app)
        except Exception:  # noqa: BLE001 — visibility must never break boot
            pass

    db.init_app(app)
    # Off unless a threshold is configured. See utils/dbtrace: the app has
    # shipped the same "held the write transaction across slow work" bug three
    # times, and every time the only evidence was the error raised on the
    # VICTIM, which never names the holder.
    try:
        from .utils import dbtrace
        dbtrace.install(app, cfg.get('diagnostics.db_trace_seconds'))
    except Exception:
        logger.exception('could not start the db write-transaction trace')
    csrf.init_app(app)

    from werkzeug.exceptions import RequestEntityTooLarge

    @app.errorhandler(RequestEntityTooLarge)
    def _request_entity_too_large(error):
        if not request.path.startswith('/api/'):
            return error
        if request.endpoint in _DATASET_ARCHIVE_UPLOAD_ENDPOINTS:
            limit = int(app.config['DATASET_ARCHIVE_MAX_UPLOAD_BYTES'])
            return jsonify({
                'ok': False,
                'error': f'archive too large (maximum {limit // (1024 * 1024)} MiB)',
            }), 413
        # Name the numbers: "upload too large" alone sent people resizing
        # single photos when the whole DROP was the problem — five to eight
        # high-resolution body shots in one request (_nofaceman, Discord). The
        # dropzone now batches by these same figures; this is the belt.
        size, limit = request.content_length, request.max_content_length
        detail = ''
        if size and limit:
            # "the app", not "the server": this runs on the user's own machine,
            # and calling it a server invites them to look for one (the
            # maintainer made the same objection about our own wording).
            detail = (f': this request is {size / (1024 * 1024):.1f} MiB, the app accepts '
                      f'{limit / (1024 * 1024):.1f} MiB at a time · drop fewer files at once')
        return jsonify({'ok': False, 'error': 'upload too large' + detail}), 413

    from sqlalchemy.exc import OperationalError
    from .utils.dbbusy import DB_BUSY_MESSAGE, is_locked_error

    @app.errorhandler(OperationalError)
    def _sqlite_write_lock(error):
        """A lost race for SQLite's single write lock is TRANSIENT, not a crash.

        It used to reach the browser as a bare 500 ("unable to complete action")
        while a bank pass was running — the click was lost and nothing said it
        could simply be retried. Answer 503 + ``db_busy`` instead, so foreground
        requests on the shared client replay it (see fetchClient apiFetch; the
        Dataset workspace and background polls do not) and, if the replays also lose,
        the user reads a sentence that tells them what happened. Any other
        OperationalError is a real fault and keeps its 500.
        """
        if not is_locked_error(error):
            raise error
        db.session.rollback()
        logger.warning('sqlite write lock unavailable on %s %s',
                       request.method, request.path)
        if not request.path.startswith('/api/'):
            raise error
        resp = jsonify({'ok': False, 'error': DB_BUSY_MESSAGE, 'db_busy': True})
        resp.headers['Retry-After'] = '2'
        return resp, 503

    with app.app_context():
        from . import models  # noqa: F401
        from lds_sdk import _legacy_schema, _video_schema  # noqa: F401
        db.create_all()
        _apply_additive_migrations()
        _cleanup_orphaned_lora_test_images()
        # Reconnect continuations that ran before their lineage edge was persisted
        # — once, best-effort, never blocks boot (see services.lineage_backfill).
        from .services.lineage_backfill import run_if_needed as _lineage_backfill
        _lineage_backfill()
        # Give back their framing to the images promoted from a bank before the
        # promotion carried it, so they count in Composition instead of sitting
        # invisible — once, best-effort (see services.framing_backfill).
        from .services.framing_backfill import run_if_needed as _framing_backfill
        _framing_backfill()
        # Let a checkpoint KEEP every preview it is given instead of one (the
        # canvas shows a gallery under each node). Recreating the table is the
        # only step of that feature that can lose rows silently, so it is guarded
        # by a before/after row count and leaves the original in place on any
        # doubt (see services.checkpoint_preview_migration).
        from .services.checkpoint_preview_migration import (
            run_if_needed as _lift_preview_constraint)
        _lift_preview_constraint()
        # Attach the test images already on disk to the checkpoint that produced
        # them, from the evidence only — the rest stays honestly unlinked
        # (see services.checkpoint_link_backfill).
        from .services.checkpoint_link_backfill import (
            run_if_needed as _checkpoint_link_backfill)
        _checkpoint_link_backfill()
        # Vision requests are process-local, while their mutual-exclusion flag is
        # persisted in SQLite. A killed captioning request therefore cannot still
        # be running after boot; clear its stale flag immediately instead of
        # leaving the restarted app stuck on "GPU busy" until the TTL expires.
        from .gpu_window import recover_stale_vision_window
        recover_stale_vision_window()
        # Move cloud checkpoints out of the disposable staging dirs and into the
        # durable store. Until this has run, an install trained before the store
        # existed still keeps its ONLY copy of a never-deployed .safetensors in a
        # directory the cleanup is allowed to trash (see services.cloud_training).
        # Once, guarded by a persisted flag, and swallows its own failures.
        try:
            from .services.cloud_training import migrate_checkpoints_into_store
            migrate_checkpoints_into_store()
        except Exception:
            app.logger.exception('checkpoint store retrofit skipped')

        if os.environ.get('LDS_PROFILES_HOME'):
            from .services.profile_switch_work import finish_queue_clear
            finish_queue_clear(cfg.LOCAL_USER)

        # Put the Launch-all queue back. Losing it to a restart used to be
        # silent: banks queued overnight, a reboot for an update, and an empty
        # panel by morning with nothing saying anything had been dropped.
        try:
            from .services.bank_queue import restore as restore_bank_queue
            restored = restore_bank_queue(app)
            if restored:
                app.logger.info('bank queue: restored %s bank(s)', restored)
        except Exception:
            app.logger.exception('bank queue restore skipped')

        # Re-attach to peer training runs a restart interrupted. Their rows are
        # durable precisely so this is possible: without it a job would still be
        # running on another machine with nothing watching it, and a Stop nobody
        # could honour.
        try:
            from .services.peer_training import resume_supervisors
            resumed = resume_supervisors(app)
            if resumed:
                app.logger.info('peer training: resumed %s run(s)', resumed)
        except Exception:
            app.logger.exception('peer training resume skipped')

    from .routes import register_blueprints
    register_blueprints(app, csrf)

    # Recover acquisition intent locally. Network work requires Resume.
    from .services.image_sources import recover as recover_image_sources
    with app.app_context():
        recover_image_sources()

    # Install the access gate before plugin hooks. The operator can require
    # authentication on loopback too with LDS_REQUIRE_LOCAL_TOKEN=1.
    from .netguard import install_network_guard
    install_network_guard(app)

    # AFTER the network guard, deliberately: before_request hooks run in
    # registration order, so an extension's hook can never answer a request the
    # token gate would have refused. Extensions are trusted local code either
    # way — this only keeps a public bind's front door in front.
    from .plugins.restart import install_gate
    install_gate(app)

    # Registered last of the write-path guards, so a caller still has to clear CSRF
    # and the access token before we tell them anything about their own body.
    from .routes._common import reject_unparsable_json_body
    app.before_request(reject_unparsable_json_body)

    # Optional product statistics run only after the normal request guards.

    # The schema and host request guards exist before a plugin registers any
    # callback. One loader owns both modern packages and the legacy adapter.
    from .plugins.loader import load_plugins
    with app.app_context():
        from .engines.builtin import register_builtin
        register_builtin()
        load_plugins(app, csrf)

    # A fresh id per process: after an update the browser reloads only once it
    # changes, since the old process keeps answering until it exits.
    boot_id = app.config['LDS_BOOT_ID'] = os.urandom(8).hex()

    @app.get('/api/health')
    def health():
        return {'ok': True, 'boot': boot_id}

    @app.get('/api/csrf-token')
    def csrf_token():
        from flask_wtf.csrf import generate_csrf
        response = jsonify({'csrf_token': generate_csrf()})
        response.headers['Cache-Control'] = 'no-store'
        return response

    @app.get('/')
    def index():
        if not FRONTEND_DIST.exists():
            return jsonify({'error': 'frontend not built · run npm run build in frontend/'}), 503
        # The csrf_token cookie is (re)planted by the after_request hook below —
        # which covers '/' AND every /api response — so a SPA session can no longer
        # outlive its token (see _refresh_csrf_cookie for the full rationale).
        # no-store: the shell names hashed assets, so a cached copy pins a phone
        # (the iOS home-screen app above all) to an old build after a rebuild.
        response = send_from_directory(FRONTEND_DIST, 'index.html')
        response.headers['Cache-Control'] = 'no-store'
        return response

    @app.get('/assets/<path:filename>')
    def assets(filename):
        response = send_from_directory(FRONTEND_DIST / 'assets', filename)
        if re.search(r'-[A-Za-z0-9_-]{8}\.[A-Za-z0-9]+$', filename):
            response.headers['Cache-Control'] = 'public, max-age=31536000, immutable'
        return response

    @app.get('/manifest.webmanifest')
    def manifest():
        return send_from_directory(FRONTEND_DIST, 'manifest.webmanifest',
                                   mimetype='application/manifest+json')

    @app.get('/icons/<filename>')
    def icons(filename):
        return send_from_directory(FRONTEND_DIST / 'icons', filename)

    @app.after_request
    def _gzip_response(resp):
        if (resp.status_code not in (200, 304) or 'Content-Encoding' in resp.headers
                or not (resp.mimetype.startswith('text/') or resp.mimetype in {
                    'application/json', 'application/javascript', 'image/svg+xml',
                    'application/manifest+json'})):
            return resp
        # Only buffer file wrappers for the UI. Leave streaming endpoints alone.
        if resp.is_streamed and not (
                resp.direct_passthrough and request.endpoint in ('assets', 'index')):
            return resp
        resp.vary.add('Accept-Encoding')
        if not request.accept_encodings['gzip']:
            return resp
        if resp.status_code == 200:
            if resp.content_length is not None and resp.content_length <= 1024:
                return resp
            resp.direct_passthrough = False
            body = resp.get_data()
            if len(body) <= 1024:
                return resp
            encoded = gzip.compress(body, compresslevel=6, mtime=0)
            if len(encoded) >= len(body):
                return resp
            resp.set_data(encoded)
            resp.headers['Content-Encoding'] = 'gzip'
        # send_file already evaluated If-None-Match against the original tag.
        tag, _ = resp.get_etag()
        if tag is not None:
            resp.set_etag(tag, weak=True)
        return resp

    @app.after_request
    def _refresh_csrf_cookie(resp):
        # Flask-WTF's CSRF token is time-limited (WTF_CSRF_TIME_LIMIT, default 1 h).
        # Historically the cookie was planted ONLY on GET / — so a SPA tab left open
        # past that limit kept echoing a now-expired token, and every Save/Test POST
        # came back as a cryptic HTML 400 that only a hard refresh cleared. Re-plant a
        # freshly-timestamped token on the app shell and on every /api response (static
        # assets are skipped — pure noise): any request the SPA makes keeps the cookie
        # alive, and even the CSRF-rejection 400 itself carries a fresh cookie so the
        # client's one-shot retry lands on a valid token with no reload. This also
        # covers the Vite dev server, which proxies only /api (Flask never sees GET /,
        # so the cookie was never planted there at all).
        #
        # httponly stays False (the default) so the SPA can read the cookie and echo
        # it back in the X-CSRFToken header; samesite='Lax' mirrors the original
        # GET / cookie; no `secure` flag (the app is reached over plain http on
        # loopback/LAN). after_request runs BEFORE save_session, so a first-ever
        # session gets its csrf secret persisted alongside this cookie.
        if request.path == '/' or request.path.startswith('/api'):
            from flask_wtf.csrf import generate_csrf
            resp.set_cookie('csrf_token', generate_csrf(), samesite='Lax')
        return resp

    if not app.config.get('TESTING'):
        _start_workers(app)
    return app

def _start_workers(app):
    """Boot background machinery. Idempotent; nothing GPU-ish is required."""
    from .job_queue import queue_manager
    queue_manager.init_app(app)
    queue_manager.start()
    try:
        from .services.lora_training import start_training_scheduler
        start_training_scheduler(app)
    except ImportError:
        pass  # phase(<3): training service not lifted yet

    # Cluster: persist a node_id; sweep stale artifacts; start the peer pull-loop
    # when role=peer. The sweep runs at boot for the same reason the staged-input
    # one does — it is the single moment nothing is in flight.
    try:
        from .services import cluster as cluster_svc
        from .services.backend_worker import backend_workers
        from .services.peer_worker import peer_worker
        with app.app_context():
            cluster_svc.ensure_node_id()
            cluster_svc.prune_job_artifacts()
        # API backends (bare remote ComfyUI): one worker thread per backend,
        # in every role — a standalone with a backend is the whole point.
        backend_workers.init_app(app)
        backend_workers.sync()
        peer_worker.init_app(app)
        if cluster_svc.role() == 'peer':
            peer_worker.start()
    except Exception:
        import logging
        logging.getLogger(__name__).exception('cluster boot failed')

    # V2 plugin boot hooks, adopted. Runs AFTER the fork's cluster boot above:
    # a plugin hook may enqueue work, and the cluster sweep above is only valid
    # at the single moment nothing is in flight.
    from .plugins.loader import run_boot_hooks
    run_boot_hooks(app)
    # Fork Divergence 12: boot does not resume rented-GPU work.
