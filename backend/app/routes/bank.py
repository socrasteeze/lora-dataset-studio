"""🗃️ Image bank API — triage a big unsorted folder before it becomes datasets.

Analysis passes return 202 after entering the shared Bank queue. Promotion
keeps its existing launch path. Each Bank has one live background job; the UI
polls its activity and queue state. Duplicate queue submissions return 409.
"""
import logging
import os

from flask import Blueprint, current_app, jsonify, request, send_file

from ..config import LOCAL_USER
from ..extensions import db
from ..models import BankImage
from ..services import bank_groups
from ..services import bank_collections
from ..services import bank_queue
from ..services import bank_jobs, dataset_activity
from ._common import _crop_preview_response, _map_error, _require_no_stalled_comfyui
# Keep the shared missing-engine recovery response before queuing an improve.
from .datasets import _improve_engine_error
from ..services import bank_filter_translator as translator
from ..services import image_bank_service as banks

logger = logging.getLogger(__name__)

bp = Blueprint('bank', __name__, url_prefix='/api')


def _collection_result(fn):
    try:
        return jsonify({'ok': True, **fn()})
    except bank_collections.CollectionNotFound as error:
        return jsonify({'error': str(error)}), 404
    except bank_collections.CollectionConflict as error:
        return jsonify({'error': str(error)}), 409
    except bank_jobs.BankJobBusy as error:
        return _busy(error)
    except (ValueError, TypeError) as error:
        return jsonify({'error': str(error)}), 400


@bp.get('/bank/<int:bank_id>/collections')
def bank_collections_list(bank_id):
    return _collection_result(lambda: bank_collections.list_collections(LOCAL_USER, bank_id))


@bp.post('/bank/<int:bank_id>/collections')
def bank_collection_create(bank_id):
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({'error': 'JSON body must be an object'}), 400
    return _collection_result(lambda: bank_collections.create(
        LOCAL_USER, bank_id, data.get('name'), data.get('image_ids', [])))


@bp.get('/bank/<int:bank_id>/collections/<int:collection_id>')
def bank_collection_get(bank_id, collection_id):
    return _collection_result(lambda: bank_collections.detail(
        LOCAL_USER, bank_id, collection_id,
        request.args.get('offset', 0), request.args.get('limit', 24)))


@bp.get('/bank/<int:bank_id>/collections/<int:collection_id>/ids')
def bank_collection_ids(bank_id, collection_id):
    return _collection_result(lambda: bank_collections.member_ids(LOCAL_USER, bank_id, collection_id))


@bp.get('/bank/<int:bank_id>/collections/<int:collection_id>/promotable')
def bank_collection_promotable(bank_id, collection_id):
    return _collection_result(lambda: {'ids': bank_collections.promotable_ids(
        LOCAL_USER, bank_id, collection_id)})


@bp.post('/bank/<int:bank_id>/collections/<int:collection_id>')
def bank_collection_change(bank_id, collection_id):
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({'error': 'JSON body must be an object'}), 400
    return _collection_result(lambda: bank_collections.mutate(LOCAL_USER, bank_id, collection_id, data))


def _promotion_ids(bank_id, data):
    if data.get('collection_id') is None:
        return data.get('image_ids')
    ids = bank_collections.promotable_ids(LOCAL_USER, bank_id, data['collection_id'])
    if not ids:
        raise ValueError('This collection has no available kept images to promote.')
    return ids


def _app():
    return current_app._get_current_object()


def _busy(e):
    """The ONE shape of a "this bank is occupied" refusal.

    `error` stays what it always was (an English sentence, for anything that
    only knows how to print a message), but `busy_kind` is the machine-readable
    half the UI actually needs: it names the pass that holds the bank, so the
    click can be refused in the user's vocabulary — "✨ Score pass is running —
    137/412, press Stop above" — instead of echoing our sentence back at them.
    It matters that this rides on the 409 itself: the refusal often arrives
    BEFORE the first 2 s progress poll, so at that instant the response body is
    the only thing that knows which pass is in the way."""
    return jsonify({'error': str(e), 'busy_kind': e.kind}), 409


@bp.errorhandler(bank_jobs.BankJobBusy)
def _busy_after_service_fence(e):
    """Map service-level lease races to the same 409 as the advisory guard."""
    return _busy(e)


@bp.errorhandler(banks.BankSourceReadOnly)
def _source_read_only(e):
    return jsonify({'error': str(e), 'code': 'bank_source_read_only'}), 403


_BUSY_WRITE_EXEMPT_ENDPOINTS = frozenset({
    # Admission records a future job. The queue waits for the live pass before
    # execution; the active pass must still fence all immediate Bank mutations.
    'bank.bank_scan', 'bank.bank_faces', 'bank.bank_score',
    'bank.bank_semantic_index', 'bank.bank_semantic_dedup',
    'bank.bank_watermark', 'bank.bank_text_scan', 'bank.bank_watermark_crop',
    'bank.bank_watermark_inpaint', 'bank.bank_improve', 'bank.bank_framing',
    'bank.bank_tags', 'bank.bank_medium', 'bank.bank_angles',
    'bank.bank_caption', 'bank.bank_pipeline', 'bank.bank_queue_add',
    'bank.bank_check_folder_person', 'bank.bank_scan_folder_persons',
    'bank.bank_person_preflight',
    # Read-only preview despite using POST (it carries unsaved thresholds).
    'bank.bank_flag_preview',
    # Read-only curation queries. They may warm/read the Score cache, but never
    # mutate Bank rows or source files.
    'bank.bank_select_diverse',
    'bank.bank_select_balanced',
    'bank.bank_select_similar',
    'bank.bank_search_text',
    # Read-only host integration: opening Explorer/Finder never mutates the Bank.
    'bank.bank_open_source_folder',
    # Archive updates only the list visibility flag.
    'bank.bank_archived',
    # Stop controls must stay reachable precisely while a job is live.
    'bank.bank_cancel',
    'bank.bank_queue_remove',
})


@bp.before_request
def _guard_reserved_bank_writes():
    """Keep a building destination readable/cancellable but immutable.

    Bank jobs reserve every Bank whose rows or files they own.  Most heavy-pass
    services already check their own source slot, but lightweight synchronous
    routes (status flips in particular) historically did not.  Enforce the
    reservation once at the HTTP boundary so a destination cannot be edited or
    deleted while its copy is still being assembled.
    """
    if request.method not in ('POST', 'PUT', 'PATCH', 'DELETE'):
        return None
    if request.endpoint in _BUSY_WRITE_EXEMPT_ENDPOINTS:
        return None
    if request.endpoint == 'bank.bank_relocate':
        # The first relocation POST is a read-only filesystem preview. Only the
        # explicit confirmation changes source_path and must wait for the job.
        body = request.get_json(silent=True)
        if not isinstance(body, dict) or not bool(body.get('confirm')):
            return None
    bank_id = (request.view_args or {}).get('bank_id')
    if bank_id is None or not bank_jobs.running(bank_id):
        return None
    snap = bank_jobs.get(bank_id) or {}
    return _busy(bank_jobs.BankJobBusy(snap.get('kind') or 'background'))


@bp.get('/banks')
def banks_list():
    """Every bank + its card previews. ?dataset_id=<id> additionally embeds each
    bank's promotable count for that dataset, so the dataset-side bank chooser
    opens on ONE request instead of one per bank. An unknown/junk dataset_id
    simply omits the field (never a 400: the list itself is still valid).

    `?view=cards` returns card metadata and previews before the frontend asks
    for totals, pass coverage and folder status on the full list.

    A bank points at a LIVE folder, and this route used to re-walk EVERY bank's
    folder before answering — so merely navigating to the page cost a full
    inventory of every image in the library (measured on a real one of 8 banks /
    86 493 images: 690-1 190 ms per load, 1 341-1 777 ms on the reporter's
    instance). A GET that expensive punishes passing through.

    The walk now happens where it is worth its price: automatically when a bank
    is OPENED (``GET /bank/<id>``, cooldown-limited, forced on open), and on
    demand here with ``?rescan=1`` behind the list's 🔄 button. Without it the
    list still probes each folder's EXISTENCE (one syscall per bank) and reports
    how old the last walk is, so the page can say its counts may lag instead of
    showing stale ones silently. ``folder_sync`` carries both shapes."""
    if request.args.get('scope') == 'all':
        from ..services.profile_catalog import catalog
        return catalog('bank')
    rescan = request.args.get('rescan') == '1'
    dataset_id = request.args.get('dataset_id') or None
    if request.args.get('view') == 'cards' and not rescan and dataset_id is None:
        return jsonify({'banks': banks.list_banks(LOCAL_USER, cards_only=True),
                        'rescanned': False, 'cards_only': True})
    sync = (banks.refresh_banks(LOCAL_USER, force=True) if rescan
            else banks.folder_sync_state(LOCAL_USER))
    rows = banks.list_banks(LOCAL_USER, dataset_id=dataset_id)
    for row in rows:
        row['folder_sync'] = sync.get(row['id'])
    return jsonify({'banks': rows, 'rescanned': rescan})


@bp.post('/bank/create')
def bank_create():
    data = request.get_json(silent=True) or {}
    if not isinstance(data, dict):
        return jsonify({'error': 'request body must be an object'}), 400
    # Asked BEFORE the create, because create_bank reuses an existing bank on
    # the same folder and the two outcomes are indistinguishable afterwards.
    # The user has to be told which one happened: "added" reading 0 on a reuse
    # is honest but looks like a failed import.
    reused = banks.bank_for_source(LOCAL_USER, data.get('folder')) is not None
    try:
        bank, added = banks.create_bank(LOCAL_USER, data.get('name'),
                                        data.get('folder'),
                                        excluded_folders=data.get('excluded_folders'),
                                        read_only=data.get('read_only', False))
    except bank_jobs.BankJobBusy as e:
        return _busy(e)
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    # Nested folders mean two banks over the same files: harmless while triaging
    # (statuses are per bank), but 🗑 Delete rejected in one amputates the other.
    # Say it now, once, rather than at the destructive click only.
    return jsonify({'ok': True, 'id': bank.id, 'added': added, 'reused': reused,
                    'name': bank.name,
                    'read_only': bool(bank.read_only),
                    'archived': bool(bank.archived),
                    'excluded_folders': banks._excluded_prefixes(bank.id),
                    'overlaps': banks.overlapping_banks(LOCAL_USER, bank.id)})


@bp.post('/bank/split/preview')
def bank_split_preview():
    """Dry run for "one bank per subfolder": the top-level subfolders of a folder
    and their image counts, plus the loose (root-level) image count. Creates
    nothing. 400 on a missing/unreadable folder."""
    data = request.get_json(silent=True) or {}
    try:
        return jsonify({**banks.split_folder_preview(data.get('folder')),
                        'single_bank_exclusions': True})
    except ValueError as e:
        return jsonify({'error': str(e)}), 400


@bp.post('/bank/split')
def bank_split():
    """Create one bank per top-level subfolder of ``folder`` (files referenced in
    place). ``include_loose`` (default true) also makes a bank from the loose
    root-level images so nothing is dropped. ``exclude`` names top-level
    subfolders to leave out of this import only (never persisted). Returns the
    created banks. 400 on a bad folder / a subfolder over the size cap / every
    subfolder excluded."""
    data = request.get_json(silent=True) or {}
    include_loose = data.get('include_loose')
    # Coerced defensively: a client sending a string, a null or a nested list
    # must not reach os.walk's pruning as something that silently matches
    # nothing (an exclusion that quietly does not apply is the worst outcome —
    # the folder gets imported anyway).
    raw = data.get('exclude')
    exclude = [str(x) for x in raw if str(x).strip()] if isinstance(raw, list) else []
    try:
        created = banks.split_folder_into_banks(
            LOCAL_USER, data.get('folder'),
            name_prefix=data.get('name_prefix'),
            include_loose=True if include_loose is None else bool(include_loose),
            exclude=exclude)
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    return jsonify({'ok': True, 'banks': created})


@bp.patch('/bank/<int:bank_id>/read-only')
def bank_read_only(bank_id):
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or not isinstance(data.get('read_only'), bool):
        return jsonify({'error': 'read_only must be a boolean'}), 400
    result = banks.set_read_only(LOCAL_USER, bank_id, data['read_only'])
    if result is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify({'ok': True, **result})


