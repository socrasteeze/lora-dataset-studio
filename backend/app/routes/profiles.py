"""Manage local profiles without starting a second application instance."""
import os
import json
import threading
import time
from pathlib import Path
from contextlib import nullcontext
from urllib.parse import urlsplit

from flask import Blueprint, current_app, jsonify, request

from instance_profiles import ProfileError, ProfileStore, public_profile
from .. import config as cfg
from ..netguard import _is_loopback, _LOOPBACK_HOSTS
from ..plugins.restart import RestartBlocked, drain_for_profile_switch, freeze_profile_work

_switch_lock = threading.Lock()

bp = Blueprint('profiles', __name__, url_prefix='/api/profiles')


def _profile_lan_host():
    host = current_app.config.get('LDS_BOUND_HOST') or cfg.get('server.host')
    return '0.0.0.0' if not host or host in _LOOPBACK_HOSTS else host


@bp.before_app_request
def check_profile_identity():
    if not request.path.startswith('/api/'):
        return
    expected = request.headers.get('X-LDS-Profile')
    boot = request.headers.get('X-LDS-Boot')
    # Keep non-browser API clients compatible. A browser must bind both values.
    if expected is None and boot is None:
        if request.method in ('GET', 'HEAD', 'OPTIONS') or not (
                request.headers.get('Sec-Fetch-Site') or request.headers.get('Origin')):
            return
    if expected != public_profile()['id'] or boot != current_app.config.get('LDS_BOOT_ID'):
        return jsonify(error='Profile changed. Reconnecting.', code='stale_profile'), 409


@bp.get('')
def list_profiles():
    try:
        rows = ProfileStore().profiles()
    except (ProfileError, OSError):
        return jsonify(error='Profiles could not be read. Check the local registry.'), 409
    from ..services.profile_catalog import accessible
    current = public_profile()['id']
    scopes = [row['id'] for row in rows if accessible(row)]
    return jsonify(current=current, execution_profile=current, boot=current_app.config['LDS_BOOT_ID'],
                   scopes=[*scopes, 'all'], can_switch=(
        os.environ.get('LDS_RESTART_MODE') == 'supervisor'
        and os.environ.get('LDS_PROFILE_SWITCH_SUPPORTED') == '1'), profiles=[
        {key: row[key] for key in ('id', 'name', 'port')} for row in rows])


@bp.post('')
def create_profile():
    data = request.get_json(silent=True) or {}
    if not isinstance(data, dict):
        return jsonify(error='Send a JSON object.'), 400
    try:
        # LAN access defaults on. The access token stays off. Preserve an
        # existing network bind without copying source settings or secrets.
        row = ProfileStore().create(data.get('name'), config={
            'server': {'host': _profile_lan_host()}})
    except (ProfileError, ValueError) as exc:
        return jsonify(error=str(exc)), 409
    except OSError:
        return jsonify(error='The profile could not be saved. Check available space and permissions.'), 409
    return jsonify(ok=True, profile={key: row[key] for key in ('id', 'name', 'port')})


@bp.get('/ready')
def profile_ready():
    response = jsonify(**public_profile(), boot=current_app.config['LDS_BOOT_ID'])
    origin = request.headers.get('Origin', '')
    try:
        parsed = urlsplit(origin)
        current = urlsplit(request.host_url)
        ports = {row['port'] for row in ProfileStore().profiles()}
        if parsed.scheme in ('http', 'https') and parsed.hostname == current.hostname and parsed.port in ports:
            response.headers['Access-Control-Allow-Origin'] = origin
            response.headers['Vary'] = 'Origin'
    except (ValueError, ProfileError, OSError):
        pass
    response.headers['Cache-Control'] = 'no-store'
    return response


@bp.get('/<profile_id>/media/<kind>/<int:item_id>')
@bp.get('/<profile_id>/media/<kind>/<int:item_id>/<int:image_id>')
def profile_media(profile_id, kind, item_id, image_id=None):
    from ..services.profile_catalog import media
    return media(profile_id, kind, item_id, image_id)


