#!/usr/bin/env python3
"""Start whatever CraftMax.app needs, then print one JSON line for its window.

{"state": "ready"|"failed", "message": str, "log": str|null}
"ready" may carry a message when only Minecraft itself could not be opened.
Machine-specific settings live in the config file described in README.md.
"""
import fcntl
import hashlib
import http.client
import json
import os
from pathlib import Path
import platform
import re
import subprocess
import sys
import tempfile
import time
import urllib.request

SUPPORT = Path.home() / 'Library/Application Support/CraftMax'
CONFIG = Path(os.environ.get('CRAFTMAX_APP_CONFIG') or SUPPORT / 'flightdeck-app.json')
LOGS = Path(os.environ.get('CRAFTMAX_APP_LOGS') or Path.home() / 'Library/Logs/CraftMax')
START_SECONDS = 300  # a first start may build and download
KEEP_LOGS = 10
MINECRAFT = 'net.minecraft.client.main.Main'


class Failed(Exception):
    def __init__(self, message, log=None):
        super().__init__(message)
        self.log = log


def load_config():
    try:
        config = json.loads(CONFIG.read_text())
    except FileNotFoundError:
        raise Failed(f'CraftMax is not set up on this Mac. Create {CONFIG}') from None
    except ValueError as error:
        raise Failed(f'{CONFIG} is not valid JSON: {error}') from None
    if not isinstance(config, dict) or not config.get('repository') or not config.get('player'):
        raise Failed(f'{CONFIG} must set "repository" and "player"')
    config['repository'] = Path(config['repository']).expanduser()
    if not (config['repository'] / 'scripts/demo-coglet.sh').is_file():
        raise Failed(f'CraftMax was not found in {config["repository"]}. Check "repository" in {CONFIG}')
    return config


def environment(config):
    env = {**os.environ, 'COMMAND_DECK_PORT': '25800', 'COGLET_DAEMON_PORT': '25801',
           'CRAFTMAX_PLAYER': config['player']}
    # Apps opened from Finder get a minimal PATH.
    env['PATH'] = f'/opt/homebrew/bin:/usr/local/bin:{Path.home()}/.local/bin:{env.get("PATH", "/usr/bin:/bin")}'
    env.update({key: os.path.expanduser(str(value)) for key, value in config.get('env', {}).items()})
    return env


def ready(env):
    for port in (env['COGLET_DAEMON_PORT'], env['COMMAND_DECK_PORT']):
        try:
            with urllib.request.urlopen(f'http://127.0.0.1:{port}/health', timeout=2) as response:
                if json.load(response)['result']['state'] != 'ready':
                    return False
        except (OSError, ValueError, KeyError, TypeError):
            return False
    return True


def disconnected(env):
    """Whether the companion says it has no Fabric connection. No answer means unknown."""
    url = f'http://127.0.0.1:{env["COGLET_DAEMON_PORT"]}/api/overview'
    try:
        with urllib.request.urlopen(url, timeout=2) as response:
            return json.load(response)['status']['connected'] is False
    except (OSError, http.client.HTTPException, ValueError, KeyError, TypeError):
        return False


def reason(log):
    """The line of a failed start's log that says why."""
    text = re.sub(r'\x1b\[[0-9;]*[A-Za-z]', '', log.read_text(errors='replace'))
    # Printed by the launcher's own cleanup, after the real error.
    lines = [line.strip() for line in text.splitlines() if line.strip() and 'fixture stopped' not in line]
    if not lines:
        return 'The launcher stopped without saying why'
    said = [line for line in lines if re.search(r'could not|error|fail|exited|required|invalid|not found|denied', line, re.I)]
    ours = [line for line in lines if line.startswith('CraftMax could not start:')]
    line = (ours or said or lines)[-1]
    return line[:397] + '...' if len(line) > 400 else line


def new_log(name):
    LOGS.mkdir(parents=True, exist_ok=True)
    for old in sorted(LOGS.glob(f'{name}-*.log'))[:-(KEEP_LOGS - 1)]:
        old.unlink()
    path = LOGS / f'{name}-{time.strftime("%Y%m%d-%H%M%S")}-{os.getpid()}.log'
    os.close(os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600))
    return path


def detached(command, log, **options):
    with log.open('ab') as output:
        return subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=output, stderr=subprocess.STDOUT,
                                start_new_session=True, **options)


def start_stack(config, env):
    log = new_log('demo')
    command = [os.path.expanduser(part) for part in config.get('commandPrefix', [])]
    command += ['bash', 'scripts/demo-coglet.sh', *config.get('demoArguments', [])]
    try:
        child = detached(command, log, cwd=config['repository'], env=env)
    except OSError as error:
        raise Failed(f'{command[0]} could not run: {error.strerror}', log) from None
    deadline = time.monotonic() + START_SECONDS
    # A new companion may still be connecting, so wait rather than fail.
    while not ready(env) or disconnected(env):
        if child.poll() is not None:
            raise Failed(reason(log), log)
        if time.monotonic() > deadline:
            raise Failed(f'CraftMax has not finished starting after {START_SECONDS // 60} minutes. '
                         'It is still trying, and this window will open when it is ready', log)
        time.sleep(.5)
    return log


