"""Live-only product supervisor. One enrolled route, one immutable instruction.

No reconnect, grant renewal, outbox replay, kill reset or observed recovery.
"""
import argparse
import copy
import asyncio
import fcntl
import hashlib
import json
import os
from pathlib import Path
import signal
import stat
import sys
import uuid
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread
from urllib.request import urlopen

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(ROOT / 'ops/image'))
from service import read_private
from aide_session import Session
from aide_shim import Binding
from surface import read_bearer
from contract import parse_json, validate_config, validate_job, ContractError, require_resume


def read_job(path):
    return validate_job(parse_json(read_private(path, 1048576)))


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()


def digest(value):
    return hashlib.sha256(canonical(value)).hexdigest()


def private_dir(path):
    info = path.lstat()
    if (path.resolve() != path or not stat.S_ISDIR(info.st_mode)
            or info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) != 0o700):
        raise ContractError('PRIVATE_STATE_REQUIRED')


def write_new(path, value):
    fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY | os.O_NOFOLLOW, 0o600)
    try:
        raw = canonical(value)
        while raw:
            raw = raw[os.write(fd, raw):]
        os.fsync(fd)
    finally:
        os.close(fd)
    directory = os.open(path.parent, os.O_DIRECTORY)
    try:
        os.fsync(directory)
    finally:
        os.close(directory)