@bp.patch('/bank/<int:bank_id>/archived')
def bank_archived(bank_id):
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or not isinstance(data.get('archived'), bool):
        return jsonify({'error': 'archived must be a boolean'}), 400
    result = banks.set_archived(LOCAL_USER, bank_id, data['archived'])
    if result is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify(result)


@bp.post('/bank/from-dataset')
def bank_from_dataset():
    """Reverse of promote: build a NEW bank from a dataset's kept images, under a
    name the user chooses. Copies the files so the two never share (curating one
    would otherwise mutate the other). 202 + background job, like the other passes."""
    data = request.get_json(silent=True)
    if data is None:
        data = {}
    if not isinstance(data, dict):
        return jsonify({'error': 'request body must be an object'}), 400
    preserve_analysis = data.get('preserve_analysis', True)
    if not isinstance(preserve_analysis, bool):
        return jsonify({'error': 'preserve_analysis must be a boolean'}), 400
    try:
        dataset_id = dataset_activity.normalize_dataset_id(data.get('dataset_id'))
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    try:
        bank_id = banks.start_dataset_import(_app(), LOCAL_USER,
                                             dataset_id, data.get('name'),
                                             preserve_analysis=preserve_analysis)
    except bank_jobs.BankJobBusy as e:
        return _busy(e)
    except dataset_activity.DatasetActivityBusy as e:
        return jsonify({'error': str(e), 'busy_kind': 'bank_export'}), 409
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    except RuntimeError as e:
        return jsonify({'error': str(e)}), 503
    # the id rides back so the UI can jump straight to the bank being filled
    return jsonify({'ok': True, 'id': bank_id}), 202


@bp.post('/bank/scrape-import')
def bank_scrape_import():
    """Retired online import. Local folder import stays on the other bank routes."""
    return jsonify({'ok': False, 'error': 'Online media imports are disabled in this offline fork.'}), 403


@bp.get('/bank/<int:bank_id>')
def bank_get(bank_id):
    """Workspace statistics. sync=0 reads saved inventory without a disk walk.

    Older clients keep the cooldown-limited walk; refresh=1 forces that walk.
    The current workspace checks the source separately after its first page.
    runtime=0 leaves scoring-runtime checks to the separate score-device read.
    """
    sync = (banks._sync_cached(bank_id) if request.args.get('sync') == '0'
            else banks.refresh_bank(LOCAL_USER, bank_id,
                                    force=request.args.get('refresh') == '1'))
    payload = (banks.bank_payload(LOCAL_USER, bank_id, include_runtime=False)
               if request.args.get('runtime') == '0'
               else banks.bank_payload(LOCAL_USER, bank_id))
    if payload is None:
        return jsonify({'error': 'not found'}), 404
    payload['folder_sync'] = sync
    return jsonify(payload)


@bp.get('/bank/<int:bank_id>/workspace')
def bank_workspace(bank_id):
    """Load controls independently of statistics and scoring-runtime probes."""
    payload = banks.bank_workspace_payload(LOCAL_USER, bank_id)
    if payload is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify(payload)


@bp.get('/bank/<int:bank_id>/score-device')
def bank_score_device(bank_id):
    bank = banks.get_bank(LOCAL_USER, bank_id)
    if bank is None:
        return jsonify({'error': 'not found'}), 404
    semantic = banks.semantic_runtime_info(bank)
    score = (semantic['device'] if semantic['engine'] == 'clip'
             else banks.score_device_info(bank_id))
    return jsonify({'id': bank_id, 'score_device': score, 'semantic': semantic})


@bp.get('/bank/<int:bank_id>/folder-sync')
def bank_folder_sync(bank_id):
    """Check for source changes without repeating the workspace statistics."""
    if banks.get_bank(LOCAL_USER, bank_id) is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify(banks.refresh_bank(LOCAL_USER, bank_id, force=True))


@bp.post('/bank/<int:bank_id>/rename')
def bank_rename(bank_id):
    """Rename a bank — label only, nothing about the triage or the source folder
    moves. 400 on an empty/oversized name, 404 when the bank is gone."""
    data = request.get_json(silent=True) or {}
    try:
        bank = banks.rename_bank(LOCAL_USER, bank_id, data.get('name'))
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    if bank is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify({'ok': True, 'id': bank.id, 'name': bank.name})
@bp.post('/bank/<int:bank_id>/open-source-folder')
def bank_open_source_folder(bank_id):
    """Open the owned Bank's recorded source; the client supplies no path."""
    try:
        path = banks.open_bank_source_folder(LOCAL_USER, bank_id)
    except banks.BankSourceFolderUnavailable as exc:
        return jsonify({'error': str(exc)}), 409
    except Exception:
        current_app.logger.exception('could not open Bank source folder')
        return jsonify({'error': 'could not open the bank source folder'}), 500
    if path is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify({'ok': True})


@bp.post('/bank/<int:bank_id>/flag-preview')
def bank_flag_preview(bank_id):
    """How many images each flag WOULD hold at the thresholds in the body —
    the live effect readout under the Bank's 🎚 threshold controls.

    Read-only and cheap: verdicts are recomputed from persisted raw scores, so
    this is one COUNT per flag, the same queries the workspace payload already
    runs. Nothing is saved — the user still has to press Save.

    POST (not GET) because it carries the UNSAVED candidate thresholds, exactly
    like /settings/prompt-preview carries unsaved prompt text. A junk body
    degrades to "the saved thresholds" instead of 400: a preview that answers
    'error' while you are mid-keystroke is worth less than one that answers with
    what is currently in effect."""
    body = request.get_json(silent=True) or {}
    overrides = body.get('thresholds')
    out = banks.flag_preview(LOCAL_USER, bank_id,
                             overrides if isinstance(overrides, dict) else None)
    if out is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify(out)


@bp.delete('/bank/<int:bank_id>')
def bank_delete(bank_id):
    try:
        deleted = banks.delete_bank(LOCAL_USER, bank_id)
    except bank_jobs.BankJobBusy as e:
        # The blueprint guard covers an already-live reservation; this catches
        # the narrower race where a job acquires the Bank after that check.
        return _busy(e)
    if not deleted:
        return jsonify({'error': 'not found'}), 404
    return jsonify({'ok': True})


_BULK_BANK_LIMIT = 500


def _bulk_bank_items(*, edit):
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ValueError('request body must be an object')
    items = data.get('banks')
    if not isinstance(items, list) or not items:
        raise ValueError('banks must be a non-empty list')
    if len(items) > _BULK_BANK_LIMIT:
        raise ValueError(f'banks cannot contain more than {_BULK_BANK_LIMIT} items')
    seen = set()
    normalized = []
    for index, item in enumerate(items):
        if not isinstance(item, dict):
            raise ValueError(f'banks[{index}] must be an object')
        bank_id = item.get('id')
        if (isinstance(bank_id, bool) or not isinstance(bank_id, int)
                or bank_id < 1):
            raise ValueError(f'banks[{index}].id must be a positive integer')
        if bank_id in seen:
            raise ValueError(f'duplicate bank id: {bank_id}')
        seen.add(bank_id)
        instance_id = item.get('instance_id')
        if (not isinstance(instance_id, str) or not instance_id.strip()
                or len(instance_id) > 128):
            raise ValueError(
                f'banks[{index}].instance_id must be a non-empty string '
                'of at most 128 characters')
        allowed = {'id', 'instance_id'}
        out = {'id': bank_id, 'instance_id': instance_id}
        if edit:
            allowed.update(('name', 'keep_separate'))
            if 'name' not in item and 'keep_separate' not in item:
                raise ValueError(f'banks[{index}] has no edit fields')
            if 'name' in item:
                out['name'] = banks.normalize_bank_name(item['name'])
            if 'keep_separate' in item:
                if not isinstance(item['keep_separate'], bool):
                    raise ValueError(
                        f'banks[{index}].keep_separate must be a boolean')
                out['keep_separate'] = item['keep_separate']
        unknown = set(item) - allowed
        if unknown:
            raise ValueError(f'banks[{index}] contains unsupported fields')
        normalized.append(out)
    return normalized


def _bulk_bank_response(results):
    succeeded = sum(bool(row['ok']) for row in results)
    return jsonify({'results': results, 'succeeded': succeeded,
                    'failed': len(results) - succeeded})


def _bulk_failure(item, error, status, *, busy_kind=None):
    result = {'id': item['id'], 'instance_id': item['instance_id'],
              'ok': False, 'error': error, 'status': status}
    if busy_kind:
        result['busy_kind'] = busy_kind
    return result


@bp.post('/banks/bulk-edit')
def banks_bulk_edit():
    try:
        items = _bulk_bank_items(edit=True)
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    results = []
    for item in items:
        try:
            bank = banks.bulk_edit_bank(
                LOCAL_USER, item['id'], item['instance_id'],
                name=item.get('name'), keep_separate=item.get('keep_separate'))
        except bank_jobs.BankJobBusy as e:
            results.append(_bulk_failure(item, str(e), 409, busy_kind=e.kind))
        except banks.BankInstanceMismatch as e:
            results.append(_bulk_failure(item, str(e), 409))
        except banks.BankQueued as e:
            results.append(_bulk_failure(item, str(e), 409, busy_kind='queue'))
        except ValueError as e:
            results.append(_bulk_failure(item, str(e), 400))
        except Exception:
            current_app.logger.exception('bulk Bank edit failed: bank=%s', item['id'])
            banks.db.session.rollback()
            results.append(_bulk_failure(item, 'operation failed', 500))
        else:
            if bank is None:
                results.append(_bulk_failure(item, 'not found', 404))
            else:
                results.append({'id': bank.id, 'instance_id': bank.instance_id,
                                'ok': True, 'name': bank.name,
                                'keep_separate': bool(bank.keep_separate)})
    return _bulk_bank_response(results)


@bp.post('/banks/bulk-delete')
def banks_bulk_delete():
    try:
        items = _bulk_bank_items(edit=False)
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    results = []
    for item in items:
        try:
            deleted = banks.delete_bank(
                LOCAL_USER, item['id'],
                expected_instance_id=item['instance_id'], refuse_queued=True)
        except bank_jobs.BankJobBusy as e:
            results.append(_bulk_failure(item, str(e), 409, busy_kind=e.kind))
        except banks.BankInstanceMismatch as e:
            results.append(_bulk_failure(item, str(e), 409))
        except banks.BankQueued as e:
            results.append(_bulk_failure(item, str(e), 409, busy_kind='queue'))
        except Exception:
            current_app.logger.exception('bulk Bank delete failed: bank=%s', item['id'])
            banks.db.session.rollback()
            results.append(_bulk_failure(item, 'operation failed', 500))
        else:
            if deleted:
                results.append({'id': item['id'],
                                'instance_id': item['instance_id'], 'ok': True})
            else:
                results.append(_bulk_failure(item, 'not found', 404))
    return _bulk_bank_response(results)


@bp.post('/banks/caption-sidecars')
def banks_import_caption_sidecars():
    """Copy same-stem ``.txt`` captions into every empty bank caption.

    Reads the files. Writes only the database. A bank that is busy is counted
    and skipped. See ``import_caption_sidecars``."""
    try:
        result = banks.import_caption_sidecars(LOCAL_USER)
    except bank_jobs.BankJobBusy as e:
        return _busy(e)
    return jsonify({'ok': True, **result})


@bp.post('/bank/<int:bank_id>/relocate')
def bank_relocate(bank_id):
    """Repoint a bank after a move or widen it to an ancestor folder.

    {folder} reports file counts. {folder, confirm: true} applies the change.
    The preview stays readable while a pass runs; only a confirmed write returns
    409. Nothing is ever deleted — a partial match keeps every row and its
    analysis."""
    data = request.get_json(silent=True) or {}
    confirm = bool(data.get('confirm'))
    try:
        if confirm:
            out = banks.relocate_bank(
                LOCAL_USER, bank_id, data.get('folder'), confirm=True)
        else:
            # relocate_bank also owns the write-side busy guard. Calling its
            # read-only primitive directly keeps the preview usable while a job
            # owns the Bank without weakening confirmation.
            out = banks.relocate_preview(LOCAL_USER, bank_id, data.get('folder'))
            out['needs_confirm'] = out['missing'] > 0
            out['applied'] = False
            banks.require_relocate_match(out)
    except bank_jobs.BankJobBusy as e:
        return _busy(e)
    except banks.BankRelocateMismatch as e:
        return jsonify({'error': str(e), **e.preview}), 400
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    return jsonify({'ok': True, **out})


