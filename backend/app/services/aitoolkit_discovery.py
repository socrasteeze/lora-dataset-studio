"""Local AI Toolkit history. Only an explicit control request can write a Job."""
from collections import defaultdict
from contextlib import closing
from functools import lru_cache
import hashlib
import json
import math
import os
from pathlib import Path
import re
import sqlite3
import time

import psutil
import requests
from sqlalchemy import inspect
from sqlalchemy.orm import load_only
from werkzeug.exceptions import BadRequest, Conflict, NotFound
import yaml

from instance_profiles import ProfileError, ProfileStore, public_profile
from .. import config as cfg
from ..extensions import db
from ..models import ExternalTrainingLink, FaceDataset, ImageBank, TrainingRunRecord
from . import checkpoint_registry, dataset_storage, lora_merge, lora_training as lt, peer_training, profile_catalog
from .aitoolkit_remote import RemoteAiToolkit, RemoteError
from .checkpoint_names import split_checkpoint_name

_MEDIA = {'.jpg', '.jpeg', '.png', '.webp', '.gif', '.mp4', '.webm'}
_TERMINAL = {'completed', 'stopped', 'failed', 'crashed'}
_CONFIG_LIMIT = 2 * 1024 * 1024


def _key(*parts):
    return hashlib.sha256('\0'.join(map(str, parts)).encode()).hexdigest()


def _path(value):
    # Paths in imported recipes are comparison keys, never instructions to read files.
    if not isinstance(value, (str, Path)) or '\0' in str(value):
        return None
    path = Path(value)
    return Path(os.path.normpath(path)) if path.is_absolute() else None


def _safe(path):
    try:
        return path.is_file() and path.resolve() == path
    except (OSError, RuntimeError):
        return False


def _connect(path, mode='ro'):
    if not _safe(path):
        raise sqlite3.OperationalError('Unavailable database')
    conn = sqlite3.connect(path.as_uri() + '?mode=' + mode, uri=True, timeout=0.2)
    conn.row_factory = sqlite3.Row
    return closing(conn)


def _object(value):
    return value if isinstance(value, dict) else {}


def _json(raw):
    try:
        return _object(json.loads(raw or '{}'))
    except (ValueError, TypeError, RecursionError):
        return {}


def _config(folder):
    for name in ('.job_config.json', 'config.yaml'):
        path = folder / name
        if not _safe(path):
            continue
        try:
            with path.open('rb') as stream:
                raw = stream.read(_CONFIG_LIMIT + 1)
            if len(raw) <= _CONFIG_LIMIT:
                data = _json(raw) if name.endswith('.json') else _object(yaml.safe_load(raw))
                if data:
                    return data
        except (OSError, ValueError, yaml.YAMLError, RecursionError):
            continue
    return {}


def _recipe(data):
    config = _object(data.get('config', data))
    processes = config.get('process')
    process = _object(processes[0]) if isinstance(processes, list) and processes else {}
    inputs = process.get('datasets')
    paths = {_path(_object(item).get('folder_path')) for item in inputs} if isinstance(inputs, list) else set()
    train, model = _object(process.get('train')), _object(process.get('model'))
    settings = {}
    for k, v in {'arch': model.get('arch'), 'optimizer': train.get('optimizer'),
                 'steps': train.get('steps'), 'batch_size': train.get('batch_size'),
                 'lr': train.get('lr'), 'rank': _object(process.get('network')).get('linear')}.items():
        if ((type(v) in (int, float) and -1e30 < v < 1e30)
                or (k in ('arch', 'optimizer') and isinstance(v, str)
                    and re.fullmatch(r'[\w.+-]{1,64}', v))):
            settings[k] = v
    hints = {v.casefold() for v in (config.get('name'), process.get('name'), process.get('trigger_word'))
             if isinstance(v, str) and v}
    return paths - {None}, hints, settings


def _trainer(tool, folder, pid):
    if type(pid) is not int or pid <= 0:
        return None
    try:
        process = psutil.Process(pid)
        args = process.cmdline()
        if not process.is_running() or process.status() in ('zombie', 'dead'):
            return False
        config = folder / '.job_config.json'
        if _safe(config) and process.create_time() + 1 < config.stat().st_mtime:
            return None
        if (re.fullmatch(r'pythonw?[\d.]*(?:exe)?', process.name().lower())
                and len(args) >= 3 and Path(args[1]) == tool / 'run.py'
                and Path(args[2]) == config):
            return True
        return None
    except psutil.NoSuchProcess:
        return False
    except (psutil.Error, OSError, ValueError, OverflowError):
        return None


