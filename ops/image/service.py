"""Single-session packaged endpoint service; the supervisor still owns jobs.

No automatic enrollment, reconnect, grant renewal, kill reset or action replay.
"""
import argparse
import json
import os
from pathlib import Path
import re
import signal
import stat
import sys
import tempfile
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'connector/runtime'))
from binding import RuntimeBinding, now

VERSION = json.loads((Path(__file__).parent / 'version.json').read_text())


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
    config = json.loads(read_private(path, 65536), object_pairs_hook=unique_object)
    required = {'configVersion', 'interfaceVersion', 'state', 'runtime_uid', 'runtime_pid',
                'surface', 'bindings', 'servers'}
    optional = {'grant_us', 'minIntervalMs'}
    if (not isinstance(config, dict) or not required <= config.keys()
            or config.keys() - required - optional):
        raise ValueError('unknown or missing configuration field')
    if type(config['configVersion']) is not int or config['configVersion'] != 1:
        raise ValueError('unsupported configuration version')
    if config['interfaceVersion'] != VERSION['interfaceVersion']:
        raise ValueError('unsupported interface version')
    for key, low, high in [('runtime_uid', 0, 2**31-1), ('runtime_pid', 1, 2**31-1),
                           ('grant_us', 1_000_000, 3_600_000_000), ('minIntervalMs', 1, 60000)]:
        if key in config and not integer(config[key], low, high):
            raise ValueError('invalid bounded integer')
    if not isinstance(config['surface'], str) or not re.fullmatch(r'surface:[0-9a-f]{64}', config['surface']):
        raise ValueError('invalid surface identity')
    state = Path(config['state'])
    if not state.is_absolute() or state.resolve() != state:
        raise ValueError('absolute non-symlink state required')
    info = state.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) != 0o700:
        raise ValueError('owned 0700 state required')
    if not isinstance(config['bindings'], list) or not 1 <= len(config['bindings']) <= 128:
        raise ValueError('bounded bindings required')
    for binding in config['bindings']:
        if (not isinstance(binding, dict) or not {'coglet', 'body', 'operations'} <= binding.keys()
                or binding.keys() - {'coglet', 'body', 'operations', 'events'}
                or not isinstance(binding['coglet'], str)
                or not re.fullmatch(r'coglet:[0-9a-f]{64}', binding['coglet'])
                or not isinstance(binding['body'], str) or not re.fullmatch(r'h_[0-9a-f]{8}', binding['body'])):
            raise ValueError('invalid fixed helper binding')
        for key in ['operations', 'events']:
            values = binding.get(key, [])
            if (not isinstance(values, list) or len(values) > 64
                    or any(not isinstance(v, str) for v in values) or len(set(values)) != len(values)):
                raise ValueError('invalid operation/event allowlist')
    if not isinstance(config['servers'], list) or not 1 <= len(config['servers']) <= 128:
        raise ValueError('bounded servers required')
    servers = []
    ids = set()
    from urllib.parse import urlsplit
    for server in config['servers']:
        if not isinstance(server, dict) or set(server) != {'id', 'url', 'tokenFile'}:
            raise ValueError('external credential path required; inline tokens forbidden')
        sid, url = server['id'], server['url']
        if not isinstance(sid, str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,64}', sid) or sid in ids:
            raise ValueError('invalid or duplicate server identity')
        ids.add(sid)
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
        servers.append(dict(id=sid, url=url, token=token))
    snapshot = {k: v for k, v in config.items() if k not in {'configVersion', 'interfaceVersion', 'state'}}
    snapshot['servers'] = servers
    return snapshot, state, 8080


def open_binding(snapshot, state, *, create=False):
    # RuntimeBinding's unchanged private-file and ledger checks stay authoritative.
    # The transient input lives on the deployment's /run/helper tmpfs, never state.
    with tempfile.TemporaryDirectory(prefix='config-', dir='/run/helper') as tmp:
        path = Path(tmp) / 'snapshot.json'
        fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        with os.fdopen(fd, 'w') as stream:
            json.dump(snapshot, stream, allow_nan=False)
        return RuntimeBinding(path, state, create=create)


def health(binding):
    endpoint = binding.endpoint
    ready = (not binding.kill_requested and not binding.domain_stopped
             and endpoint.process is not None and endpoint.process.poll() is None
             and endpoint.grant_expiry > now() and bool(endpoint.routes))
    return dict(version=VERSION['version'], interfaceVersion=VERSION['interfaceVersion'],
                status='connected' if ready else 'not_ready')


def serve(binding, port):
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path not in ('/live', '/ready'):
                self.send_error(404)
                return
            value = health(binding)
            self.send_response(200 if self.path == '/live' or value['status'] == 'connected' else 503)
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
    def stop(*_):
        # Deployment stop is not operator kill/reset. Close effects immediately;
        # existing SDK close records custody. Do not latch a new persistent kill.
        binding.endpoint.stop()
        raise SystemExit(0)
    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    signal.signal(signal.SIGUSR1, lambda *_: binding.request_kill())
    try:
        binding.run()  # Exactly one authenticated session; never an implicit retry.
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('command', choices=['version', 'provision', 'serve'])
    parser.add_argument('--config')
    args = parser.parse_args()
    if args.command == 'version':
        print(json.dumps(VERSION, sort_keys=True))
        return
    if not args.config or os.getuid() == 0:
        raise ValueError('explicit private config and non-root user required')
    snapshot, state, port = load_config(args.config)
    binding = open_binding(snapshot, state, create=args.command == 'provision')
    try:
        if args.command == 'serve':
            serve(binding, port)
    finally:
        binding.close()


if __name__ == '__main__':
    try:
        main()
    except Exception:
        # A parser/filesystem/library error may contain credentials or private paths.
        print('helper service failed; validate private config, state and supervisor enrollment', file=sys.stderr)
        sys.exit(1)