@bp.post('/bank/<int:bank_id>/forget-missing')
def bank_forget_missing(bank_id):
    """Drop the rows whose source file is no longer in the bank's folder — the
    folder-sync warning's OTHER remedy: not a folder that moved (that is 📦
    Move folder…), but files really deleted from it (a downloader that cleans
    up its own intermediates, a sync client, a by-hand tidy). Two-step ON
    PURPOSE: {} only REPORTS a freshly-walked count, {confirm: true} deletes
    those rows. Files on disk are never touched, and an unavailable or
    unreadable folder is refused outright — an unplugged drive must never be
    able to erase a triage. The preview stays readable while a pass runs; only
    a confirmed write returns 409."""
    data = request.get_json(silent=True) or {}
    try:
        if data.get('confirm'):
            out = {**banks.forget_missing(LOCAL_USER, bank_id), 'applied': True}
        else:
            out = {**banks.forget_missing_preview(LOCAL_USER, bank_id),
                   'applied': False}
    except bank_jobs.BankJobBusy as e:
        return _busy(e)
    except banks.BankFolderUnavailable as e:
        return jsonify({'error': str(e)}), 400
    except ValueError as e:
        return jsonify({'error': str(e)}), 404
    return jsonify({'ok': True, **out})


@bp.get('/bank/<int:bank_id>/images')
def bank_images(bank_id):
    args = request.args

    def _int(name):
        v = args.get(name)
        try:
            return int(v) if v not in (None, '') else None
        except ValueError:
            return None

    # subfolder is a STRING facet ('' = bank root), distinct from the int filters.
    subfolder = args.get('subfolder')
    # ids: the "show selected" VIEW — a comma-separated ordered id list that
    # overrides the facets. Present-but-empty means "an empty selection" (0 rows),
    # so distinguish None (no id view) from '' (empty view).
    ids_arg = args.get('ids')
    ids = None
    if ids_arg is not None:
        ids = []
        for tok in ids_arg.split(','):
            tok = tok.strip()
            if tok:
                try:
                    ids.append(int(tok))
                except ValueError:
                    pass
    collection_id = _int('collection_id')
    if args.get('collection_id') is not None:
        if collection_id is None or collection_id < 1:
            return jsonify({'error': 'collection_id must be a positive integer'}), 400
        try:
            bank_collections._collection(LOCAL_USER, bank_id, collection_id)
        except ValueError:
            return jsonify({'error': 'Collection is unavailable. Clear the collection filter.'}), 400
    payload = banks.list_images(
        LOCAL_USER, bank_id,
        identity_id=args.get('identity_id') or None,
        cluster=_int('cluster'), group=_int('group'), style=_int('style'),
        semantic_group=_int('semantic_group'),
        subfolder=subfolder if subfolder is not None else None,
        search=args.get('search') or None,
        exclude=args.get('exclude') or None,
        # 🏷️ chips ticked off one image's caption. Its OWN key, never folded into
        # `search` or `exclude`: two features sharing one payload key is how a
        # filter silently ate a sibling's field once already.
        tags=args.get('tags') or None,
        sort=args.get('sort') or None,
        # WHOLE WD14 tag names. Commas AND groups; a pipe inside a group is OR.
        # Sanitised service-side (_clean_tag_groups).
        # A SEPARATE key from `tags` above for the reason that comment gives:
        # the 🏷️ chips read a caption's words, the 🔖 facets read the tagger's
        # vocabulary, and one key answering both questions is a filter that lies.
        wd14_tags=args.get('wd14_tags') or None,
        ids=ids,
        collection_id=collection_id,
        # ids_only=1 answers {'ids': [...]} for the WHOLE filter in one request —
        # what ▶ Review and "Select all in filter" actually need. Same filters,
        # same sort, same route, so the two answers can never disagree about what
        # the current filter contains.
        ids_only=args.get('ids_only') == '1',
        offset=_int('offset') or 0, limit=_int('limit') or 200,
        **{key: args.getlist(key) for key in banks.MULTI_FACET_VALUES})
    if payload is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify(payload)


@bp.get('/bank/<int:bank_id>/facets')
def bank_facets(bank_id):
    """The chip counters for the CURRENT filter — same query keys as /images.

    Its own route rather than a slice of the workspace payload: that payload is
    also the 2 s job poll, and hanging the filter state off it would re-measure
    every facet twice a second for a question only a filter change can change
    the answer to. Read-only, and each facet is counted with its OWN values
    lifted (see facet_counts)."""
    args = request.args

    def _int(name):
        v = args.get(name)
        try:
            return int(v) if v not in (None, '') else None
        except ValueError:
            return None

    subfolder = args.get('subfolder')
    collection_id = _int('collection_id')
    if args.get('collection_id') is not None:
        try:
            bank_collections._collection(LOCAL_USER, bank_id, collection_id)
        except ValueError:
            return jsonify({'error': 'Collection is unavailable. Clear the collection filter.'}), 400
    out = banks.facet_counts(
        LOCAL_USER, bank_id,
        identity_id=args.get('identity_id') or None,
        cluster=_int('cluster'), group=_int('group'), style=_int('style'),
        semantic_group=_int('semantic_group'),
        subfolder=subfolder if subfolder is not None else None,
        search=args.get('search') or None,
        exclude=args.get('exclude') or None,
        tags=args.get('tags') or None,
        wd14_tags=args.get('wd14_tags') or None,
        collection_id=collection_id,
        **{key: args.getlist(key) for key in banks.MULTI_FACET_VALUES})
    if out is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify(out)


@bp.get('/bank/<int:bank_id>/subfolders')
def bank_subfolders(bank_id):
    payload = banks.subfolders_payload(LOCAL_USER, bank_id)
    if payload is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify(payload)


@bp.get('/bank/<int:bank_id>/folder-exclusions')
def bank_folder_exclusions(bank_id):
    """Nested folders in this bank, and which ones are hidden from curation."""
    payload = banks.folder_exclusion_payload(LOCAL_USER, bank_id)
    if payload is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify(payload)


@bp.put('/bank/<int:bank_id>/folder-exclusions')
def bank_folder_exclusions_save(bank_id):
    """Replace the hidden-folder list. Files and rows stay; the grid stops
    showing what was unchecked."""
    data = request.get_json(silent=True) or {}
    try:
        payload = banks.set_excluded_folders(LOCAL_USER, bank_id, data.get('excluded'))
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    if payload is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify(payload)


def _start(fn, *args, **kwargs):
    """Shared start-a-job envelope: 202 on launch, 409 when busy, 400/503 on
    validation errors."""
    try:
        fn(*args, **kwargs)
    except bank_jobs.BankJobBusy as e:
        return _busy(e)
    except dataset_activity.DatasetActivityBusy as e:
        return jsonify({'error': str(e), 'busy_kind': 'bank_import'}), 409
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    except RuntimeError as e:
        return jsonify({'error': str(e)}), 503
    return jsonify({'ok': True}), 202


def _queued_start(operation, app, user_id, bank_id, *, _reply=None, **options):
    """Return 202 after durable admission. Runtime failures remain in the queue
    for Retry or Remove; invalid submissions still return 400 before admission.
    A busy machine leaves the job pending without starting its service."""
    try:
        position = bank_queue.enqueue_operation(app, user_id, bank_id, operation, options)
    except bank_queue.BankAlreadyQueued as exc:
        return jsonify(error=str(exc), busy_kind=None), 409
    except (ValueError, TypeError) as exc:
        if operation.startswith('folder-'):
            return _folder_person_error(exc)
        return jsonify(error=str(exc)), 400
    except RuntimeError as exc:
        return jsonify(error=str(exc)), 503
    return jsonify(ok=True, queued=True, position=position, operation=operation, **(_reply or {})), 202


def _scope(data):
    """The two keys every pass dialog can send: WHERE to run.

    {statuses:["keep"|"pending"|"reject"]} and {image_ids:[...]}. Both optional;
    a body without them is the request that shipped before the dialogs existed,
    byte for byte. Validation lives in the service (one definition, 400 on a bad
    value) — this only reads the body."""
    return {'statuses': data.get('statuses') or None,
            'ids': data.get('image_ids') or None}


@bp.post('/bank/<int:bank_id>/scan')
def bank_scan(bank_id):
    """Quality pass. {rescan: true} walks every image again; {regroup: true} asks
    for the duplicate grouping whatever the scan finds — that is the 🎚 panel's
    "↻ Re-group duplicates", whose pool is empty on an already-scanned bank."""
    data = request.get_json(silent=True) or {}
    return _queued_start('scan', _app(), LOCAL_USER, bank_id,
                  rescan=bool(data.get('rescan')),
                  regroup=bool(data.get('regroup')), **_scope(data))


@bp.post('/bank/<int:bank_id>/faces')
def bank_faces(bank_id):
    """Face embeddings + person clustering. Takes NO scope on purpose: the
    clusters are one numbering of the whole bank (400 if one is sent anyway)."""
    data = request.get_json(silent=True) or {}
    return _queued_start('faces', _app(), LOCAL_USER, bank_id,
                  device_id=data.get('device_id'))


@bp.post('/bank/<int:bank_id>/score')
def bank_score(bank_id):
    """Score the whole bank. Only rescore=true forces fresh embeddings."""
    data = request.get_json(silent=True) or {}
    if 'style' in data:
        try:
            banks.style_options(data['style'])
        except ValueError as exc:
            return jsonify(error=str(exc)), 400
    return _queued_start('score', _app(), LOCAL_USER, bank_id,
                  **({'style': data['style']} if 'style' in data else {}),
                  rescore=bool(data.get('rescore')),
                  device_id=data.get('device_id'))


@bp.get('/bank/<int:bank_id>/semantic-engine')
def bank_semantic_engine_get(bank_id):
    """Selected image/text space plus the usable cache coverage for this Bank."""
    payload = banks.semantic_engine_info(LOCAL_USER, bank_id)
    if payload is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify(payload)


@bp.patch('/bank/<int:bank_id>/semantic-engine')
def bank_semantic_engine_set(bank_id):
    """Persist ``clip`` or ``siglip2`` for this Bank without deleting either cache."""
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({'error': 'request body must be an object'}), 400
    try:
        payload = banks.set_semantic_engine(LOCAL_USER, bank_id, data.get('engine'))
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    if payload is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify({'ok': True, **payload})


@bp.post('/bank/<int:bank_id>/semantic-index')
def bank_semantic_index(bank_id):
    """Build/resume the selected semantic image cache.

    This is deliberately a whole-Bank partition like ✨ Score: semantic
    near-duplicate grouping cannot mix ids produced from two partial spaces.
    ``rescan`` only discards the selected engine's cache; the other engine and
    the aesthetic CLIP cache are preserved.
    """
    data = request.get_json(silent=True)
    if data is None:
        data = {}
    if not isinstance(data, dict):
        return jsonify({'error': 'request body must be an object'}), 400
    return _queued_start('semantic_index', _app(), LOCAL_USER, bank_id,
                  rescan=bool(data.get('rescan')))


@bp.post('/bank/<int:bank_id>/semantic-dedup')
def bank_semantic_dedup(bank_id):
    """Stage-2 near-duplicates over the Bank's selected semantic engine.

    CPU-only after the engine cache exists. ``threshold`` remains an explicit
    per-run override; default calibration is engine-specific.
    """
    data = request.get_json(silent=True)
    if data is None:
        data = {}
    if not isinstance(data, dict):
        return jsonify({'error': 'request body must be an object'}), 400
    # Keep the raw value: the service owns the single finite [0, 1] validation
    # used by HTTP, pipeline and direct callers. Invalid input must never fall
    # back silently to a permissive default.
    threshold = data.get('threshold')
    # ``force`` skips the "nothing has changed since the last run" shortcut. The
    # shortcut reads state, not pixels, so a file swapped under an unchanged
    # cache is exactly what it cannot see — this is the way out.
    return _queued_start('semantic_dedup', _app(), LOCAL_USER, bank_id,
                  threshold=threshold, force=bool(data.get('force')))


@bp.post('/bank/<int:bank_id>/watermark')
def bank_watermark(bank_id):
    """Overlaid-watermark scan (detector or vision). {rescan:true} re-checks
    scanned rows; {limit:N} is the launch window's "try on a sample first" —
    the first N of the scope by id, deterministic (the 🔤 scan's dial)."""
    data = request.get_json(silent=True) or {}
    # start_watermark has accepted a device since the pass learned to travel;
    # this route simply never passed it on, so "Run on" applied to Launch all
    # and to nothing else. Clicking the same pass by itself stayed on this
    # machine's card with nothing in the UI admitting the difference.
    return _queued_start('watermark', _app(), LOCAL_USER, bank_id,
                  rescan=bool(data.get('rescan')), limit=data.get('limit'),
                  device_id=data.get('device_id'), **_scope(data))