def _status(tool, folder, job):
    raw = job.get('status')
    if raw == 'queued':
        return 'stopping' if job.get('stop') else 'queued'
    if raw not in ('running', 'stopping', 'error', *_TERMINAL):
        return 'unknown'
    alive = _trainer(tool, folder, job.get('pid'))
    if alive:
        return 'stopping' if job.get('stop') or raw != 'running' else 'running'
    if raw in ('running', 'stopping'):
        if job.get('stop') or raw == 'stopping':
            return 'stopped' if alive is False else 'stopping'
        return 'crashed' if alive is False else 'unknown'
    if job.get('pid') and alive is None:
        return 'unknown'
    return 'failed' if raw == 'error' else raw


def _jobs(tool, names_only=False):
    root = tool / 'output'
    try:
        with _connect(tool / 'aitk_db.db') as conn:
            row = conn.execute("SELECT value FROM Settings WHERE key='TRAINING_FOLDER'").fetchone()
            if row:
                root = _path(row[0]) or root
            if names_only:
                return root, conn.execute("SELECT name FROM Job WHERE job_type='train'").fetchall()
            fields = {row['name'] for row in conn.execute('PRAGMA table_info(Job)')}
            columns = ', '.join(c for c in ('id', 'name', 'job_config', 'status', 'pid', 'stop', 'step', 'total_steps')
                                if c in fields)
            jobs = [dict(row) for row in conn.execute(
                f"SELECT {columns} FROM Job WHERE job_type='train' ORDER BY rowid DESC")]
            return root, jobs
    except sqlite3.Error:
        if names_only and (tool / 'aitk_db.db').exists():
            raise ValueError('Cannot verify external training folders.') from None
        return root, []


def _checkpoint(path):
    if path.suffix.lower() != '.safetensors' or not _safe(path):
        return False
    try:
        header = checkpoint_registry.lora_header(path)
        if not header:
            return False
        # A trainer can publish the header before it finishes the tensor bytes.
        with path.open('rb') as stream:
            start = 8 + int.from_bytes(stream.read(8), 'little')
        end = max(spec['data_offsets'][1] for spec in lora_merge.tensor_entries(header).values())
        return end > 0 and start + end == path.stat().st_size
    except (lora_merge.MergeError, OSError, RecursionError, KeyError, IndexError, TypeError, ValueError):
        return False


def _leaf(name):
    return (isinstance(name, str) and name not in ('', '.', '..')
            and not re.search(r'[\\/:\x00-\x1f]', name) and name == name.rstrip(' .'))


def _folders(tool, output, names_only=False):
    root, jobs = _jobs(tool, names_only)
    roots = {root}
    if output:
        roots.add(output)
    folders = {}
    for job in jobs:
        if _leaf(job['name']):
            folders[root / job['name']] = job
    for base in roots:
        try:
            for folder in base.iterdir():
                if folder.is_dir() and folder.resolve() == folder:
                    folders.setdefault(folder, {})
        except (OSError, RuntimeError):
            continue
    return folders


def _scan(tool, output):
    runs = {}
    for folder, job in _folders(tool, output).items():
        try:
            if folder.resolve() != folder:
                continue
            data = _json(job.get('job_config'))
            if not _object(data.get('config', data)).get('process'):
                data = _config(folder)
            if not job:
                process = _object(data.get('config', data)).get('process')
                if process and not any('train' in str(_object(p).get('type', '')).lower()
                                       or 'train' in _object(p) or ('datasets' in _object(p) and not p.get('type'))
                                       for p in process):
                    continue
                if not process and not any(map(_checkpoint, folder.glob('*.safetensors'))):
                    continue
            paths, hints, settings = _recipe(data)
            key = _key(os.path.normcase(tool), job.get('id') or os.path.normcase(folder))
            status = _status(tool, folder, job) if job else 'saved'
            job = {k: job[k] for k in ('id', 'step', 'total_steps', 'pid') if k in job}
            runs[key] = dict(id=key, folder=folder, job=job, inputs=paths, hints=hints,
                             settings=settings, status=status)
        except (OSError, RuntimeError, TypeError, ValueError):
            continue
    return runs