def ensure_library(home, artifact):
    libraries_dir = (home / 'libraries').resolve()
    dest = home / 'libraries' / artifact['path']
    resolved = dest.resolve()
    if resolved == libraries_dir or not resolved.is_relative_to(libraries_dir):
        raise ValueError(f'invalid library path: {artifact["path"]}')
    if dest.is_file() or not artifact.get('url'):
        return dest
    url = artifact['url']
    if not url.startswith(('https://', 'http://')):
        raise ValueError(f'unsupported library URL: {url}')
    dest.parent.mkdir(parents=True, exist_ok=True)
    with urllib.request.urlopen(url, timeout=30) as response:
        data = response.read()
    expected = artifact.get('sha1')
    if expected:
        actual = hashlib.sha1(data).hexdigest()
        if actual != expected.lower():
            raise ValueError(f'SHA-1 mismatch for {artifact["path"]}: expected {expected}, got {actual}')
    fd, tmp = tempfile.mkstemp(dir=dest.parent, prefix='.download-')
    try:
        with os.fdopen(fd, 'wb') as out:
            out.write(data)
        os.replace(tmp, dest)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise
    return dest


def minecraft_command(config, env, home):
    version = config.get('minecraftVersion', '26.4')
    meta = json.loads((home / f'versions/{version}/{version}.json').read_text())
    arch = 'arm64' if platform.machine() == 'arm64' else 'x86_64'

    def allowed(library):
        verdict = not library.get('rules')
        for rule in library.get('rules', []):
            system = rule.get('os', {})
            if not system or (system.get('name') == 'osx' and system.get('arch', arch) == arch):
                verdict = rule['action'] == 'allow'
        return verdict

    classpath = [str(ensure_library(home, library['downloads']['artifact']))
                 for library in meta.get('libraries', [])
                 if allowed(library) and library.get('downloads', {}).get('artifact')]
    classpath.append(str(home / f'versions/{version}/{version}.jar'))
    jdk = subprocess.check_output(['bash', str(config['repository'] / 'demo/jdk.sh'), '--major', '25', 'home'],
                                  text=True, env=env).strip()
    # The fixture is offline-mode and loopback-only, so no account is involved.
    return [str(Path(jdk) / 'bin/java'), '-XstartOnFirstThread', '-Xmx2G', '-cp', ':'.join(classpath), MINECRAFT,
            '--username', config['player'], '--version', version, '--gameDir', str(home),
            '--assetsDir', str(home / 'assets'), '--assetIndex', str(meta['assetIndex']['id']),
            '--uuid', '00000000-0000-3000-8000-000000000000', '--accessToken', '0', '--userType', 'legacy',
            '--quickPlayMultiplayer', '127.0.0.1:' + env.get('MC_PORT', '25865')]


def start_minecraft(config, env):
    if subprocess.run(['pgrep', '-f', MINECRAFT], capture_output=True, check=False).returncode == 0:
        return ''
    try:
        home = Path.home() / 'Library/Application Support/minecraft'
        detached(minecraft_command(config, env, home), new_log('minecraft'), cwd=home)
        return ''
    except FileNotFoundError as error:
        return f'Minecraft did not open: {error.filename} is missing'
    except (OSError, http.client.HTTPException, KeyError, ValueError, subprocess.CalledProcessError) as error:
        return f'Minecraft did not open: {error}'


def ensure():
    config = load_config()
    env = environment(config)
    LOGS.mkdir(parents=True, exist_ok=True)
    # The kernel drops this lock if we die, so a killed start never blocks the next one.
    with (LOGS / '.ensure.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        running = ready(env)
        # Starting over it would fail: the running stack still holds the ports.
        if running and disconnected(env):
            raise Failed(f'CraftMax companion is running on port {env["COGLET_DAEMON_PORT"]} but disconnected '
                         'from Fabric; stop the running demo stack and try again')
        log = None if running else start_stack(config, env)
        # Only now: a client that joins a leftover server would keep it from being cleaned up.
        return {'state': 'ready', 'message': start_minecraft(config, env), 'log': str(log) if log else None}


if __name__ == '__main__':
    try:
        result = ensure()
    except Failed as failure:
        result = {'state': 'failed', 'message': str(failure), 'log': str(failure.log) if failure.log else None}
    except Exception as failure:  # the window must always get an answer
        result = {'state': 'failed', 'message': f'{type(failure).__name__}: {failure}', 'log': None}
    print(json.dumps(result), flush=True)
    sys.exit(0 if result['state'] == 'ready' else 1)