@bp.get('/bank/<int:bank_id>/watermark/preview')
def bank_watermark_preview(bank_id):
    """The 🚩 launch window's result gallery: watermark-family flagged pages
    (not 🔤 text-flagged) with their zones, oldest-id first."""
    try:
        limit = int(request.args.get('limit') or 24)
    except (TypeError, ValueError):
        limit = 24
    payload = banks.watermark_preview(LOCAL_USER, bank_id, limit)
    if payload is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify(payload)


@bp.get('/bank/<int:bank_id>/text/preview')
def bank_text_preview(bank_id):
    """The 🔤 launch window's result gallery: text-flagged pages with their
    zones, oldest-id first (the sample's own deterministic order)."""
    try:
        limit = int(request.args.get('limit') or 24)
    except (TypeError, ValueError):
        limit = 24
    payload = banks.text_preview(LOCAL_USER, bank_id, limit)
    if payload is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify(payload)


@bp.post('/bank/<int:bank_id>/text')
def bank_text_scan(bank_id):
    """🔤 Burned-in text scan (RapidOCR, CPU). Folds the text zones it finds
    into the watermark mask channel so 🧽 Inpaint can repaint them.
    {rescan:true} re-reads scanned rows; dismissed rows are never re-examined.
    {limit:N} is the launch window's "try on a sample first" — only the first
    N rows of the scope, deterministic, so redo re-reads the same sample.
    Same {statuses}/{image_ids} scope dials as every other pass. 202/409/400/503."""
    data = request.get_json(silent=True) or {}
    return _queued_start('text_scan', _app(), LOCAL_USER, bank_id,
                  rescan=bool(data.get('rescan')), limit=data.get('limit'),
                  **_scope(data))


@bp.get('/bank/<int:bank_id>/watermark/levels')
def bank_watermark_levels(bank_id):
    """Where each cleaning level stands: flagged / croppable / left to inpaint /
    already cropped / already inpainted / dismissed / needing a re-scan."""
    payload = banks.watermark_levels(LOCAL_USER, bank_id)
    if payload is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify(payload)


@bp.post('/bank/<int:bank_id>/watermark/crop')
def bank_watermark_crop(bank_id):
    """Level 1 — crop away the border-band watermarks (CPU/PIL, invents no pixel).
    The source folder is never written to: the crop lands in the bank's own
    working copy. 202/409/400.

    Takes the same {statuses}/{image_ids} scope as the other passes — this one
    produces new image files, so being able to aim it is worth more here than
    anywhere else. A body without them is the request that shipped before, byte
    for byte."""
    data = request.get_json(silent=True) or {}
    return _queued_start('watermark_crop', _app(), LOCAL_USER, bank_id,
                  **_scope(data))


@bp.post('/bank/<int:bank_id>/watermark/inpaint')
def bank_watermark_inpaint(bank_id):
    """Level 2 — repaint what is still flagged. {method:'auto'|'lama'|'klein',
    device_id?: 'local'|peer|'api:…' — Klein renders only; LaMa stays local,
    target?: 'all'|'text'|'watermark' — which flagged family to repaint}.
    202/409/400/503 (503 carries the actionable reason: engine missing, GPU busy).

    Takes the same {statuses}/{image_ids} scope as the other passes. A body
    without them repaints exactly what it repainted before. clean_selected=true
    requires image_ids and repaints that explicit selection before any scan."""
    data = request.get_json(silent=True) or {}
    return _queued_start('watermark_inpaint', _app(), LOCAL_USER, bank_id,
                  method=data.get('method', 'auto'),
                  device_id=data.get('device_id'),
                  target=data.get('target', 'all'),
                  clean_selected=data.get('clean_selected', False),
                  klein_model=(data.get('klein_model') or '').strip() or None,
                  **_scope(data))


@bp.post('/bank/<int:bank_id>/watermark/klein-compare')
def bank_watermark_klein_compare(bank_id):
    """The bank half of "compare Klein models before the batch" — same service,
    same contract as the dataset route, on the bank's own flagged rows. The
    sample path goes through resolved_image_path (the one resolver every bank
    reader must use), so a previously cleaned image is compared on what the
    user actually sees."""
    bank = banks.get_bank(LOCAL_USER, bank_id)
    if not bank:
        return jsonify({'error': 'not found'}), 404
    data = request.get_json(silent=True) or {}
    from ..models import BankImage
    from ..services import watermark_klein
    flagged = (BankImage.query
               .filter_by(bank_id=bank_id, watermark_state='detected')
               .order_by(BankImage.id.asc()).all())
    rows = [(r.id, r.relpath, banks.resolved_image_path(bank, r),
             r.watermark_regions, r.watermark_bbox)
            for r in flagged]
    out = watermark_klein.run_compare(
        LOCAL_USER, rows, model=data.get('model'),
        image_id=data.get('image_id'), seed=data.get('seed'))
    return jsonify(out), 200


@bp.post('/bank/<int:bank_id>/watermark/undo')
def bank_watermark_undo(bank_id):
    """Restore originals for {image_ids} (empty = all) and re-flag them."""
    data = request.get_json(silent=True) or {}
    try:
        n = banks.undo_watermark_clean(LOCAL_USER, bank_id,
                                       data.get('image_ids') or None)
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    return jsonify({'ok': True, 'restored': n})


@bp.post('/bank/<int:bank_id>/image/<int:image_id>/duplicate')
def bank_image_duplicate(bank_id, image_id):
    try:
        new_id = banks.duplicate_image(LOCAL_USER, bank_id, image_id)
    except banks.BankSourceReadOnly:
        raise
    except (OSError, ValueError):
        return jsonify({'error': 'Could not copy the image. Check the source folder and free space.'}), 400
    if new_id is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify({'ok': True, 'id': new_id}), 201


@bp.post('/bank/<int:bank_id>/image/<int:image_id>/crop')
def bank_image_crop(bank_id, image_id):
    """✂ Cut ONE bank image to {x, y, w, h}, in the pixels of the image as the
    editor displayed it — the Bank's half of the dataset route of the same name,
    with the same body and the same meaning.

    Synchronous: it only writes one blob of ours. Nothing is resampled (a bank is
    upstream of the training resolution — see the service docstring).
    400 = unusable box · 404 = unknown bank/image · 409 = a pass holds the bank."""
    data = request.get_json(silent=True) or {}
    try:
        result = banks.crop_image(LOCAL_USER, bank_id, image_id,
                                  data['x'], data['y'], data['w'], data['h'])
    except KeyError:
        return jsonify({'error': 'x, y, w and h are required'}), 400
    except bank_jobs.BankJobBusy as e:
        return _busy(e)
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    if result is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify({'ok': True, **result})


@bp.post('/bank/<int:bank_id>/trim-borders')
def bank_trim_borders(bank_id):
    """Trim selected images inline or start a pass over all flagged images."""
    data = request.get_json(silent=True) or {}
    try:
        if not data.get('image_ids'):
            total = banks.start_trim_borders(_app(), LOCAL_USER, bank_id)
            return jsonify({'ok': True, 'total': total}), 202
        result = banks.trim_borders(
            LOCAL_USER, bank_id, data['image_ids'],
            after_id=data.get('after_id') or 0, limit=data.get('limit') or 25)
    except bank_jobs.BankJobBusy as e:
        return _busy(e)
    except (ValueError, TypeError) as e:
        return jsonify({'error': str(e)}), 400
    return jsonify({'ok': True, **result})


@bp.post('/bank/<int:bank_id>/edits/undo')
def bank_edits_undo(bank_id):
    data = request.get_json(silent=True) or {}
    try:
        result = banks.undo_edits(LOCAL_USER, bank_id, data.get('image_ids') or None)
    except bank_jobs.BankJobBusy as e:
        return _busy(e)
    except (ValueError, TypeError) as e:
        return jsonify({'error': str(e)}), 400
    return jsonify({'ok': True, **result})


@bp.post('/bank/<int:bank_id>/edits/revert')
def bank_edits_revert(bank_id):
    """Drop the bank-side ✂ crop / ✨ improve of {image_ids} (empty = all) and go
    back to the image the bank started from. Synchronous — like the watermark
    undo, it only deletes blobs we made ourselves."""
    data = request.get_json(silent=True) or {}
    try:
        result = banks.revert_edits(LOCAL_USER, bank_id,
                                    data.get('image_ids') or None)
    except bank_jobs.BankJobBusy as e:
        return _busy(e)
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    return jsonify({'ok': True, **result})


@bp.post('/bank/<int:bank_id>/improve')
def bank_improve(bank_id):
    """✨ Upscale & improve the images in scope, in the Bank itself.

    {engine: 'klein'|'seedvr2'} — absent = the improve.engine setting, exactly
    like the dataset lane. Takes the same {statuses}/{image_ids} scope as every
    other pass; this one spends GPU-minutes per image, so aiming it matters more
    here than anywhere else.

    A redo requires selected images. A non-empty prompt uses Klein and redoes
    the selection, even if the images already have an improve edit.

    202 after queuing · 409 when already queued OR an engine is missing (the body
    then carries the itemized assets and the auto-download that was started, the
    same structured refusal the dataset routes return) · 400 on an empty pool.
    A busy GPU leaves the job pending; execution rechecks the pool and engine."""
    data = request.get_json(silent=True) or {}
    gate = _require_no_stalled_comfyui()
    if gate:
        return gate
    scope = _scope(data)
    prompt = data.get('prompt', '')
    if not isinstance(prompt, str):
        return jsonify(error='prompt must be a string'), 400
    prompt = prompt.strip()
    if len(prompt) > 1000:
        return jsonify(error='prompt must be 1000 characters or fewer'), 400
    if prompt and not scope['ids']:
        return jsonify(error='Klein Edit requires image_ids'), 400
    if prompt:
        scope.update(prompt=prompt, redo=True)
    elif scope['ids'] and data.get('redo') is True:
        scope['redo'] = True
    engine = 'klein' if prompt else (data.get('engine') or '').strip() or None
    # Preserve the install/recovery response without reserving the GPU or
    # starting a pass before the queue grants its turn.
    from ..services import face_dataset_service as fds
    try:
        banks.improve_scope(LOCAL_USER, bank_id, **scope)
        engine = fds.resolve_improve_engine(engine)
        device_id = banks.improve_device(engine, data.get('device_id'))
    except Exception as exc:
        engine_error = _improve_engine_error(exc)
        if engine_error:
            return engine_error
        if isinstance(exc, (ValueError, RuntimeError)):
            return jsonify(error=str(exc)), 400 if isinstance(exc, ValueError) else 503
        raise
    return _queued_start('improve', _app(), LOCAL_USER, bank_id, engine=engine, device_id=device_id, **scope)


@bp.put('/bank/<int:bank_id>/image/<int:image_id>/watermark-regions')
def bank_image_watermark_regions(bank_id, image_id):
    """Replace one flagged image's hand-drawn watermark mask — the Bank's half of
    the dataset route of the same name (same payload, same validator, same
    meaning). {regions: null} drops the override and goes back to the detected
    box; {regions: []} is an explicit empty mask (nothing gets repainted).
    400 = illegal mask · 404 = unknown bank/image · 409 = no longer flagged."""
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or 'regions' not in data:
        return jsonify({'error': 'regions is required'}), 400
    try:
        result = banks.set_watermark_regions(LOCAL_USER, bank_id, image_id,
                                             data['regions'])
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    except RuntimeError as e:
        # A 409 that is NOT the "bank is occupied" refusal — it is a state
        # conflict on one row (already cleaned/dismissed elsewhere, or by another
        # tab). Labelled like the busy one so a caller can tell them apart
        # instead of matching on our sentence.
        return jsonify({'error': str(e), 'conflict': 'not_flagged'}), 409
    if result is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify({'ok': True, **result})


@bp.post('/bank/<int:bank_id>/watermark/dismiss')
def bank_watermark_dismiss(bank_id):
    """Rule {image_ids} NOT watermarked — they leave both cleaning levels and are
    never re-flagged by a later scan."""
    data = request.get_json(silent=True) or {}
    try:
        n = banks.dismiss_watermarks(LOCAL_USER, bank_id, data.get('image_ids'))
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    return jsonify({'ok': True, 'dismissed': n})


