"""Keep the backend alive across a death Python cannot catch.

A native crash — an access violation inside a C extension, or an antivirus hook
faulting in the middle of one — kills the interpreter outright. No `try`
survives it, no traceback reaches the log, and until this module existed the app
simply stayed down until someone relaunched it by hand.

This is deliberately a SEPARATE, tiny process: everything heavy lives in the
child, so the supervisor itself has almost no surface to crash on.

WHICH LAUNCH PATHS USE IT — the three differ, and the difference is deliberate:

  · start.bat (the Windows double-click) runs this. `LDS_SUPERVISE=0` opts out.
  · packaging/launcher.py (the portable bundle) does NOT, and this is the one
    real gap. Pointing it here would be a one-line change and a worse bug: its
    Quit button calls `proc.terminate()` on whatever it spawned, so it would
    kill the supervisor and leave the backend running as an orphan — an
    invisible server holding the port, with no window left to stop it. Giving
    the bundle crash recovery means teaching the LAUNCHER to relaunch and to
    say so in its Tk status window (it is frozen `--noconsole`, so the notices
    below would go nowhere), not inserting this process underneath it.

The restart contract is NOT invented here: `LDS_RESTART_MODE=supervisor` already
exists in updater.py, so an in-app "Update & restart" ends in exit 75 rather
than spawning its own detached helper. Two relaunchers on one port is the
failure that contract exists to prevent.
"""
import os
import re
import subprocess
import sys
import time
from threading import Event, Thread

from instance_profiles import ProfileStore, SWITCH_SECONDS

CLEAN_EXIT = 0
RESTART_EXIT = 75          # the launcher's "relaunch me" signal
CONTROL_C_EXIT = 3221225786   # 0xC000013A, Windows STATUS_CONTROL_C_EXIT
RELAUNCH_DELAY = 2.0       # let the port free before binding it again
PORT_RELEASE_TIMEOUT = 60.0
PORT_RELEASE_INTERVAL = 0.2
HEALTHY_UPTIME = 60.0      # served this long => the next death is a fresh one
MAX_RAPID_RESTARTS = 5     # consecutive deaths with no healthy uptime


def wait_until_port_free(port, *, host='127.0.0.1', timeout=PORT_RELEASE_TIMEOUT,
                         interval=PORT_RELEASE_INTERVAL, sleep=time.sleep,
                         now=time.monotonic, probe=None):
    """Wait until ``port`` accepts a bind.

    A profile switch exits the old process and starts the next one on the same
    port. Process exit does not mean the socket is free yet. Returns False when
    the wait expires; the next launch still uses this port and does not slide.
    """
    if probe is None:
        from port_utils import can_bind
        probe = can_bind
    port = int(port)
    deadline = now() + timeout
    while True:
        if probe(host, port):
            return True
        if now() >= deadline:
            return False
        sleep(interval)


def _stop_children(backend, forced):
    """Keep process identities across parent exit. psutil.kill checks PID reuse."""
    import psutil
    children = set()
    try:
        parent = psutil.Process(backend.pid)
        while backend.poll() is None:
            # A browser or file manager opened by Studio is not a worker.
            for child in parent.children():
                try:
                    executable = child.name().lower().removesuffix('.exe')
                    if re.fullmatch(r'(pythonw?|pip)[0-9.]*', executable) or executable in (
                            'ffmpeg', 'ffprobe', 'ollama', 'yt-dlp', 'gallery-dl'):
                        children.add(child)
                        children.update(child.children(recursive=True))
                except psutil.NoSuchProcess:
                    continue
                except psutil.Error:
                    console_notice('[LDS] Could not verify a child process.')
            if forced.is_set():
                break
            forced.wait(0.05)
    except psutil.NoSuchProcess:
        pass
    except psutil.Error:
        console_notice('[LDS] Could not verify all backend children.')
    for child in children:
        try:
            if child.is_running():
                child.kill()
        except psutil.NoSuchProcess:
            pass
        except psutil.Error:
            console_notice('[LDS] Could not confirm worker shutdown.')


def _wait_backend(process, pending):
    deadline = None
    while True:
        if deadline is None and pending.is_file():
            # The file is atomically replaced. Later requests cannot extend the budget.
            age = max(0, time.time() - pending.stat().st_mtime)
            deadline = time.monotonic() + max(0, SWITCH_SECONDS - age)
            forced = Event()
            cleanup = Thread(target=_stop_children, args=(process, forced), daemon=True)
            cleanup.start()
        delay = 0.1
        if deadline is not None:
            remaining = deadline - time.monotonic()
            if remaining <= 0.4:
                forced.set()
            if remaining <= 0:
                process.kill()
                return process.wait()
            delay = min(delay, remaining)
        try:
            code = process.wait(timeout=delay)
        except subprocess.TimeoutExpired:
            continue
        if deadline is not None:
            forced.set()
            cleanup.join(timeout=max(0, deadline - time.monotonic()))
        return code