@bp.post('/switch')
def switch_profile():
    from ..services import profile_switch_work, updater
    data = request.get_json(silent=True) or {}
    if not isinstance(data, dict):
        return jsonify(error='Send a JSON object.'), 400
    if (os.environ.get('LDS_RESTART_MODE') != 'supervisor'
            or os.environ.get('LDS_PROFILE_SWITCH_SUPPORTED') != '1'):
        return jsonify(error='Start Studio with start.bat to enable controlled profile switching.'), 409
    store = ProfileStore()
    source = public_profile()['id']
    try:
        target = store.get(data.get('profile_id'))
        if target['id'] == source:
            return jsonify(error='This profile is already open.'), 409
        target_settings = json.loads(Path(target['paths']['LDS_CONFIG']).read_text(encoding='utf-8'))
        target_host = os.environ.get('LDS_HOST') or target_settings.get('server', {}).get('host', '127.0.0.1')
        needs_lan = target_host in _LOOPBACK_HOSTS
        if needs_lan and os.environ.get('LDS_HOST'):
            if not _is_loopback(request.remote_addr):
                return jsonify(error='The host uses a local-only address. Enable LAN access on the host, then restart Studio.'), 409
            needs_lan = False
        # Serialize destinations, never cancellation. The latest valid request wins.
        with _switch_lock, drain_for_profile_switch(wait=False) as first:
            store.check_other_instances()
            with store.enable_lan(target['id'], _profile_lan_host()) if needs_lan else nullcontext():
                # The target opens on the shared port. Enabling LAN does not
                # turn its access token on.
                destination = store.browser_url(target['id']).split('?', 1)[0]
                deadline = time.monotonic() + profile_switch_work.SWITCH_SECONDS
                store.request_switch(source, target['id'])
                current_app.extensions['profile_switching'] = True
        if first:
            # The supervisor watches the durable request even if either call stalls.
            app = current_app._get_current_object()

            def shutdown():
                with app.app_context():
                    try:
                        profile_switch_work.stop_for_switch(app, cfg.LOCAL_USER, deadline)
                        updater.schedule_restart(delay=0.3, block_during_update=True)
                    except Exception:
                        app.logger.warning('Profile shutdown incomplete. Supervisor will finish the switch.')

            worker = threading.Thread(target=shutdown, daemon=True)
            try:
                worker.start()
                worker.join(timeout=max(0, deadline - time.monotonic() - 0.2))
            except RuntimeError:
                app.logger.warning('Shutdown worker unavailable. Supervisor will finish the switch.')
    except (ProfileError, RestartBlocked) as exc:
        return jsonify(error=str(exc)), 409
    except Exception:
        current_app.logger.warning('Profile switch could not be scheduled')
        return jsonify(error='The profile switch could not be scheduled. Your current profile stays selected.'), 409
    return jsonify(ok=True, profile_id=target['id'], port=target['port'], destination=destination)


@bp.post('/banks/<int:bank_id>/move')
def move_bank_profile(bank_id):
    from ..config import LOCAL_USER
    from ..services.profile_bank_move import MoveBlocked, move_bank
    data = request.get_json(silent=True) or {}
    if not isinstance(data, dict):
        return jsonify(error='Send a JSON object.'), 400
    gate = None
    try:
        gate = freeze_profile_work()
        result = move_bank(LOCAL_USER, bank_id, data.get('instance_id'),
                           data.get('profile_id'), data.get('operation_id'))
    except (MoveBlocked, ProfileError, RestartBlocked) as exc:
        return jsonify(error=str(exc)), 409
    except Exception:
        current_app.logger.warning('Bank profile move did not complete; recovery data was retained')
        return jsonify(error='The move did not complete. Source images were not changed. Retry to resume the recorded move.'), 409
    finally:
        if gate is not None:
            gate.release()
    return jsonify(ok=True, **result)