@bp.post('/bank/<int:bank_id>/framing')
def bank_framing(bank_id):
    """Classify every non-rejected image by shot type (face/bust/body/back),
    reusing the dataset Qwen3-VL classifier. {rescan:true} re-classifies scanned
    rows. 202/409/503."""
    data = request.get_json(silent=True) or {}
    return _queued_start('framing', _app(), LOCAL_USER, bank_id,
                  rescan=bool(data.get('rescan')),
                  **{key: data[key] for key in ('auto_crop', 'min_crop_confidence') if key in data},
                  device_id=data.get('device_id'), **_scope(data))


@bp.post('/bank/<int:bank_id>/tags')
def bank_tags(bank_id):
    """🏷️ Tag every non-rejected image with the local WD14 classifier, so the bank
    can be filtered by what is in the pictures without a captioning pass first.
    Captions are never written. {rescan:true} re-tags already-tagged rows;
    {threshold} overrides the configured confidence cut for this run only.
    No device_id: this pass is local-only (see banks.LOCAL_ONLY_STEPS).
    202/409/503."""
    data = request.get_json(silent=True) or {}
    return _queued_start('tags', _app(), LOCAL_USER, bank_id,
                  rescan=bool(data.get('rescan')),
                  threshold=data.get('threshold'))


@bp.get('/bank/<int:bank_id>/tags/facets')
def bank_tag_facets(bank_id):
    """Every tag present in the bank with its non-rejected image count, most
    common first — what the facet dropdowns are built from. Separate from the
    bank payload on purpose: that one is polled every couple of seconds and this
    answer only moves when the tag pass does. 404 when the bank is gone."""
    payload = banks.tag_facets_payload(LOCAL_USER, bank_id)
    if payload is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify(payload)


@bp.post('/bank/<int:bank_id>/medium')
def bank_medium(bank_id):
    """Classify images by medium from the CLIP vectors cached by ✨ Score.

    The calibrated prompt set remains CLIP-specific even when this Bank selects
    SigLIP2 for its general semantic tools. ``rescan`` recomputes verdicts.
    """
    data = request.get_json(silent=True) or {}
    return _queued_start('medium', _app(), LOCAL_USER, bank_id,
                  rescan=bool(data.get('rescan')), **_scope(data))


@bp.post('/bank/<int:bank_id>/angles')
def bank_angles(bank_id):
    """Measure the head ANGLE of the images that were face-scanned before the
    pass persisted it — an opt-in backfill, never automatic. Re-runs the face
    detector on those rows ONLY, writes nothing but the yaw, and leaves the
    person clusters untouched. 202/409/503; 400 when there is nothing to
    backfill."""
    data = request.get_json(silent=True) or {}
    return _queued_start('angles', _app(), LOCAL_USER, bank_id,
                  angles_only=True, **_scope(data))


@bp.get('/bank/<int:bank_id>/activity')
def bank_activity(bank_id):
    """The live job alone — what the progress banner and its Stop button need.

    Deliberately NOT the workspace payload: that one runs ~60 bank-wide
    aggregates and is polled every 2 s while a pass runs, which is exactly when
    it is slowest. This route reads one indexed row and an in-memory job
    snapshot, so the banner keeps arriving on a 50 000-image bank. No source
    folder re-walk either — this is the poll, not the open."""
    payload = banks.bank_activity(LOCAL_USER, bank_id)
    if payload is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify(payload)


@bp.get('/bank/<int:bank_id>/coverage')
def bank_coverage(bank_id):
    """Read-only coverage advice (idea by @antonp): what the kept set leans on and
    what's thin for a good LoRA, from data the passes already computed. 404 when
    the bank is gone."""
    payload = banks.coverage(LOCAL_USER, bank_id)
    if payload is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify(payload)


@bp.post('/bank/<int:bank_id>/caption')
def bank_caption(bank_id):
    """Caption a selection (image_ids) or every non-rejected image, reusing the
    dataset caption engines. {force:true} re-captions already-captioned rows.
    {vocabulary} picks the register ('explicit'|'clinical'|'safe') and {length} the
    size preset ('concise'|'detailed', absent = standard) — same lane as the dataset
    caption; invalid → 400.

    {backend} ('auto'|'joycaption'|'qwen3vl'|'ollama') and {ollama_model} override the engine
    and the vision model for THIS run only, without touching the global settings —
    same keys and same validation as the dataset caption options. {statuses} picks
    the scope: any combination of "keep" / "pending" / "reject". "reject" aims the
    pass at the bin — reachable only by asking for it by name, never part of the
    default. Every one of these keys is optional, and a body without them runs
    exactly the pass that ran before they existed.

    {force:true} SPARES the captions a human wrote or corrected (caption_origin =
    'asserted'); {include_asserted:true} is the explicit opt-out that rewrites those
    too. Its default is False and it is meaningless without force — the destructive
    reading of this endpoint is never the one you get by omitting a key.
    202/409/503/400."""
    data = request.get_json(silent=True) or {}
    return _queued_start('caption', _app(), LOCAL_USER, bank_id,
                  ids=data.get('image_ids') or None, force=bool(data.get('force')),
                  vocabulary=data.get('vocabulary') or None,
                  length=data.get('length') or None,
                  device_id=data.get('device_id'),
                  backend=data.get('backend') or None,
                  ollama_model=data.get('ollama_model'),
                  statuses=data.get('statuses') or None,
                  include_asserted=bool(data.get('include_asserted')))


@bp.post('/bank/<int:bank_id>/image/<int:image_id>/caption/preview')
def bank_image_caption_preview(bank_id, image_id):
    """🧪 Caption Lab: run ONE candidate config on ONE bank image and return the
    caption WITHOUT writing it. The Bank's half of the dataset route of the same name,
    with the same body ({backend, ollama_model, vocabulary, length, instructions}) and
    the same meaning — both call one shared bench (face_dataset_service.
    preview_caption_path), so a candidate cannot mean two things.

    Synchronous, and it holds the bank for its duration under the 'caption' kind: the
    bench owns the GPU while it runs, and ▶ Stop / POST /bank/<id>/cancel aborts it at
    the image boundary like any pass.
    400 = bad config · 404 = unknown bank/image · 409 = a pass holds the bank · 503 = GPU
    held by training or another vision task."""
    data = request.get_json(silent=True)
    if data is None:
        data = {}
    elif not isinstance(data, dict):
        return jsonify({'error': 'JSON body must be an object'}), 400
    # 404 for an unknown BANK, like the dataset twin (datasets.py checks the container
    # first). Without this the service's ValueError('bank not found') surfaced as a 400,
    # so the same mistake answered 404 on one surface and 400 on the other.
    if banks.get_bank(LOCAL_USER, bank_id) is None:
        return jsonify({'error': 'not found'}), 404
    try:
        result = banks.preview_caption(
            LOCAL_USER, bank_id, image_id,
            backend=data.get('backend'), ollama_model=data.get('ollama_model', ''),
            vocabulary=data.get('vocabulary'), length=data.get('length'),
            instructions=data.get('instructions'))
    except bank_jobs.BankJobBusy as e:
        # BEFORE _map_error, and not for the reason one would guess: BankJobBusy derives
        # from Exception, NOT RuntimeError, so _map_error does not recognise it at all and
        # would RE-RAISE it. Caught here so the refusal is a 409 carrying `busy_kind` —
        # the machine-readable half the UI refuses the click in the user's words with.
        return _busy(e)
    except Exception as e:  # noqa: BLE001 — _map_error re-raises what it cannot map
        return _map_error(e)
    if result is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify({'ok': True, **result})


@bp.put('/bank/<int:bank_id>/image/<int:image_id>/caption')
def bank_image_caption(bank_id, image_id):
    """Write ONE bank image's caption by hand. {caption: "..."} — an empty string
    clears it. The text lands stamped 'asserted', so a forced 🔄 Re-caption spares it
    unless the user ticks the include-asserted opt-out.

    Synchronous: it writes one row of ours, like the crop and the watermark undo.
    400 = bad body · 404 = unknown bank/image · 409 = a pass holds the bank."""
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({'error': 'JSON body must be an object'}), 400
    if banks.get_bank(LOCAL_USER, bank_id) is None:
        return jsonify({'error': 'not found'}), 404
    try:
        result = banks.set_image_caption(LOCAL_USER, bank_id, image_id,
                                         data.get('caption'))
    except bank_jobs.BankJobBusy as e:
        return _busy(e)
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    if result is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify({'ok': True, **result})


@bp.post('/bank/<int:bank_id>/caption-sidecars')
def bank_import_caption_sidecars(bank_id):
    """Copy same-stem ``.txt`` captions into this bank's empty captions.

    A caption already stored is left as it is. The ``.txt`` files are only
    read. Imported text is stamped ``asserted``, so a later caption pass skips
    it. 404 = unknown bank. 409 = a pass holds the bank."""
    if banks.get_bank(LOCAL_USER, bank_id) is None:
        return jsonify({'error': 'not found'}), 404
    try:
        result = banks.import_caption_sidecars(LOCAL_USER, bank_id)
    except bank_jobs.BankJobBusy as e:
        return _busy(e)
    except ValueError as e:
        msg = str(e)
        return jsonify({'error': msg}), 404 if msg == 'bank not found' else 400
    return jsonify({'ok': True, **result})


@bp.get('/bank/<int:bank_id>/scenes')
def bank_scenes(bank_id):
    """The bank's captions as ORDERED scene cards — served raw so a generation
    panel can offer them as a prompt batch without going through a dataset.
    Read-only: no GPU, no writes, answers while a pass is running.
    ?statuses=keep,pending scopes like the caption pass. 404 on a missing bank."""
    raw = (request.args.get('statuses') or '').strip()
    statuses = [s for s in (p.strip() for p in raw.split(',')) if s] or None
    try:
        payload = banks.export_scene_captions(LOCAL_USER, bank_id, statuses=statuses)
    except ValueError as e:
        msg = str(e)
        return jsonify({'error': msg}), 404 if msg == 'bank not found' else 400
    return jsonify(payload)


@bp.post('/bank/<int:bank_id>/pipeline')
def bank_pipeline(bank_id):
    """Launch the chained "Launch all" triage pipeline. Body: {steps:[...],
    reject_flags:[...], resolve_dups:bool}. 202/409/400 — every step's own
    prerequisite is checked INSIDE the job (a missing extra skips that step,
    it never fails the launch)."""
    data = request.get_json(silent=True) or {}
    return _queued_start('pipeline', _app(), LOCAL_USER, bank_id,
                  steps=data.get('steps') or None,
                  reject_flags=data.get('reject_flags') or None,
                  resolve_dups=bool(data.get('resolve_dups')),
                  device_id=data.get('device_id'))


@bp.post('/bank/<int:bank_id>/queue')
def bank_queue_add(bank_id):
    """Add this bank's "Launch all" run to the cross-bank queue instead of
    starting it now. Same body as /pipeline. 202 on enqueue, 409 when the bank
    is already queued, 400 on an empty/invalid step list, 404 when the bank is
    gone."""
    if banks.get_bank(LOCAL_USER, bank_id) is None:
        return jsonify({'error': 'not found'}), 404
    data = request.get_json(silent=True) or {}
    try:
        position = bank_queue.enqueue(
            _app(), LOCAL_USER, bank_id,
            steps=data.get('steps') or None,
            reject_flags=data.get('reject_flags') or None,
            resolve_dups=bool(data.get('resolve_dups')),
            device_id=data.get('device_id'))
    except bank_queue.BankAlreadyQueued as e:
        # Same 409 SHAPE as _busy() even though no pass holds the bank: the UI
        # reads busy_kind to decide whether it can reword the refusal in the
        # user's vocabulary, and an unlabelled 409 is the one case it cannot.
        # None says "occupied, but not by a running pass" — the server sentence
        # ("already in the queue") is then the right thing to show.
        return jsonify({'error': str(e), 'busy_kind': None}), 409
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    return jsonify({'ok': True, 'position': position}), 202


@bp.get('/bank-queue')
def bank_queue_list():
    """The cross-bank queue: which bank is running and what is lined up behind
    it, so the Banks page can show and manage the queue."""
    return jsonify(bank_queue.snapshot())


