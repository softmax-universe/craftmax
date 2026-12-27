"""Single-session packaged endpoint service; the supervisor still owns jobs.

No automatic enrollment, reconnect, grant renewal, kill reset or action replay.
An operator clears the kill latch with the explicit local `reset` command.
"""
import argparse
from contextlib import contextmanager
import json
import os
from pathlib import Path
import re
import signal
import stat
import subprocess
import sys
import tempfile
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread
from urllib.parse import urlsplit

# Packaged Surface 0.2 adapter. It dials the runtime; it never listens for it.
ADAPTER = 'craftmax-minecraft-body-surface'
VERSION = json.loads((Path(__file__).parent / 'version.json').read_text())
# Adapter errors that name no path or credential, so an operator may see them.
SAFE_ERRORS = {
    'version 1 state is not migrated: use a new state directory',
    'binding changed: reconcile and rotate the surface identity',
    'state is already provisioned',
    'missing binding custody',
    'unavailable: ledger lost; reconcile and provision a new surface identity',
    'game connection lost',
}


def report_error(stderr):
    for line in stderr.decode('utf-8', 'replace').splitlines():
        if line in SAFE_ERRORS:
            print(line, file=sys.stderr)


def latch_kill(state):
    """Persist the operator kill here too: the adapter may be gone or not listening."""
    fd = os.open(state / 'kill.latch', os.O_WRONLY | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)
    directory = os.open(state, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(directory)
    finally:
        os.close(directory)


def read_private(path, limit):
    path = Path(path)
    if not path.is_absolute() or path.resolve() != path:
        raise ValueError('absolute non-symlink private path required')
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    try:
        info = os.fstat(fd)
        if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid()
                or stat.S_IMODE(info.st_mode) != 0o600 or info.st_size > limit):
            raise ValueError('owned bounded 0600 regular file required')
        with os.fdopen(fd, 'rb', closefd=False) as stream:
            raw = stream.read(limit + 1)
        if len(raw) > limit:
            raise ValueError('private file exceeded limit')
        return raw.decode('utf-8')
    finally:
        os.close(fd)


def unique_object(pairs):
    obj = {}
    for key, value in pairs:
        if key in obj:
            raise ValueError('duplicate configuration field')
        obj[key] = value
    return obj


def integer(value, low, high):
    return type(value) is int and low <= value <= high


def load_config(path):
    """Return the adapter's configuration snapshot and its state directory."""
    config = json.loads(read_private(path, 65536), object_pairs_hook=unique_object)
    required = {'configVersion', 'interfaceVersion', 'state', 'socket', 'runtime_uid',
                'runtime_pid', 'surface', 'coglet', 'body', 'operations', 'server'}
    optional = {'events', 'grant_us', 'min_interval_ms'}
    if (not isinstance(config, dict) or not required <= config.keys()
            or config.keys() - required - optional):
        raise ValueError('unknown or missing configuration field')
    if type(config['configVersion']) is not int or config['configVersion'] != VERSION['configVersion']:
        raise ValueError('unsupported configuration version')
    if config['interfaceVersion'] != VERSION['interfaceVersion']:
        raise ValueError('unsupported interface version')
    for key, low, high in [('runtime_uid', 0, 2**31-1), ('runtime_pid', 1, 2**31-1),
                           ('grant_us', 1_000_000, 3_600_000_000),
                           ('min_interval_ms', 1, 60_000)]:
        if key in config and not integer(config[key], low, high):
            raise ValueError('invalid bounded integer')
    for key, pattern in [('surface', r'surface:[0-9a-f]{64}'), ('coglet', r'coglet:[0-9a-f]{64}'),
                         ('body', r'h_[0-9a-f]{8}')]:
        if not isinstance(config[key], str) or not re.fullmatch(pattern, config[key]):
            raise ValueError('invalid fixed helper identity')
    for key in ['operations', 'events']:
        values = config.get(key, [])
        if (not isinstance(values, list) or len(values) > 64
                or any(not isinstance(v, str) for v in values) or len(set(values)) != len(values)):
            raise ValueError('invalid operation/event allowlist')
    state = Path(config['state'])
    if not state.is_absolute() or state.resolve() != state:
        raise ValueError('absolute non-symlink state required')
    info = state.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) != 0o700:
        raise ValueError('owned 0700 state required')
    if not isinstance(config['socket'], str) or not Path(config['socket']).is_absolute():
        raise ValueError('absolute runtime socket required')
    server = config['server']
    if not isinstance(server, dict) or set(server) != {'url', 'tokenFile'}:
        raise ValueError('external credential path required; inline tokens forbidden')
    url = server['url']
    if not isinstance(url, str):
        raise ValueError('invalid server URL')
    parsed = urlsplit(url)
    if (parsed.scheme not in ('ws', 'wss') or not parsed.hostname
            or parsed.username or parsed.password or parsed.query or parsed.fragment
            or (parsed.scheme == 'ws' and parsed.hostname not in ('localhost', '127.0.0.1', '::1'))):
        raise ValueError('verified TLS required outside loopback')
    # Trigger invalid-port validation before any ledger or endpoint starts.
    _ = parsed.port
    token = read_private(server['tokenFile'], 4096).removesuffix('\n')
    if not token or any(c.isspace() or ord(c) < 33 or ord(c) == 127 for c in token) or token in '[REDACTED]':
        raise ValueError('invalid external bearer')
    snapshot = {k: v for k, v in config.items() if k not in {'configVersion', 'interfaceVersion'}}
    snapshot['server'] = dict(url=url, token=token)
    return snapshot, state