@lru_cache(maxsize=3)
def _cached(tool, output, tick):
    return _scan(tool, output)


def discover():
    tool = cfg.aitoolkit_path('dir')
    if not tool:
        return {}
    try:
        return _cached(tool.resolve(), _path(cfg.get('aitoolkit.output_dir')), int(time.monotonic() // 10))
    except (OSError, RuntimeError):
        return {}


def _loss(folder):
    try:
        with _connect(folder / 'loss_log.db') as conn:
            rows = conn.execute("""
                WITH points AS (
                  SELECT step, value_real, ntile(240) OVER (ORDER BY step) AS bucket
                  FROM metrics WHERE key IN ('loss', 'loss/loss') AND value_real IS NOT NULL
                ) SELECT max(step), value_real FROM points GROUP BY bucket ORDER BY bucket
            """)
            curve = [[s, v] for s, v in rows if type(s) is int and isinstance(v, (int, float)) and math.isfinite(v)]
            if curve:
                return curve
    except sqlite3.Error:
        pass
    path = folder / 'log.txt'
    if _safe(path):
        try:
            with path.open('rb') as stream:
                stream.seek(max(0, path.stat().st_size - 131072))
                log = stream.read(131072).decode('utf-8', 'replace')
            return [p for p in lt._parse_training_log(log)['loss_curve'] if math.isfinite(p[1])]
        except (OSError, ValueError):
            pass
    return []


def _lookup(key):
    run = discover().get(key)
    if not run:
        raise NotFound('Run unavailable.')
    return run


def artifacts(key, file_id=None):
    folder = _lookup(key)['folder']
    samples, checkpoints = [], []
    for base, target in ((folder, checkpoints), (folder / 'samples', samples)):
        try:
            if not base.is_dir() or base.resolve() != base:
                continue
            for path in sorted(base.iterdir(), reverse=True):
                ident = _key(key, path.relative_to(folder))
                if file_id and ident != file_id:
                    continue
                if target is samples:
                    if path.suffix.lower() not in _MEDIA or not _safe(path):
                        continue
                elif not _checkpoint(path):
                    continue
                if ident == file_id:
                    return path
                item = dict(name=path.name, url=f'/api/dataset/train/external/{key}/file/{ident}')
                if target is checkpoints:
                    step, _ = split_checkpoint_name(path.name)
                    item.update(step=step, final=step is None)
                else:
                    item['video'] = path.suffix.lower() in ('.mp4', '.webm')
                target.append(item)
        except (OSError, RuntimeError):
            continue
    if file_id:
        raise NotFound('File unavailable.')
    checkpoints.sort(key=lambda row: (not row['final'], -(row['step'] or 0)))
    return dict(samples=samples, checkpoints=checkpoints, loss_curve=_loss(folder))


def _record_paths(record, settings):
    output = _path(settings.get('output_path'))
    archive = _path(record.archived_output_dir)
    if output and output.suffix.lower() == '.safetensors':
        output = output.parent
    return {output, archive} - {None}


def _library(session, profile, settings, index):
    ident = profile['id']
    data = Path(profile['paths']['LDS_DATA_DIR'])
    images = Path(settings.get('paths', {}).get('dataset_images_root') or data / 'datasets')
    atk = settings.get('aitoolkit', {})
    exports = data / 'training' / 'datasets'
    if ident == 'default':
        exports = _path(atk.get('datasets_dir')) or Path(atk.get('dir') or '') / 'datasets'
    targets = {}
    ds = FaceDataset
    for kind, model, fields in (
        ('dataset', ds, (ds.trigger_word, ds.storage_root, ds.storage_basename, ds.trained_output_dir,
                         ds.train_type, ds.train_variant, ds.train_base_model, ds.train_slider)),
        ('bank', ImageBank, (ImageBank.source_path,)),
    ):
        columns = load_only(model.id, model.user_id, model.name, model.instance_id, *fields)
        for row in session.query(model).options(columns).filter_by(user_id=cfg.LOCAL_USER):
            target = dict(profile_id=ident, profile_name=profile['name'], kind=kind,
                          id=row.id, instance_id=row.instance_id, name=row.name)
            ref = (ident, kind, row.instance_id)
            index['targets'][ref] = target
            index['names'][row.name.casefold()].add(ref)
            if kind == 'bank':
                if path := _path(row.source_path):
                    index['banks'][path].add(ref)
                continue
            targets[row.id] = ref
            if row.trigger_word:
                index['names'][row.trigger_word.casefold()].add(ref)
            if path := _path(row.trained_output_dir):
                index['outputs'][path].add(ref)
            try:
                storage = dataset_storage.stored_path(row.id, row, images)
            except (OSError, ValueError):
                continue
            index['datasets'][Path(storage)].add(ref)
            prefix = f'u{row.user_id}_{lt._safe_trigger(row)}'
            suffix = lt._run_suffix(row)
            for name in (prefix + suffix, prefix + lt._artifact_marker(row) + suffix):
                index['datasets'][exports / name].add(ref)

    # An inactive profile may not have started since the table was added.
    if inspect(session.connection()).has_table(ExternalTrainingLink.__tablename__):
        for link in session.query(ExternalTrainingLink):
            if link.changed_ns > index['links'].get(link.run_key, (0,))[0]:
                index['links'][link.run_key] = (link.changed_ns, (ident, link.kind, link.instance_id))
    rec = TrainingRunRecord
    for row in session.query(rec.id, rec.dataset_id, rec.source, rec.settings, rec.local_run_name, rec.archived_output_dir):
        if row.dataset_id not in targets:
            continue
        if _leaf(row.local_run_name):
            index['datasets'][exports / row.local_run_name].add(targets[row.dataset_id])
        settings = _json(row.settings)
        job_id = settings.get('atk_job_id')
        keys = index['ids'].get(job_id) if isinstance(job_id, str) else None
        if not keys:
            keys = {index['folders'][p] for p in _record_paths(row, settings) if p in index['folders']}
        if not keys:
            keys = (index['runs'].get(str(settings.get('atk_job_name') or '').casefold())
                    or index['runs'].get(str(row.local_run_name or '').casefold(), set()))
        if len(keys) == 1:
            key = next(iter(keys))
        elif not keys and imported(row):
            # Missing imports must never fall through to native retry or raw settings.
            name = settings.get('atk_job_name') or row.local_run_name
            key = _key('missing', job_id or settings.get('output_path') or name or (ident, row.id))
            index['missing'][key] = dict(id=key, name=name if _leaf(name) else 'AI Toolkit',
                                         folder=None, job={}, status='unknown', settings={})
        else:
            continue
        index['records'][key].add(targets[row.dataset_id])
        index['duplicates'][ident].add(row.id)


def _matches(runs):
    current = public_profile()
    index = {name: defaultdict(set) for name in ('ids', 'runs', 'names', 'banks', 'datasets', 'outputs', 'records')}
    index.update(targets={}, links={}, duplicates=defaultdict(set), folders={}, unavailable=[], missing={})
    for key, run in runs.items():
        index['folders'][run['folder']] = key
        index['runs'][run['folder'].name.casefold()].add(key)
        if run['job']:
            index['ids'][run['job']['id']].add(key)
    _library(db.session, dict(current, paths={'LDS_DATA_DIR': cfg._data_dir()}),
             cfg.load_config(), index)
    try:
        for profile in ProfileStore().profiles():
            if profile['id'] == current['id'] or not profile_catalog.accessible(profile):
                continue
            try:
                with profile_catalog.read_library(profile) as session:
                    _library(session, profile, profile_catalog._settings(profile), index)
            except profile_catalog._UNAVAILABLE:
                index['unavailable'].append(profile['id'])
    except (ProfileError, OSError):
        index['unavailable'].append('profiles')
    return index


def _match(run, index):
    key, folder = run['id'], run['folder']
    targets = index['targets']
    if key in index['links']:
        return targets.get(index['links'][key][1]), []
    candidates = index['records'].get(key) or index['outputs'].get(folder)
    if not candidates and not index['unavailable']:
        candidates = {ref for p in run['inputs'] for ref in index['datasets'].get(p, ())}
        if not candidates:
            candidates = {ref for p in run['inputs'] for parent in (p, *p.parents)
                          for ref in index['banks'].get(parent, ())}
    if candidates:
        return (targets[next(iter(candidates))] if len(candidates) == 1 else None), []
    names = run['hints'] | {folder.name.casefold()}
    refs = {ref for name in names for ref in index['names'].get(name, ())}
    return None, [targets[ref] for ref in sorted(refs)]


def history(*, combined=False, kind=None, item_id=None):
    """Exclude duplicates before applying each profile's native history limit."""
    runs = discover()
    current = public_profile()['id']
    index = _matches(runs)
    result = {'unavailable_profiles': index['unavailable']}
    external = []
    for run in (*runs.values(), *index['missing'].values()):
        owner, suggestions = _match(run, index)
        if owner and not combined and owner['profile_id'] != current:
            continue
        if kind and (not owner or owner['kind'] != kind or owner['id'] != item_id):
            continue
        job, status = run['job'], run['status']
        external.append(dict(id=run['id'], entity_type='external', source='aitoolkit',
                             name=run['folder'].name if run['folder'] else run['name'], available=bool(run['folder']),
                             status=status, settings=run['settings'], step=job.get('step'),
                             steps=job.get('total_steps') or run['settings'].get('steps'),
                             job_backed=bool(job.get('id')), owner=owner, suggestions=suggestions,
                             attempt=_key(run['id'], job.get('pid'), status),
                             profile_id=owner and owner['profile_id'], profile_name=owner and owner['profile_name']))
    result['external'] = sorted(external, key=lambda r: r['status'] not in ('running', 'stopping', 'queued'))
    if external and not kind:
        result['link_targets'] = [r for r in index['targets'].values() if r['profile_id'] == current]
    return result, index['duplicates']


def link(key, data):
    run = _lookup(key)
    index = _matches(discover())
    owner, _ = _match(run, index)
    current = public_profile()['id']
    if owner and owner['profile_id'] != current:
        raise Conflict('Switch to the owning profile first.')
    target = None
    if data.get('unlink') is not True:
        kind, instance = data.get('kind'), data.get('instance_id')
        if kind not in ('bank', 'dataset') or not isinstance(instance, str):
            raise BadRequest('Choose a dataset or bank.')
        target = index['targets'].get((current, kind, instance))
        if not target:
            raise Conflict('Target unavailable.')
    db.session.merge(ExternalTrainingLink(run_key=key, kind=target and target['kind'],
                                         instance_id=target and target['instance_id'], changed_ns=time.time_ns()))
    db.session.commit()
    return {'ok': True}


def _validate(job, run, action, tool, attempt):
    if not job or job['name'] != run['folder'].name:
        raise Conflict('Job changed. Refresh runs.')
    status = _status(tool, run['folder'], job)
    if attempt is not None and attempt != _key(run['id'], job.get('pid'), status):
        raise Conflict('Job changed. Refresh runs.')
    if not (action == 'stop' and status == 'running' or action == 'resume' and status in _TERMINAL):
        raise Conflict('Job state does not allow this action.')


def control(key, action, attempt=None):
    run = _lookup(key)
    job_id = run['job'].get('id')
    if not isinstance(job_id, str) or not re.fullmatch(r'[\w-]+', job_id):
        raise BadRequest('This run has no controllable job.')
    if action not in ('stop', 'resume'):
        raise BadRequest('Choose Stop or Resume.')
    tool = cfg.aitoolkit_path('dir').resolve()
    path = tool / 'aitk_db.db'
    query = "SELECT name, status, stop, pid, gpu_ids FROM Job WHERE id=? AND job_type='train'"
    try:
        with _connect(path) as conn:
            _validate(dict(conn.execute(query, (job_id,)).fetchone() or {}), run, action, tool, attempt)
        url, token = peer_training._endpoint()
        client = RemoteAiToolkit(url or 'http://127.0.0.1:8675', token)
        route = 'stop' if action == 'stop' else 'start'
        try:
            response = client._request('GET', f'/api/jobs/{job_id}/{route}', timeout=2)
        except (requests.ConnectionError, requests.Timeout):
            pass
        except (RemoteError, requests.RequestException):
            raise Conflict('Check the AI Toolkit UI address.') from None
        else:
            if response.status_code != 200:
                raise Conflict('AI Toolkit rejected the request.')
            try:
                accepted = _object(response.json()).get('id') == job_id
            except ValueError:
                accepted = False
            if not accepted:
                raise Conflict('AI Toolkit did not confirm this job. Refresh runs.')
            return dict(ok=True, via='api')
        # A timeout may mean the UI already acted. Recheck under the SQLite write lock.
        with _connect(path, 'rw') as conn, conn:
            conn.execute('BEGIN IMMEDIATE')
            job = dict(conn.execute(query, (job_id,)).fetchone() or {})
            _validate(job, run, action, tool, attempt)
            if action == 'stop':
                conn.execute("UPDATE Job SET stop=1, info='Stopping job...' WHERE id=?", (job_id,))
            else:
                conn.execute('INSERT INTO Queue(gpu_ids, is_running) SELECT ?, 0 '
                             'WHERE NOT EXISTS (SELECT 1 FROM Queue WHERE gpu_ids=?)', (job['gpu_ids'],) * 2)
                conn.execute("UPDATE Job SET queue_position=(SELECT coalesce(max(queue_position),0)+1000 FROM Job), "
                             "status='queued', stop=0, return_to_queue=0, info='Job queued' WHERE id=?", (job_id,))
        return dict(ok=True, via='database', ui_unreachable=True,
                    message='Queued for when AI Toolkit UI runs.' if action == 'resume' else 'Stop requested.')
    except sqlite3.Error:
        raise Conflict('AI Toolkit database unavailable.') from None
    finally:
        _cached.cache_clear()


def imported(record):
    settings = _json(record.settings)
    return (record.source in ('external', 'aitk', 'aitoolkit')
            or settings.get('imported_from') == 'ai-toolkit'
            or bool(settings.get('atk_job_id') or settings.get('atk_job_name'))
            or (record.source == 'legacy' and bool(settings.get('output_path'))))


def protection():
    """Snapshot protected folders before changing LDS rows or planning filesystem operations."""
    roots = set()
    tool = cfg.aitoolkit_path('dir')
    output = lt._output_dir().resolve() if tool else None
    checkpoints = set()
    if tool:
        # A new job or a partial save can appear between history polls.
        for folder, job in _folders(tool.resolve(), _path(cfg.get('aitoolkit.output_dir')), names_only=True).items():
            if job or (folder / '.job_config.json').exists() or (folder / 'config.yaml').exists():
                roots.add(folder)
            elif any(folder.glob('*.safetensors')):
                if folder.parent == output:
                    checkpoints.add(folder)
                else:
                    roots.add(folder)
    roots.update(Path(path) for (path,) in db.session.query(FaceDataset.trained_output_dir)
                 if path)
    rec = TrainingRunRecord
    for row in db.session.query(rec.settings, rec.source, rec.archived_output_dir, rec.local_run_name):
        if imported(row):
            settings = _json(row.settings)
            paths = _record_paths(row, settings)
            roots.update(paths)
            if output and not paths:
                roots.update(output / name for name in (row.local_run_name, settings.get('atk_job_name')) if _leaf(name))
        elif checkpoints and row.source == 'local' and not row.archived_output_dir and _leaf(row.local_run_name):
            checkpoints.discard(output / row.local_run_name)
    # Older LDS runs can have loose checkpoints and no launch record.
    if any(p.name.startswith('u') for p in checkpoints):
        for ds in FaceDataset.query.options(load_only(FaceDataset.user_id, FaceDataset.trigger_word)):
            prefix = f'u{ds.user_id}_{lt._safe_trigger(ds)}'
            if any(lt._trigger_boundary(p.name, prefix) for p in checkpoints):
                checkpoints.discard(output / lt._run_name(ds))
    roots.update(checkpoints)
    roots = {path.resolve() for path in roots}

    def protected(path, *, include_children=True):
        path = Path(path).resolve()
        return any(path.is_relative_to(root) or (include_children and root.is_relative_to(path)) for root in roots)

    return protected


def require_owned(*paths):
    protected = protection()
    if any(map(protected, paths)):
        raise ValueError('External training files are read-only.')