class Product:
    def __init__(self, config):
        self.config = config
        self.backend = self.peer = self.session = None
        self.ready = False
        self.stopping = False
        self.fatal = False
        self.lock = None
        self.sent = set()
        self.dispatched = []
        self.initial = None
        self.job_path = Path(config['state']) / 'backend/data/general/job.json'

    def healthy(self):
        if (not self.ready or self.fatal or self.stopping or not self.session
                or self.session.stopped or self.backend.returncode is not None
                or self.peer.returncode is not None):
            return False
        try:
            # Binding owns actual grants + authenticated current route readiness.
            with urlopen('http://127.0.0.1:8080/ready', timeout=.2) as response:
                return response.status == 200
        except Exception:
            return False

    async def close(self):
        self.ready = False
        self.stopping = True
        if self.session:
            await self.session.close()  # revoke effects before awaiting backend cleanup
        for child in [self.peer, self.backend]:
            if child and child.returncode is None:
                child.terminate()
        for child in [self.peer, self.backend]:
            if child and child.returncode is None:
                try:
                    await asyncio.wait_for(child.wait(), self.config['limits']['shutdownMs'] / 1000)
                except asyncio.TimeoutError:
                    child.kill()
                    await child.wait()
        # Only after the policy writer and endpoint are fenced/reaped may the
        # supervisor terminalize unsatisfied mappings. Never infer success.
        if self.job_path.exists() and self.initial is not None:
            journal = read_job(self.job_path)
            if journal['status'] in ('admitted', 'running'):
                journal['status'] = 'uncertain'
                for action in journal['actions']:
                    if action['status'] == 'prepared':
                        action['status'] = 'uncertain'
                temp = self.job_path.with_name('supervisor-' + uuid.uuid4().hex)
                write_new(temp, validate_job(journal))
                os.replace(temp, self.job_path)
                fd = os.open(self.job_path.parent, os.O_DIRECTORY)
                try:
                    os.fsync(fd)
                finally:
                    os.close(fd)
        if self.lock is not None:
            os.close(self.lock)
            self.lock = None

    def authorize(self, message):
        journal = read_job(self.job_path)
        if (journal['job'] != self.initial['job'] or journal['goalHash'] != self.initial['goalHash']
                or journal['authorization'] != self.initial['authorization']
                or journal['audit'] != self.initial['audit'] or not self.healthy()):
            raise ContractError('AUTHORITY_UNAVAILABLE')
        for index, original in enumerate(self.dispatched):
            if (index >= len(journal['actions'])
                    or journal['actions'][index]['logicalId'] != original['logicalId']
                    or journal['actions'][index]['wire'] != original['wire']):
                raise ContractError('DISPATCH_HISTORY_CHANGED')
        wire = message['params']['data']
        action = wire['action']
        matches = [a for a in journal['actions'] if a['wire'] == wire and a['status'] == 'prepared']
        if len(matches) != 1 or action['id'] in self.sent:
            raise ContractError('PRE_DISPATCH_MAPPING_REQUIRED')
        if journal['actions'].index(matches[0]) != len(self.dispatched):
            raise ContractError('PRE_DISPATCH_MAPPING_REQUIRED')
        self.dispatched.append(copy.deepcopy(matches[0]))
        self.sent.add(action['id'])

    async def run(self):
        config = self.config
        state = Path(config['state'])
        private_dir(state)
        if (state / 'killed').exists():
            raise ContractError('KILLED')
        self.lock = os.open(state / 'product.lock', os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
        info = os.fstat(self.lock)
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) != 0o600:
            raise ContractError('PRIVATE_STATE_REQUIRED')
        fcntl.flock(self.lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if self.job_path.exists():
            require_resume(read_job(self.job_path), 0)
        for path in [state / 'transport', self.job_path.parent]:
            path.mkdir(parents=True, mode=0o700, exist_ok=True)
            private_dir(path)
        for s in config['servers']:
            read_bearer(s['tokenFile'])
        read_bearer(config['recordedModel']['tokenFile'])
        transient = Path(os.environ.get('PRODUCT_RUN_ROOT', '/run/helper'))
        # Configuration contains private paths only. Actual bearers never enter it.
        product_config = transient / 'product.json'
        write_new(product_config, config)
        write_new(self.job_path.parent / 'product-config.json', config)
        self.initial = dict(schemaVersion=1, job=config['job'], goalHash=digest(config['job']),
            memory={}, actions=[], status='admitted', resumeAuthority=None,
            authorization=dict(owner=config['binding']['owner'], body=config['binding']['body'],
                coglet=config['binding']['coglet'], surface=config['surface'],
                session=uuid.uuid4().hex, grantEpoch=1,
                backendRevision=config['backend']['revision'], routeEpoch=uuid.uuid4().hex),
            audit=dict(sourceHash=hashlib.sha256((HERE/'policy.mjs').read_bytes()).hexdigest(), configHash=digest(config)))
        write_new(self.job_path, validate_job(self.initial))
        binding_config = dict(configVersion=1, interfaceVersion=config['interfaceVersion'],
            state=str(state/'transport'), surface=config['surface'], runtime_uid=os.getuid(),
            runtime_pid=os.getpid(), servers=config['servers'],
            bindings=[{k: config['binding'][k] for k in ['coglet','body','operations','events']}],
            grant_us=config['limits']['grantUs'], minIntervalMs=config['limits']['minIntervalMs'])
        binding_path = transient / 'binding.json'
        write_new(binding_path, binding_config)
        command = [sys.executable, str(HERE/'surface.py'), '--config', str(binding_path)]
        provision = await asyncio.create_subprocess_exec(*command, '--provision')
        if await provision.wait():
            raise ContractError('BINDING_PROVISION_FAILED')
        self.backend = await asyncio.create_subprocess_exec('node', str(HERE/'backend.mjs'), str(product_config),
            stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, limit=1048577)
        backend_ready = json.loads(await asyncio.wait_for(self.backend.stdout.readline(), 35))
        if backend_ready.get('product') != 'ready':
            raise ContractError('BACKEND_UNAVAILABLE')
        self.peer = await asyncio.create_subprocess_exec(*command)
        for _ in range(500):
            if (state/'transport/runtime.sock').exists():
                break
            if self.peer.returncode is not None:
                raise ContractError('BINDING_UNAVAILABLE')
            await asyncio.sleep(.01)
        self.session = Session(Binding(config['binding']['coglet'], 'helper',
            {'scope':'workspace','coworld':None,'league':None}), config['surface'],
            aide_writer=self.backend.stdin, peer_uid=os.getuid(), peer_pid=self.peer.pid)
        await self.session.start(str(state/'transport/runtime.sock'))
        if self.session.epoch != self.initial['authorization']['grantEpoch']:
            raise ContractError('NEW_INSTRUCTION_REQUIRED')
        self.ready = True
        while True:
            if self.session.stopped or self.peer.returncode is not None:
                raise ContractError('ROUTE_AUTHORITY_LOST')
            try:
                raw = await asyncio.wait_for(self.backend.stdout.readline(), .1)
            except asyncio.TimeoutError:
                continue
            if not raw:
                raise ContractError('BACKEND_UNAVAILABLE')
            message = json.loads(raw)
            if message.get('method') != 'surface.act':
                raise ContractError('BACKEND_PROTOCOL_ERROR')
            self.authorize(message)  # no await before the actual session per-send fence
            reply = await self.session.act(message, authenticated_agent='helper')
            await self.session.write_aide(reply)


async def main(path):
    # strict parser before constructing any backend/endpoint/state owner
    config = validate_config(parse_json(read_private(path, 65536)))
    if os.getuid() == 0:
        raise ContractError('NONROOT_REQUIRED')
    product = Product(config)
    class Health(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path not in ('/live','/ready'):
                self.send_error(404)
                return
            ready = product.healthy()
            self.send_response(200 if self.path == '/live' or ready else 503)
            self.end_headers()
            self.wfile.write(json.dumps({'status':'ready' if ready else 'not_ready','configVersion':2}).encode())
        def log_message(self, *_):
            pass
    class HealthServer(HTTPServer):
        def get_request(self):
            connection, address = super().get_request()
            connection.settimeout(1)
            return connection, address
    server = HealthServer(('127.0.0.1',config['health']['port']), Health)
    server.timeout = .5
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    task = asyncio.current_task()
    loop = asyncio.get_running_loop()
    loop.add_signal_handler(signal.SIGTERM, task.cancel)
    loop.add_signal_handler(signal.SIGINT, task.cancel)
    def kill():
        product.ready = False
        if product.session:
            product.session.stop('operator kill')
        if product.peer and product.peer.returncode is None:
            product.peer.send_signal(signal.SIGUSR1)
        state = Path(config['state'])
        private_dir(state)
        if not (state / 'killed').exists():
            write_new(state / 'killed', {'killed': True})
        task.cancel()
    loop.add_signal_handler(signal.SIGUSR1, kill)
    try:
        await product.run()
    except asyncio.CancelledError:
        pass
    except BaseException:
        product.fatal = True
        raise
    finally:
        await product.close()
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--config', required=True)
    args = parser.parse_args()
    try:
        asyncio.run(main(args.config))
    except Exception as error:
        import traceback
        frames = ','.join(Path(f.filename).name+':'+str(f.lineno) for f in traceback.extract_tb(error.__traceback__))
        print('product failed: '+(error.code if isinstance(error, ContractError) else type(error).__name__)+' ['+frames+']', file=sys.stderr)
        sys.exit(1)