@contextmanager
def private_snapshot(snapshot):
    # The transient input lives on the deployment's /run/helper tmpfs, never state.
    with tempfile.TemporaryDirectory(prefix='config-', dir='/run/helper') as tmp:
        path = Path(tmp) / 'snapshot.json'
        fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        with os.fdopen(fd, 'w') as stream:
            json.dump(snapshot, stream, allow_nan=False)
        yield str(path)


def provision(snapshot):
    with private_snapshot(snapshot) as path:
        result = subprocess.run([ADAPTER, 'provision', path], capture_output=True, timeout=30)
    if result.returncode:
        report_error(result.stderr)
        raise RuntimeError('adapter provisioning failed')


def reset(snapshot, state):
    """Explicit local operator reset. A running service holds the ledger lock."""
    if not (state / 'binding.sha256').is_file():
        raise ValueError('provision the state before resetting')
    with private_snapshot(snapshot) as path:
        result = subprocess.run([ADAPTER, 'reset', path], capture_output=True, timeout=30)
    if result.returncode:
        report_error(result.stderr)
        raise RuntimeError('adapter reset failed')


def serve(snapshot, state, port=8080):
    if not (state / 'binding.sha256').is_file():
        raise ValueError('provision the state before serving')
    ready = False

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path not in ('/live', '/ready'):
                self.send_error(404)
                return
            value = dict(version=VERSION['version'], interfaceVersion=VERSION['interfaceVersion'],
                         status='connected' if ready else 'not_ready')
            self.send_response(200 if self.path == '/live' or ready else 503)
            self.send_header('Content-Type', 'application/json')
            self.end_headers()
            self.wfile.write(json.dumps(value).encode())

        def log_message(self, format, *args):
            pass  # Never log request paths, headers, configuration or private state.

    class HealthServer(HTTPServer):
        def get_request(self):
            connection, address = super().get_request()
            connection.settimeout(1)
            return connection, address

    server = HealthServer(('127.0.0.1', port), Handler)
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    child, listening, pending = None, False, []

    # SIGTERM/SIGINT are a deployment stop; SIGUSR1 is the adapter's durable
    # operator kill. The adapter handles both once it has written a status line.
    def forward(number, _):
        # Stop effects first: the durable write below may be slow or fail.
        if listening:
            child.send_signal(number)
        else:
            pending.append(number)
        if number == signal.SIGUSR1:
            try:
                latch_kill(state)
            except OSError:  # The adapter still latches; do not kill it first.
                print('service could not write the kill latch', file=sys.stderr)

    for number in (signal.SIGTERM, signal.SIGINT, signal.SIGUSR1):
        signal.signal(number, forward)
    try:
        # Its errors may name private paths: only the known ones are passed on.
        errors = tempfile.TemporaryFile()
        with private_snapshot(snapshot) as path:
            child = subprocess.Popen([ADAPTER, 'serve', path], stdout=subprocess.PIPE,
                                     stderr=errors)
            # The first status line follows the configuration read.
            child.stdout.readline()
        listening = True
        for number in pending:
            child.send_signal(number)
        # Exactly one authenticated session; never an implicit retry.
        for line in child.stdout:
            ready = json.loads(line)['status'] == 'connected'
        ready = False
        if child.wait():
            errors.seek(0)
            report_error(errors.read(65536))
            raise RuntimeError('adapter session failed')
    finally:
        if child and child.poll() is None:
            child.kill()
            child.wait()
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('command', choices=['version', 'provision', 'reset', 'serve'])
    parser.add_argument('--config')
    args = parser.parse_args()
    if args.command == 'version':
        print(json.dumps(VERSION, sort_keys=True))
        return
    if not args.config or os.getuid() == 0:
        raise ValueError('explicit private config and non-root user required')
    snapshot, state = load_config(args.config)
    if args.command == 'provision':
        provision(snapshot)
    elif args.command == 'reset':
        reset(snapshot, state)
    else:
        serve(snapshot, state)


if __name__ == '__main__':
    try:
        main()
    except Exception:
        # A parser/filesystem/library error may contain credentials or private paths.
        print('helper service failed; validate private config, state and supervisor enrollment', file=sys.stderr)
        sys.exit(1)