@bp.post('/bank-queue/<int:bank_id>/retry')
def bank_queue_retry(bank_id):
    try:
        return jsonify(ok=bank_queue.retry(_app(), bank_id))
    except ValueError as exc:
        return jsonify(error=str(exc)), 400
    except Exception:
        return jsonify(error='The retry could not be saved. Check storage and retry.'), 503


@bp.delete('/bank-queue/<int:bank_id>')
def bank_queue_remove(bank_id):
    """Drop a bank from the queue; cancels its live pipeline if it is the one
    currently running. 404 when the bank wasn't queued."""
    if not bank_queue.cancel(bank_id):
        return jsonify({'error': 'not queued'}), 404
    return jsonify({'ok': True})


@bp.post('/bank-queue/all')
def bank_queue_all():
    """Queue banks with pending work in the requested archive scope.

    Always 202, even when nothing was eligible: nothing was refused — there was
    simply nothing to do, and a 4xx there would read as an error. The body
    carries what really happened per bank ({queued, skipped}) so the toast is
    built from the SERVER's counts; a client/server disagreement is then
    reported rather than hidden behind a number the client guessed.

    Still one bank at a time per machine — this queues twelve entries, it does
    not start twelve runs. Everything aimed at this machine is one lane."""
    data = request.get_json(silent=True) or {}
    archived = data.get('archived')
    if archived is not None and not isinstance(archived, bool):
        return jsonify({'error': 'archived must be a boolean'}), 400
    try:
        # Eligibility is "has pending work for a selected pass", not "has
        # undecided images". The old rule hid a fully triaged bank that had
        # never had a face pass — the exact bank worth re-targeting.
        skip_completed = data.get('skip_completed', True) is not False
        bank_ids = banks.banks_needing_work(LOCAL_USER, data.get('steps'),
                                            skip_completed=skip_completed)
        if archived is not None and bank_ids:
            from ..models import ImageBank
            scope = ImageBank.query.filter_by(user_id=LOCAL_USER, archived=archived)
            bank_ids = [row.id for row in scope.with_entities(ImageBank.id)
                        .filter(ImageBank.id.in_(bank_ids)).order_by(ImageBank.id)]
        out = bank_queue.enqueue_many(
            _app(), LOCAL_USER, bank_ids,
            steps=data.get('steps'), reject_flags=data.get('reject_flags'),
            resolve_dups=bool(data.get('resolve_dups')),
            device_id=data.get('device_id'),
            # Default ON: the client omitting it must get the narrowing, or an
            # older tab silently re-runs every finished pass.
            skip_completed=skip_completed)
    except ValueError as e:
        # The step list is sanitized before anything is enqueued, so this cannot
        # leave a half-queued queue behind.
        return jsonify({'error': str(e)}), 400
    return jsonify({'ok': True, 'eligible': len(bank_ids), **out}), 202


@bp.post('/bank/<int:bank_id>/keep-separate')
def bank_keep_separate(bank_id):
    """Opt one bank out of (or back into) name grouping.

    A property of the BANK, not of the group: it survives a rename away and
    back, because auto-clearing it on rename would silently re-group a bank the
    user had explicitly separated."""
    data = request.get_json(silent=True) or {}
    try:
        value = bank_groups.set_keep_separate(LOCAL_USER, bank_id,
                                              data.get('keep_separate'))
    except ValueError:
        return jsonify({'error': 'not found'}), 404
    return jsonify({'ok': True, 'keep_separate': value})


@bp.post('/bank-group/<int:bank_id>/queue')
def bank_group_queue(bank_id):
    """Queue every bank in ``bank_id``'s group — one entry PER BANK.

    The member list comes from the SERVER (bank_groups.member_ids), never from
    the request: a stale card — a rename in another tab, a bank deleted a second
    ago — would otherwise queue banks that no longer share a name. A group card
    is a display device, and the queue keeps it one: however the members are
    spread over machines, only ever one of them runs at a time (bank_queue's
    _unit_of), or that single card would show two conflicting states."""
    data = request.get_json(silent=True) or {}
    try:
        members = bank_groups.member_ids(LOCAL_USER, bank_id, archived=data.get('archived'))
        if not members:
            return jsonify({'error': 'not found'}), 404
        out = bank_queue.enqueue_many(
            _app(), LOCAL_USER, members,
            steps=data.get('steps'), reject_flags=data.get('reject_flags'),
            resolve_dups=bool(data.get('resolve_dups')),
            device_id=data.get('device_id'),
            # Default ON: the client omitting it must get the narrowing, or an
            # older tab silently re-runs every finished pass.
            skip_completed=data.get('skip_completed', True) is not False)
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    return jsonify({'ok': True, 'members': members, **out}), 202


@bp.post('/bank-group/<int:bank_id>/promote')
def bank_group_promote(bank_id):
    """Promote every KEPT image of a name group into one dataset.

    No `image_ids`: a group card has no grid selection — this is "everything
    kept in this group that is not already there". Members are walked one after
    another into the same dataset, and cross-bank duplicates are collapsed by
    the import's own dedupe. 409 when ANY member has a live job: a half-done
    group promotion is not something the user can reason about."""
    data = request.get_json(silent=True) or {}
    try:
        dataset_id = int(data.get('dataset_id'))
    except (TypeError, ValueError):
        return jsonify({'error': 'dataset_id is required'}), 400
    return _start(banks.start_group_promote, _app(), LOCAL_USER, bank_id,
                  dataset_id, archived=data.get('archived'))


@bp.post('/bank-queue/clear')
def bank_queue_clear():
    """Empty the whole queue (and cancel the running pipeline).

    ``{"pending_only": true}`` removes only the waiting banks and leaves the
    running pipeline alone: the panel's "Clear waiting". Anything else keeps the
    old whole-queue behaviour, so an older tab still gets what it asked for."""
    data = request.get_json(silent=True)
    pending_only = isinstance(data, dict) and data.get('pending_only') is True
    removed = bank_queue.clear(pending_only=pending_only)
    return jsonify({'ok': True, 'removed': removed})


@bp.post('/bank/<int:bank_id>/promote')
def bank_promote(bank_id):
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({'error': 'JSON body must be an object'}), 400
    try:
        dataset_id = dataset_activity.normalize_dataset_id(data.get('dataset_id'))
        image_ids = _promotion_ids(bank_id, data)
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    return _start(banks.start_promote, _app(), LOCAL_USER, bank_id,
                  image_ids, dataset_id)


@bp.post('/bank/<int:bank_id>/promote-to-bank')
def bank_promote_to_bank(bank_id):
    """⬆ Promote's SECOND destination: copy the selection into a brand-new bank
    instead of a dataset — isolating candidates out of a big dump without
    committing them to a training container. Same shape as /bank/from-dataset:
    202 + background job, and the new bank's id back so the UI can jump to the
    bank being filled. Empty image_ids = every kept image.

    The files are COPIED: banks never share theirs, and the app rewrites images
    in place, so anything cheaper would make the two banks one at the first
    re-crop. 409 while another pass runs on the SOURCE bank."""
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({'error': 'JSON body must be an object'}), 400
    try:
        new_id = banks.start_bank_promote(_app(), LOCAL_USER, bank_id,
                                          _promotion_ids(bank_id, data),
                                          data.get('name'))
    except bank_jobs.BankJobBusy as e:
        return _busy(e)
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    return jsonify({'ok': True, 'id': new_id}), 202


@bp.post('/bank/<int:bank_id>/promote-to-new-dataset')
def bank_promote_to_new_dataset(bank_id):
    """⬆ Promote's THIRD destination: create the dataset AND promote into it.

    Accepts the same kind, folder category, target model and fidelity as new
    image Datasets; an omitted model or fidelity keeps the creation default.

    Like /promote-to-bank this cannot use the shared _start envelope, because it
    has to hand back the new id. 409 while another pass runs on the SOURCE bank,
    and in that case nothing is created — the busy check happens before the
    dataset row does, and a lost race discards it."""
    data = request.get_json(silent=True) or {}
    try:
        new_id = banks.start_new_dataset_promote(
            _app(), LOCAL_USER, bank_id, _promotion_ids(bank_id, data) or [],
            data.get('name'), data.get('trigger_word'), kind=data.get('kind'),
            concept_desc=data.get('concept_desc'), folder_category=data.get('folder_category'),
            train_type=data.get('train_type'), fidelity=data.get('fidelity'))
    except bank_jobs.BankJobBusy as e:
        return _busy(e)
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    from .training import apply_starting_preset
    apply_starting_preset(LOCAL_USER, new_id)
    return jsonify({'ok': True, 'id': new_id}), 202


@bp.get('/bank/<int:bank_id>/selection-size')
def bank_selection_size(bank_id):
    """How many images a promotion would copy and what they WEIGH — the number
    the confirmation shows before the click. ?ids=1,2,3 for a selection, absent
    for every kept image. Images are ~300 KB apiece so this is usually a
    footnote; video is three orders of magnitude above, which is exactly why the
    dialog states the measured figure instead of assuming one."""
    raw = request.args.get('ids')
    try:
        tokens = [part.strip() for part in raw.split(',') if part.strip()] \
            if raw else []
        if any(not token.isascii() or not token.isdigit() for token in tokens):
            raise ValueError('ids must be positive integers')
        ids = banks._normalize_promotion_ids([int(token) for token in tokens])
        out = banks.selection_size(LOCAL_USER, bank_id, ids)
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    if out is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify(out)


@bp.get('/bank/<int:bank_id>/promotable')
def bank_promotable(bank_id):
    """How many kept images 'promote all' would copy into ?dataset_id right now
    — the honest count for the promote modal (per-target: images already on
    OTHER datasets still count)."""
    try:
        dataset_id = dataset_activity.normalize_dataset_id(
            request.args.get('dataset_id'))
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    n = banks.promotable_count(LOCAL_USER, bank_id, dataset_id)
    if n is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify({'count': n})


@bp.post('/bank/<int:bank_id>/cancel')
def bank_cancel(bank_id):
    queued = bank_queue.state_for(bank_id)
    if queued and queued['state'] == 'running':
        return jsonify(ok=bank_queue.cancel(bank_id))
    stopped = bank_jobs.cancel(bank_id)
    return jsonify(ok=stopped or (bank_queue.cancel(bank_id) if queued else False))


@bp.get('/bank/<int:bank_id>/dup-groups')
def bank_dup_groups(bank_id):
    try:
        offset = int(request.args.get('offset') or 0)
        limit = int(request.args.get('limit') or 50)
    except ValueError:
        offset, limit = 0, 50
    payload = banks.dup_groups_payload(LOCAL_USER, bank_id,
                                       offset=offset, limit=limit)
    if payload is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify(payload)


@bp.post('/bank/<int:bank_id>/dups/resolve')
def bank_dups_resolve(bank_id):
    data = request.get_json(silent=True) or {}
    strategy = data.get('strategy') or 'best'
    if strategy not in ('best', 'first'):
        return jsonify({'error': 'strategy must be best or first'}), 400
    try:
        out = banks.resolve_dups(LOCAL_USER, bank_id, strategy=strategy,
                                 group=data.get('group'),
                                 keep_ids=data.get('keep_ids'),
                                 respect_existing_keep=False,
                                 **({'expected_ids': data['expected_ids']} if 'expected_ids' in data else {}))
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    return jsonify({'ok': True, **out})


@bp.post('/bank/<int:bank_id>/dups/distinct')
def bank_dups_distinct(bank_id):
    """≠ — "this group is not duplicates". Keeps every copy and stops proposing
    the group; ``restore: true`` takes it back (for one group, or for the whole
    bank when no group is named)."""
    data = request.get_json(silent=True) or {}
    return _distinct_action(bank_id, data, banks.mark_group_distinct,
                            banks.restore_distinct, BankImage.dup_group)


@bp.post('/bank/<int:bank_id>/semantic-dups/distinct')
def bank_semantic_dups_distinct(bank_id):
    """bank_dups_distinct for stage 2 (semantic near-duplicates)."""
    data = request.get_json(silent=True) or {}
    return _distinct_action(bank_id, data, banks.mark_semantic_group_distinct,
                            banks.restore_distinct, BankImage.semantic_dup_group)