def run_backend(python, script, *, env=None, spawn=None):
    """Start the backend and wait for it, returning its exit code.

    The child is told the supervisor owns relaunches, so ``schedule_restart``
    exits 75 instead of spawning its own detached helper — two relaunchers would
    put two backends on one port.
    """
    child_env = dict(os.environ if env is None else env)
    child_env['LDS_RESTART_MODE'] = 'supervisor'
    child_env['LDS_PROFILE_SWITCH_SUPPORTED'] = '1'
    if spawn:
        return spawn([python, script], child_env)
    pending = ProfileStore(environ=child_env).home / 'switch.json'
    return _wait_backend(subprocess.Popen([python, script], env=child_env), pending)


def console_notice(message, *, stream=None):
    """Put a line on the console AND push it out.

    The flush is the point: this process outlives every message it writes, so a
    buffered notice (stdout redirected to a file, which Python block-buffers)
    would never be seen — the supervisor would relaunch the app in total silence
    and the crash would go unreported.
    """
    out = stream if stream is not None else sys.stdout
    out.write(f'{message}\n')
    try:
        out.flush()
    except (AttributeError, ValueError):    # a closed or exotic stream
        pass


def backend_launcher(python, script, *, env=None, spawn=None, wait_for_port=None):
    """Build the ``run_once`` callable ``supervise`` drives.

    Carries the one piece of state a relaunch must not repeat: opening a browser
    tab. The first launch may open one; every relaunch after it stays silent.
    After a profile switch, the next launch waits until the shared port can be
    bound. The delay in ``supervise`` runs first; this wait is the last check
    before the new process binds.
    """
    initial = dict(os.environ if env is None else env)
    state = dict(initial)
    if wait_for_port is None:
        wait_for_port = wait_until_port_free
    release_port = {'value': None}

    def once():
        if release_port['value'] is not None:
            wait_for_port(int(release_port['value']))
            release_port['value'] = None
        code = run_backend(python, script, env=state, spawn=spawn)
        store = ProfileStore(environ=initial)
        if (store.home / 'switch.json').is_file():
            source = state.get('LDS_PROFILE_ID') or store.selected()
            target = store.consume_switch(source)
            if target is not None:
                code = RESTART_EXIT
                state.clear()
                state.update(store.child_environment(target))
                state['LDS_NO_BROWSER'] = '1'
                release_port['value'] = state.get('LDS_PORT')
        state['LDS_OPEN_BROWSER'] = '0'
        once.port_wait_pending = release_port['value'] is not None
        return code

    return once


def supervise(run_once, *, sleep=time.sleep, now=time.monotonic,
              notify=console_notice):
    """Run the backend, relaunching it when it ends in a way that asks for it.

    ``run_once`` starts the backend and returns its exit code once it ends.
    Returns the exit code the supervisor itself should end on.
    """
    rapid_deaths = 0
    while True:
        started = now()
        try:
            code = run_once()
        except KeyboardInterrupt:
            # Ctrl+C reaches this process as well as the child. Ending quietly
            # keeps the console free of a traceback the user did not cause.
            return CLEAN_EXIT
        # A stop the user asked for, however it is spelled.
        if code in (CLEAN_EXIT, CONTROL_C_EXIT):
            return CLEAN_EXIT
        # An intentional restart or healthy uptime resets the crash budget.
        if code == RESTART_EXIT or now() - started >= HEALTHY_UPTIME:
            rapid_deaths = 0
        else:
            rapid_deaths += 1
            if rapid_deaths >= MAX_RAPID_RESTARTS:
                notify(f'[LDS] the app stopped {rapid_deaths} times right after '
                       f'starting (last exit code {code}). Not restarting it again '
                       f'— the console above should say why.')
                return code
        if code == RESTART_EXIT:
            notify('[LDS] restarting...')
        else:
            notify(f'[LDS] the app stopped unexpectedly (crash, exit code {code}) '
                   f'— restarting it. If a long pass was running, reopen the app '
                   f'and start it again; work already committed is kept.')
        # A profile switch polls the port itself; a fixed pause on top only delays it.
        if not getattr(run_once, 'port_wait_pending', False):
            sleep(RELAUNCH_DELAY)


def main():
    """Launcher entry point: supervise ``run.py`` sitting next to this file."""
    here = os.path.dirname(os.path.abspath(__file__))
    return supervise(backend_launcher(sys.executable, os.path.join(here, 'run.py')))


if __name__ == '__main__':
    sys.exit(main())