def _distinct_action(bank_id, data, mark, restore, col):
    """The ≠ pair of verbs, shared by both stages — they differ only in the column
    the group id is read from, exactly like the resolve pair above."""
    restoring = bool(data.get('restore'))
    group = data.get('group')
    # A group id is a NUMBER. Left to int() alone, {"group": true} became group 1
    # — a veto on a group the caller never named — and {"group": {}} raised a
    # TypeError that int()'s ValueError guard below does not catch, so a 500.
    # bool is rejected explicitly because it IS an int in Python.
    if group is not None and (isinstance(group, bool)
                              or not isinstance(group, (int, str))):
        return jsonify({'error': 'group must be a group id'}), 400
    if not restoring and group is None:
        # There is no "mark every group distinct": ≠ is a judgement about ONE
        # group's copies, and a bulk form of it would silently answer questions
        # the user has not looked at.
        return jsonify({'error': 'group is required'}), 400
    try:
        if restoring:
            out = restore(LOCAL_USER, bank_id,
                          group=None if group is None else int(group), col=col)
        else:
            out = mark(LOCAL_USER, bank_id, int(group),
                       **({'expected_ids': data['expected_ids']} if 'expected_ids' in data else {}))
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    return jsonify({'ok': True, **out})


@bp.get('/bank/<int:bank_id>/semantic-dup-groups')
def bank_semantic_dup_groups(bank_id):
    try:
        offset = int(request.args.get('offset') or 0)
        limit = int(request.args.get('limit') or 50)
    except ValueError:
        offset, limit = 0, 50
    payload = banks.semantic_dup_groups_payload(LOCAL_USER, bank_id,
                                                offset=offset, limit=limit)
    if payload is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify(payload)


@bp.get('/bank/<int:bank_id>/style-groups')
def bank_style_groups(bank_id):
    payload = banks.style_groups_payload(LOCAL_USER, bank_id)
    if payload is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify(payload)


@bp.post('/bank/<int:bank_id>/style-groups/regroup')
def bank_regroup_styles(bank_id):
    try:
        payload = banks.regroup_styles(LOCAL_USER, bank_id, request.get_json(silent=True))
    except bank_jobs.BankJobBusy as exc:
        return _busy(exc)
    except ValueError as exc:
        return jsonify(error=str(exc)), 400
    if payload is None:
        return jsonify(error='not found'), 404
    return jsonify(payload)


@bp.post('/bank/<int:bank_id>/semantic-dups/resolve')
def bank_semantic_dups_resolve(bank_id):
    data = request.get_json(silent=True) or {}
    strategy = data.get('strategy') or 'best'
    if strategy not in ('best', 'first'):
        return jsonify({'error': 'strategy must be best or first'}), 400
    try:
        out = banks.resolve_semantic_dups(LOCAL_USER, bank_id, strategy=strategy,
                                          group=data.get('group'),
                                          keep_ids=data.get('keep_ids'),
                                          respect_existing_keep=False,
                                          **({'expected_ids': data['expected_ids']} if 'expected_ids' in data else {}))
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    return jsonify({'ok': True, **out})


@bp.post('/bank/<int:bank_id>/images/status')
def bank_images_status(bank_id):
    data = request.get_json(silent=True) or {}
    try:
        n = banks.set_status(LOCAL_USER, bank_id, data.get('ids') or [],
                             data.get('status'),
                             **({'collection_id': data['collection_id']} if data.get('collection_id') is not None else {}))
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    return jsonify({'ok': True, 'changed': n})


@bp.post('/bank/<int:bank_id>/undo')
def bank_undo_last(bank_id):
    """↩ Put the last BULK decision back — the net under the bank's biggest
    gesture. Synchronous: it rewrites two columns on ids we already hold.

    The reply is deliberately an honest ledger, not an "ok": {restored, missing,
    conflicts, conflict_names} so a partial restore can SAY it restored 340 of
    400 and name what it left alone. 400 = there is nothing to undo (no offer,
    or it expired); 409 = a pass is running on this bank.

    Only the status-flipping bulk actions are ever offered here. 🗑 Delete
    rejected and ⬆ Promote are not undoable cleanly, so they publish no offer —
    see ``services.bank_undo``."""
    try:
        out = banks.undo_last(LOCAL_USER, bank_id)
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    except RuntimeError as e:
        # Same occupied-bank refusal as everywhere else, so the UI rephrases it
        # through the same path instead of echoing our sentence. Raised as a
        # RuntimeError rather than BankJobBusy, so the kind comes from the
        # registry — same shape as delete-rejected below.
        snap = bank_jobs.get(bank_id)
        return jsonify({'error': str(e),
                        'busy_kind': (snap or {}).get('kind')}), 409
    return jsonify({'ok': True, **out})


@bp.post('/bank/<int:bank_id>/rotate')
def bank_rotate(bank_id):
    """Turn {ids} by {degrees} CLOCKWISE (90/180/270, negative = left).

    Idea by 1Tomber (GitHub #17). Synchronous and cheap: it writes ONE integer
    per row — the user's own files are never touched, the turned copy is built
    lazily by the resolver on the next read."""
    data = request.get_json(silent=True) or {}
    try:
        result = banks.rotate_images(LOCAL_USER, bank_id, data.get('ids'),
                                     data.get('degrees'))
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    return jsonify({'ok': True, **result})


@bp.post('/bank/<int:bank_id>/apply-flags')
def bank_apply_flags(bank_id):
    data = request.get_json(silent=True) or {}
    try:
        out = banks.apply_flags(LOCAL_USER, bank_id, data.get('flags') or [])
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    return jsonify({'ok': True, 'rejected': out})


def _curation_filters(data):
    """The shared candidate-pool filters for the curation selectors — the same
    facets as the grid, read out of a JSON body. Multi facets accept strings or
    lists. Unknown keys (e.g. the grid's ``sort``, which only orders) are ignored."""
    def _int(name):
        v = data.get(name)
        try:
            return int(v) if v not in (None, '') else None
        except (TypeError, ValueError):
            return None

    subfolder = data.get('subfolder')
    return {
        'collection_id': (_int('collection_id') or 0) if data.get('collection_id') is not None else None,
        'identity_id': data.get('identity_id') or None,
        'cluster': _int('cluster'),
        'style': _int('style'),
        # '' is a meaningful subfolder (bank root); '__all__'/None mean "no scope".
        'subfolder': subfolder if subfolder not in (None, '__all__') else None,
        'search': data.get('search') or None,
        # Hiding images in the grid must hide them from a curation pick too —
        # otherwise "select 60 diverse" would hand back the very images the user
        # just declared done.
        'exclude': data.get('exclude') or None,
        # Same reason as exclude: a curation pick must not hand back images the
        # grid is currently hiding.
        'tags': data.get('tags') or None,
        'wd14_tags': data.get('wd14_tags') or None,
        **{key: data.get(key) for key in banks.MULTI_FACET_VALUES},
    }


@bp.get('/bank/curation-options')
def bank_curation_options():
    """Shared shortlist defaults. No image data or runtime inference."""
    from ..services import bank_curation
    return jsonify(bank_curation.describe())


@bp.post('/bank/<int:bank_id>/select-diverse')
def bank_select_diverse(bank_id):
    """Farthest-point selection of the N most VARIED images in the current filter,
    reusing the ✨ Score embeddings (no GPU). Returns the chosen ids for the UI to
    check — never mutates. 400 with a "run Score first" hint when unscored.

    {typicality} (0–1) tempers the sampling so isolated aberrations stop winning
    on isolation alone; omitted ⇒ the service default, an explicit 0 ⇒ the
    historical pure farthest-point behaviour."""
    data = request.get_json(silent=True) or {}
    try:
        n = int(data.get('n') or 60)
    except (TypeError, ValueError):
        n = 60
    typ = data.get('typicality')
    try:
        typ = banks._TYPICALITY_DEFAULT if typ in (None, '') else float(typ)
    except (TypeError, ValueError):
        typ = banks._TYPICALITY_DEFAULT
    try:
        out = banks.select_diverse(LOCAL_USER, bank_id, n=n, typicality=typ,
                                   filters=_curation_filters(data), selection=data.get('selection'),
                                   **_multi_person_option(data))
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    return jsonify({'ok': True, **out})


@bp.post('/bank/<int:bank_id>/select-balanced')
def bank_select_balanced(bank_id):
    """Select N images SPREAD OVER the framing labels (optionally × person)
    instead of the top of one ranking — the answer to "does my set cover what I
    want to generate?". Same embeddings and same typicality guard as
    select-diverse, applied inside each bucket. Never mutates.

    {axis} 'framing' (default) | 'framing+person'. 400 with the exact missing
    pass when Score hasn't run or nothing in the filter carries the label."""
    data = request.get_json(silent=True) or {}
    try:
        n = int(data.get('n') or 60)
    except (TypeError, ValueError):
        n = 60
    typ = data.get('typicality')
    try:
        typ = banks._TYPICALITY_DEFAULT if typ in (None, '') else float(typ)
    except (TypeError, ValueError):
        typ = banks._TYPICALITY_DEFAULT
    try:
        out = banks.select_balanced(LOCAL_USER, bank_id, n=n,
                                    axis=data.get('axis') or 'framing',
                                    typicality=typ,
                                    filters=_curation_filters(data), selection=data.get('selection'),
                                    **_multi_person_option(data))
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    return jsonify({'ok': True, **out})


def _multi_person_option(data):
    return {'multi_person': data['multi_person']} if 'multi_person' in data else {}


@bp.post('/bank/<int:bank_id>/auto-curate')
def bank_auto_curate(bank_id):
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({'error': 'JSON body must be an object'}), 400
    try:
        banks.start_auto_curate(_app(), LOCAL_USER, bank_id, data.get('n', 60),
                                **_multi_person_option(data))
    except (TypeError, ValueError) as error:
        return jsonify({'error': str(error)}), 400
    return jsonify({'ok': True}), 202


@bp.post('/bank/<int:bank_id>/select-similar')
def bank_select_similar(bank_id):
    """Rank the current filter in the Bank's selected semantic space
    ({ref_id}); returns the top-N ids (or everything ≥ {min_score}) for the UI to
    check. Reuses the active CLIP or SigLIP2 cache (no GPU inference). 400 when
    the selected index is unavailable or the reference is invalid."""
    data = request.get_json(silent=True) or {}
    reference = data.get('ref_id')
    selection = data.get('selection')
    if reference is None and isinstance(selection, dict):
        references = selection.get('reference_ids')
        if isinstance(references, list) and references:
            reference = references[0]
    try:
        ref_id = int(reference)
    except (TypeError, ValueError):
        return jsonify({'error': 'ref_id is required'}), 400
    try:
        n = int(data.get('n') or 60)
    except (TypeError, ValueError):
        n = 60
    min_score = data.get('min_score')
    try:
        min_score = float(min_score) if min_score not in (None, '') else None
    except (TypeError, ValueError):
        min_score = None
    try:
        out = banks.select_similar(LOCAL_USER, bank_id, ref_id, n=n,
                                   min_score=min_score,
                                   filters=_curation_filters(data), selection=data.get('selection'))
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    return jsonify({'ok': True, **out})


@bp.post('/bank/<int:bank_id>/search-text')
def bank_search_text(bank_id):
    """Rank the current filter by the selected engine's text/image similarity.

    Image vectors come from the active CLIP or SigLIP2 cache; only the phrase is
    encoded in the matching ML interpreter.

    Top-N only, and deliberately NO min_score — unlike select-similar. On a real
    bank the correct-hit and unrelated-pair score distributions overlap (correct
    0.177-0.233, unrelated up to 0.197), so no threshold separates them and a
    knob here would be a control over a boundary that does not exist. See
    ``banks.search_by_text``.

    {push_down} (and `-term` inside the query) names what to push DOWN the ranking,
    with {push_down_weight} for how hard. That IS a defensible knob and the
    threshold is not: a weight scales a subtraction inside one ranking, where a
    threshold would claim a relevance boundary the measurements say is absent.

    400 = the request cannot be answered (no query or active semantic index).
    503 = the FEATURE is unavailable here (matching encoder failed) —
    a different thing, and the UI says so differently: one is "do this first",
    the other is "this install cannot do this at all"."""
    from ..services.clip_text_encoder import TextEncodeError
    data = request.get_json(silent=True)
    if data is None:
        data = {}
    if not isinstance(data, dict):
        return jsonify({'error': 'request body must be an object'}), 400
    try:
        n = int(data.get('n') or 60)
    except (TypeError, ValueError):
        n = 60
    try:
        out = banks.search_by_text(LOCAL_USER, bank_id, data.get('query'), n=n,
                                   push_down=data.get('push_down'),
                                   push_down_weight=data.get('push_down_weight'),
                                   filters=_curation_filters(data))
    except TextEncodeError as e:
        return jsonify({'error': str(e), 'reason': 'encoder_unavailable'}), 503
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    return jsonify({'ok': True, **out})


@bp.get('/bank/text-search/status')
def bank_text_search_status():
    """Read warm/cache state for exactly one semantic text space."""
    from ..services import clip_text_encoder
    engine = request.args.get('engine') or 'clip'
    try:
        status = clip_text_encoder.status(engine=engine)
    except (ValueError, clip_text_encoder.TextEncodeError) as e:
        return jsonify({'error': str(e)}), 400
    return jsonify({'ok': True, **status})


@bp.post('/bank/text-search/release')
def bank_text_search_release():
    """Reap only the selected engine's warm text worker."""
    from ..services import clip_text_encoder
    data = request.get_json(silent=True)
    if data is None:
        data = {}
    if not isinstance(data, dict):
        return jsonify({'error': 'request body must be an object'}), 400
    engine = data.get('engine') or 'clip'
    try:
        released = clip_text_encoder.release(engine=engine)
    except (ValueError, clip_text_encoder.TextEncodeError) as e:
        return jsonify({'error': str(e)}), 400
    return jsonify({'ok': True, 'released': released})


@bp.get('/bank/<int:bank_id>/delete-rejected/preview')
def bank_delete_rejected_preview(bank_id):
    """What 🗑 Delete rejected would really do, for the confirmation dialog: how
    many files, where they would go, and which OTHER banks share them (nested
    source folders make one bank's cleanup another bank's amputation)."""
    out = banks.rejected_delete_preview(LOCAL_USER, bank_id)
    if out is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify(out)


@bp.post('/bank/<int:bank_id>/delete-rejected')
def bank_delete_rejected(bank_id):
    """Destructive: delete the SOURCE files of every rejected image from disk
    (OS trash, else the app's own trash, else a permanent delete) and drop their
    rows. The ONLY bank action that writes to the source folder — the front-end
    gates it behind a type-DELETE confirmation fed by the preview above.

    202 + a background bank job: handing thousands of files to the Recycle Bin
    one by one takes minutes, and it used to do that inside this request with no
    count and no Stop. The refusals (404 / 409 / dataset conflict) still happen
    HERE, before a single file moves, so the dialog gets them synchronously."""
    try:
        res = banks.start_delete_rejected(_app(), LOCAL_USER, bank_id)
    except banks.BankSharesDataset as e:
        # Not "not found": the bank exists, and the refusal is the whole point —
        # its folder is a dataset's, so this delete would amputate the dataset.
        return jsonify({'error': str(e)}), 400
    except ValueError:
        return jsonify({'error': 'not found'}), 404
    except RuntimeError as e:
        # Same refusal as every other occupied-bank 409, so the UI rephrases it
        # through the same path. This one is raised as a RuntimeError rather than
        # BankJobBusy, so the kind is read back from the registry here.
        snap = bank_jobs.get(bank_id)
        return jsonify({'error': str(e),
                        'busy_kind': (snap or {}).get('kind')}), 409
    except bank_jobs.BankJobBusy as e:
        return _busy(e)
    # Under TESTING bank_jobs runs the pass inline, so the full outcome is
    # already there and rides back; in production the client watches the bank's
    # progress bar like it does for every other pass.
    return jsonify({'ok': True, 'total': res['total'],
                    **(res['job'].get('result') or {})}), 202


def _row_or_404(bank_id, image_id):
    bank = banks.get_bank(LOCAL_USER, bank_id)
    if not bank:
        return None, None
    row = BankImage.query.filter_by(id=image_id, bank_id=bank_id).first()
    # Both file routes use loaded columns only. Return the connection before disk I/O.
    db.session.remove()
    return bank, row


@bp.get('/bank/<int:bank_id>/thumb/<int:image_id>')
def bank_thumb(bank_id, image_id):
    from instance_profiles import public_profile
    profile = request.args.get('profile')
    if profile and profile != public_profile()['id']:
        return jsonify(error='Profile changed.'), 409
    bank, row = _row_or_404(bank_id, image_id)
    if not bank or not row:
        return jsonify({'error': 'not found'}), 404
    tpath = banks.ensure_thumb(bank, row)
    if not tpath:
        return jsonify({'error': 'unreadable'}), 404
    resp = send_file(tpath, mimetype='image/webp', max_age=3600)
    # Versioned grid URLs (imageVersionQuery always sends orientation=2 and
    # wm=<clean method>) change whenever the pixels change, so the browser may
    # keep them and skip revalidation. Bare URLs can change in place.
    if profile and 'orientation' in request.args and 'wm' in request.args:
        resp.headers['Cache-Control'] = 'private, max-age=31536000, immutable'
    elif not profile:
        resp.headers['Cache-Control'] = 'private, no-cache'
    return resp


@bp.get('/bank/<int:bank_id>/file/<int:image_id>')
def bank_file(bank_id, image_id):
    """The resolved image. Use ?crop_preview=1 for a bounded upright preview.
    Serves the watermark-cleaned version when one exists;
    ?original=1 serves the untouched source instead — that pair IS the before/after
    comparison (no third lightbox needed)."""
    bank, row = _row_or_404(bank_id, image_id)
    if not bank or not row:
        return jsonify({'error': 'not found'}), 404
    if request.args.get('previous') in ('1', 'true'):
        path = banks.bank_edit_history.previous_path(bank, row)
    else:
        original = request.args.get('original') in ('1', 'true')
        # ?original=1 is the untouched SOURCE pixels: the user's file, or the
        # decoded copy of a HEIC/HEIF or AVIF one, which no browser would show.
        path = (banks.source_image_path(bank, row, fail_open=True)
                if original else banks.resolved_image_path(bank, row))
        if path and original and row.watermark_clean_method in banks.IN_PLACE_WATERMARK_CLEANS:
            from ..services.face_dataset_service import _watermark_original_path
            path = _watermark_original_path(path)
            if os.path.islink(path):
                path = None
    if not path or not os.path.isfile(path):
        return jsonify({'error': 'file missing'}), 404
    if request.args.get('crop_preview') == '1':
        return _crop_preview_response(path)
    return send_file(path, max_age=0)


# --- "Single person here" — folder-level person assertions -------------------
# The user knows their sources. A scraped folder is very often ONE person, and
# making the embeddings pass rediscover that costs thousands of inferences for an
# answer the folder name already gave. These endpoints let them say it, undo it,
# and — separately — pay ~15 inferences to have the claim sampled.
@bp.get('/bank/<int:bank_id>/folder-persons')
def bank_folder_persons(bank_id):
    from ..services import folder_person
    data = folder_person.payload(LOCAL_USER, bank_id)
    if data is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify(data)


def _asserted_subfolder_arg():
    """The one place the request's subfolder is read. '' is a MEANINGFUL value
    (the bank root), so absence is tested against None, never falsiness."""
    data = request.get_json(silent=True) or {}
    sub = data.get('subfolder')
    if sub is None:
        sub = request.args.get('subfolder')
    return None if sub is None else str(sub)


def _folder_person_error(e):
    return jsonify({'error': str(e)}), 404 if 'bank not found' in str(e) else 400


@bp.post('/bank/<int:bank_id>/folder-person')
def bank_assert_folder_person(bank_id):
    """Declare a subfolder to hold a single person. Synchronous and instant —
    there is nothing to infer, which is the entire point."""
    from ..services import folder_person
    sub = _asserted_subfolder_arg()
    if sub is None:
        return jsonify({'error': 'subfolder is required'}), 400
    try:
        out = folder_person.assert_single_person(LOCAL_USER, bank_id, sub)
    except ValueError as e:
        return _folder_person_error(e)
    return jsonify({'ok': True, **out})


@bp.delete('/bank/<int:bank_id>/folder-person')
def bank_revoke_folder_person(bank_id):
    """Undo the assertion — the group dissolves and the folder goes back to
    normal clustering. Only the ids the assertion wrote are cleared."""
    from ..services import folder_person
    sub = _asserted_subfolder_arg()
    if sub is None:
        return jsonify({'error': 'subfolder is required'}), 400
    try:
        out = folder_person.revoke(LOCAL_USER, bank_id, sub)
    except ValueError as e:
        return _folder_person_error(e)
    return jsonify({'ok': True, **out})


@bp.post('/bank/<int:bank_id>/folder-person/check')
def bank_check_folder_person(bank_id):
    """Sample check: ~15 images spread across the folder, embedded on their own
    and compared at the clustering threshold. Informative only — whatever it
    finds, the assertion stands until the user revokes it."""
    from ..services import folder_person
    sub = _asserted_subfolder_arg()
    if sub is None:
        return jsonify({'error': 'subfolder is required'}), 400
    return _queued_start('folder-check', _app(), LOCAL_USER, bank_id, subfolder=sub,
                         _reply={'sample_size': folder_person.SAMPLE_SIZE})


@bp.post('/bank/<int:bank_id>/folder-scan')
def bank_scan_folder_persons(bank_id):
    """Sample the unprobed subfolders and SUGGEST the ones that look like a
    single person. It suggests only — nothing here groups an image; confirming
    stays the one-click gesture it already was.

    The same scan runs by itself at the end of 👤 Group by person, where it is
    free (the embeddings are cached); this button is for asking before ever
    running that pass, and it says what it costs."""
    from ..services import folder_person
    return _queued_start('folder-scan', _app(), LOCAL_USER, bank_id,
                         _reply={'sample_size': folder_person.SAMPLE_SIZE, 'limit': folder_person.MAX_SCAN_FOLDERS})


# --- the preflight of 👤 Group by person -------------------------------------
# The sampling above used to be reachable only from the Subfolder panel, which
# the user who presses 🚀 Launch all never opens. These three endpoints put it in
# front of the pass instead: what it would cost (GET), run it (POST), and confirm
# the folders it found in one gesture (accept).
@bp.get('/bank/<int:bank_id>/person-preflight')
def bank_person_preflight_plan(bank_id):
    """What the preflight would sample, what it would cost, and the verdicts it
    already holds. Read-only — nothing is probed and nothing is grouped."""
    from ..services import folder_person
    data = folder_person.preflight_payload(LOCAL_USER, bank_id)
    if data is None:
        return jsonify({'error': 'not found'}), 404
    return jsonify(data)


@bp.post('/bank/<int:bank_id>/person-preflight')
def bank_person_preflight(bank_id):
    """Run the sampling as the preamble of the person pass. Same probe as
    🔎 Scan folders with a far higher ceiling, because the alternative the user
    just chose is one embedding per image over the whole bank."""
    from ..services import folder_person
    return _queued_start('folder-preflight', _app(), LOCAL_USER, bank_id,
                         _reply={'sample_size': folder_person.SAMPLE_SIZE, 'limit': folder_person.MAX_PREFLIGHT_FOLDERS})


@bp.post('/bank/<int:bank_id>/folder-persons/accept')
def bank_accept_folder_persons(bank_id):
    """Confirm several folders at once — the preflight's "yes to all". Every one
    of them becomes an ordinary assertion; folders that could not be asserted come
    back in `failed` rather than being dropped."""
    from ..services import folder_person
    data = request.get_json(silent=True) or {}
    subs = data.get('subfolders')
    if not isinstance(subs, list):
        return jsonify({'error': 'subfolders must be a list'}), 400
    try:
        out = folder_person.accept_suggestions(LOCAL_USER, bank_id, subs)
    except ValueError as e:
        return _folder_person_error(e)
    return jsonify({'ok': True, **out})


@bp.post('/bank/<int:bank_id>/describe-filter')
def bank_describe_filter(bank_id):
    """Turn a sentence into this bank's own filter — and apply NOTHING.

    The response moves the visible controls; the grid's existing counters then say
    how many images that lands on, measured, without the model. A wrong reading
    therefore costs one glance at chips the user can edit, not a silent selection.

    Errors go through the shared mapper so the local-fence refusal keeps its
    `ollama_fence_blocked` code: this surface has no degraded mode, and a model
    held by something outside the app is the one failure that carries its own
    remedy."""
    data = request.get_json(silent=True) or {}
    try:
        if banks.get_bank(LOCAL_USER, bank_id) is None:
            # Checked before prompting: a model round-trip for a bank that is not
            # there costs seconds and answers a question nobody asked.
            return jsonify({'error': 'bank not found'}), 404
        out = translator.translate(bank_id, data.get('request'))
    except Exception as e:  # noqa: BLE001 — _map_error re-raises what it cannot map
        return _map_error(e)
    return jsonify({'ok': True, **out})
