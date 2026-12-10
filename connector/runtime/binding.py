"""Coglet surface-0.1 binding to the actual multi-endpoint Connector.

Only the trusted supervisor configures identity, helper bindings and grants.
Runtime transport is the pinned SDK's authenticated AF_UNIX/u32be/CBOR protocol.
The private Node child IPC is an implementation detail, not a runtime protocol.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import select
import signal
import stat
import subprocess
import sys
import tempfile
import time
import uuid

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE / 'vendor'))
from coglet_surface import Surface, Operation, Rejection, UnixListener
from coglet_surface.codec import encode_profile
from coglet_surface.transport import Frames
from jsonschema import Draft202012Validator
from referencing import Registry, Resource
from runtime_transport import serve_binding
from event_numbers import pack_event


def verify_pin():
    manifest = json.loads((HERE / 'upstream.json').read_text())
    for name, digest in manifest['files'].items():
        if hashlib.sha256((HERE / name).read_bytes()).hexdigest() != digest:
            raise RuntimeError('pinned coglet artifact changed: ' + name)
    return manifest


def now():
    return time.monotonic_ns() // 1000


def private_file(path):
    info = Path(path).lstat()
    if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid()
            or stat.S_IMODE(info.st_mode) != 0o600):
        raise PermissionError('owned 0600 regular file required')


class McOperation(Operation):
    @property
    def uri(self):
        directory, leaf = ('events', 'data') if self.direction == 'event' else ('ops', 'args')
        return f'https://softmax.com/craftmax/spec/v0.1/{directory}/{self.name}.json#/properties/{leaf}'


def poll_child(proc):
    # SIGUSR1 synchronously kills AND waits for this child. Defer it only
    # across nonblocking poll's non-reentrant waitpid lock, never a control
    # turn, blocking wait, durable write or queue operation. Restoring the
    # exact old mask can run the handler and invalidate the captured handle.
    previous = signal.pthread_sigmask(signal.SIG_BLOCK, {signal.SIGUSR1})
    try:
        return proc.poll()
    finally:
        signal.pthread_sigmask(signal.SIG_SETMASK, previous)


class Endpoint:
    """One disposable stop domain. No respawn/replay inside a runtime session."""
    def __init__(self, config, audit):
        self.process = None
        self.routes = {}
        self.incarnation = None
        self.results = []
        self.events = []
        self.epoch = None
        self.grant_expiry = 0
        self.last_lease = 0
        self.start_deadline = None
        self.parser = Frames()
        self.config = json.loads(json.dumps(config))
        self.audit = audit
        self.pending = {}

    def start(self):
        if self.process is not None:
            raise RuntimeError('endpoint incarnation already exists')
        # Inherit an anonymous snapshot, never reopen the mutable supervisor path.
        with tempfile.TemporaryFile() as snapshot:
            snapshot.write(json.dumps(self.config, allow_nan=False).encode())
            snapshot.flush()
            snapshot.seek(0)
            self.process = subprocess.Popen(
                ['node', str(HERE / 'endpoint.mjs'), str(snapshot.fileno()), str(self.audit)],
                pass_fds=(snapshot.fileno(),), stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        os.set_blocking(self.process.stdin.fileno(), False)
        os.set_blocking(self.process.stdout.fileno(), False)
        self.last_lease = 0
        self.start_deadline = now() + 5_000_000
        self.poll()

    def stop(self):
        # Popen owns an unreaped child: its PID cannot be recycled under this handle.
        # Signal first, independent of its IPC/WS/logging queues. Reap before reuse.
        proc, self.process = self.process, None
        self.routes.clear()
        self.pending.clear()
        self.results.clear()
        self.events.clear()
        if proc is not None:
            # kill() may poll internally, but the handle is already detached:
            # a nested SIGUSR1 cannot wait on this same Popen lock. The explicit
            # wait below stays unmasked; only ordinary attached polls defer it.
            proc.kill()
            proc.wait(timeout=2)
            proc.stdin.close()
            proc.stdout.close()

    def send(self, message):
        proc = self.process
        if proc is None or poll_child(proc) is not None or self.process is not proc:
            raise ChildProcessError('endpoint unavailable')
        raw = json.dumps(message, separators=(',', ':'), allow_nan=False).encode()
        if len(raw) > 60_000:
            raise RuntimeError('bounded IPC command exceeded')
        packet = len(raw).to_bytes(4, 'big') + raw
        # One small command, no hidden queue. A short/blocked write fences the child.
        if os.write(proc.stdin.fileno(), packet) != len(packet):
            raise RuntimeError('partial IPC command')

    def poll(self):
        proc = self.process
        if proc is None:
            return
        try:
            self._poll(proc)
        except (OSError, ValueError, ChildProcessError):
            # SIGUSR1 synchronously detaches/kills/reaps this exact child and
            # closes its pipes. Only that handle invalidation is benign; a
            # failure on the still-current child must remain visible.
            if self.process is proc:
                raise

    def _poll(self, proc):
        if poll_child(proc) is not None:
            raise ChildProcessError('endpoint process exited')
        if self.process is not proc:
            return  # pending SIGUSR1 ran when poll_child restored the mask
        if self.incarnation is None and now() >= self.start_deadline:
            raise RuntimeError('endpoint ready timeout')
        self.heartbeat()
        # Bounded work per control turn; output/parser caps are enforced by SDK Frames.
        for _ in range(16):
            if self.process is not proc:
                return
            try:
                data = os.read(proc.stdout.fileno(), 65536)
            except BlockingIOError:
                break
            if not data:
                raise ChildProcessError('endpoint EOF')
            for raw in self.parser.feed(data):
                if self.process is not proc:
                    return
                message = json.loads(raw)
                if message['type'] == 'ready':
                    if self.incarnation is not None:
                        raise RuntimeError('repeated endpoint identity')
                    self.incarnation = message['incarnation']
                    # Arm in the ready-consuming turn, before any further
                    # control work can consume the short dispatch lease.
                    self.heartbeat(force=True)
                elif message['incarnation'] != self.incarnation:
                    raise RuntimeError('stale endpoint identity')
                elif message['type'] == 'routes':
                    self.routes = {r['body']: r for r in message['routes']}
                elif message['type'] == 'event':
                    if len(self.events) >= 128:
                        raise RuntimeError('endpoint event overflow')
                    self.events.append(message)
                elif message['type'] == 'result':
                    if len(self.results) >= 64:
                        raise RuntimeError('endpoint result overflow')
                    self.results.append(message)
                else:
                    raise RuntimeError('unknown endpoint message')

    def heartbeat(self, *, force=False):
        # Cooperative progress only, on the serialized control thread. Never
        # renew from a background timer: a stuck SDK call must still lose lease.
        proc = self.process
        if proc is None or self.incarnation is None:
            return
        try:
            if force or now() - self.last_lease >= 100_000:
                self.send(dict(type='lease', epoch=self.epoch, grant_expiry=self.grant_expiry,
                               until=min(now() + 400_000, self.grant_expiry)))
                self.last_lease = now()
        except (OSError, ValueError, ChildProcessError):
            if self.process is proc:
                raise

    def dispatch(self, operation, binding, args, context):
        route = self.routes[binding['body']]
        token = uuid.uuid4().hex
        self.pending[token] = context
        self.send(dict(type='act', token=token, incarnation=self.incarnation,
                       op=operation, body=binding['body'], args=args,
                       server=route['server'], generation=route['generation'], routeToken=route['routeToken'], deadline=context.deadline,
                       coglet=context.coglet, action_id=context.action_id, grant_epoch=context.epoch,
                       grant_expiry=self.grant_expiry))
        return None


class HostSurface(Surface):
    """Pinned SDK semantics with a serialized host-progress boundary.

    Operation validation and whole-frame validation/encoding each traverse large
    Paper observations. Checkpoint between them, not on a timer while either is
    stuck. The SDK still owns validation, custody, queues and final authority.
    """
    def __init__(self, *args, checkpoint, **kwargs):
        self.checkpoint = checkpoint
        super().__init__(*args, **kwargs)

    def _emit(self, *args, **kwargs):
        if kwargs.get('event_authority') is not None:
            self.checkpoint(force=True)
        return super()._emit(*args, **kwargs)


class RuntimeBinding:
    """Serialized SDK authority, with all endpoint effects fenced by child lifetime."""
    def __init__(self, config_path, state, *, create=False, clock=None, fixture_stop=None):
        verify_pin()
        private_file(config_path)
        self.config = json.loads(Path(config_path).read_text())
        self.state = Path(state)
        info = self.state.lstat()
        if (not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid()
                or stat.S_IMODE(info.st_mode) != 0o700 or self.state.resolve() != self.state.absolute()):
            raise PermissionError('owned private non-symlink state directory required')
        self.kill_requested = (self.state / 'killed').exists()
        if self.kill_requested:
            private_file(self.state / 'killed')
        self.bindings = {b['coglet']: b for b in self.config['bindings']}
        if (len(self.bindings) != len(self.config['bindings'])
                or len({b['body'] for b in self.bindings.values()}) != len(self.bindings)
                or not self.bindings):
            raise ValueError('unique coglet/helper bindings required')
        uid, pid = self.config['runtime_uid'], self.config['runtime_pid']
        if type(uid) is not int or uid < 0 or type(pid) is not int or pid <= 0:
            raise ValueError('explicit supervised runtime UID and PID required')
        self.endpoint = Endpoint(self.config, self.state / 'endpoint-audit.jsonl')
        self.domain_stopped = False
        ops = sorted({op for b in self.bindings.values() for op in b['operations']})
        schemas = {}
        registry = Registry()
        for path in sorted((ROOT / 'spec/v0.1').rglob('*.json')):
            doc = json.loads(path.read_text())
            if '$id' in doc:
                registry = registry.with_resource(doc['$id'], Resource.from_contents(doc))
        self.validators = {}
        gone = json.loads((ROOT / 'spec/v0.1/events/body.gone.json').read_text())
        self.gone_validator = Draft202012Validator(gone, registry=registry)
        schema_pin = hashlib.sha256(b''.join(p.read_bytes() for p in sorted((ROOT / 'spec/v0.1').rglob('*.json')))).hexdigest()
        for op in ops:
            if not op.startswith('mc.') or '/' in op or op.count('.') != 1:
                raise ValueError('invalid configured operation')
            path = ROOT / 'spec/v0.1/ops' / f'{op}.json'
            doc = json.loads(path.read_text())
            Draft202012Validator.check_schema(doc)
            self.validators[op] = Draft202012Validator(doc, registry=registry)
        self.event_owners = {}
        for coglet, b in self.bindings.items():
            for name in b.get('events', []):
                if name in self.event_owners or name.count('.') != 1 or '/' in name:
                    raise ValueError('each private event kind requires one enrolled owner; use per-helper surfaces')
                self.event_owners[name] = coglet
                doc = json.loads((ROOT / 'spec/v0.1/events' / f'{name}.json').read_text())
                self.validators[name] = Draft202012Validator(doc, registry=registry)
        extensions = {op: dict(entry='mc.control', direction='action', input='common:profile-map',
                               output='common:profile-map') for op in ops}
        extensions.update({name: dict(entry='mc.control', direction='event', input='common:profile-map', output=None)
                           for name in self.event_owners})
        def stop_domain():
            was_live = self.endpoint.process is not None
            self.endpoint.stop()
            # Reflex stays independent of SQLite/output queues. The next control
            # turn terminalizes every admission stranded by this shared stop.
            # SDK startup recovery can also stop before any child is launched.
            if was_live:
                self.domain_stopped = True
            if fixture_stop is not None:
                fixture_stop()
        self.surface = HostSurface(self.config['surface'], self.bindings, self.state / 'receipts.sqlite',
                               checkpoint=self.endpoint.heartbeat, create=create, clock=clock,
                               stop=stop_domain, extensions=extensions, schemas=schemas)
        # Bind supervisor policy to identity/ledger: config changes cannot silently
        # reassign historical coglet receipts to another helper after a restart.
        binding_pin = hashlib.sha256(encode_profile(dict(bindings=self.config['bindings'], schema_pin=schema_pin,
                                                        servers=[dict(id=s['id'], url=s['url']) for s in self.config['servers']]))).hexdigest()
        row = self.surface.db.execute("SELECT value FROM meta WHERE key='craftmax_binding'").fetchone()
        if row is None and not create:
            self.surface.close()
            raise RuntimeError('missing binding custody')
        if row is not None and row[0] != binding_pin:
            self.surface.close()
            raise RuntimeError('binding changed: reconcile and rotate surface identity')
        with self.surface.db:
            self.surface.db.execute("INSERT OR IGNORE INTO meta VALUES ('craftmax_binding', ?)", (binding_pin,))
        if self.kill_requested:
            self.surface._set('killed', 1)
        for op in ops:
            self.surface.register(McOperation(op, 'mc.control', 'action', 'common::profile-map',
                'common::profile-map', (),
                lambda args, ctx, n=op: self.prepare(n, args, ctx),
                lambda args, ctx, n=op: self.endpoint.dispatch(n, self.bindings[ctx.coglet], args, ctx)))

        for name in self.event_owners:
            self.surface.register(McOperation(name, 'mc.control', 'event', 'common::profile-map', None, (),
                                              lambda *_: None, lambda *_: None))

    def prepare(self, op, args, context):
        binding = self.bindings[context.coglet]
        route = self.endpoint.routes.get(binding['body'])
        if op not in binding['operations']:
            raise Rejection('permission_denied')
        if not route or op not in route['capabilities']['ops']:
            raise Rejection('unavailable', 'helper route/capability unavailable')
        remaining = (context.deadline - now()) // 1_000_000
        if remaining < 1:
            raise Rejection('deadline_exceeded')
        if len(self.endpoint.pending) >= 64:
            raise Rejection('resource_exhausted')
        if not self.validators[op].is_valid(dict(body=binding['body'], deadline_s=min(60, remaining), args=args)):
            raise Rejection('invalid_argument')

    def configure(self):
        # No automatic child restart after any stop. A new connection is required.
        if self.surface._get('killed'):
            self.surface.grant([])
            return
        # One stop domain: every enrolled grant shares this exclusive bound.
        self.endpoint.grant_expiry = now() + self.config.get('grant_us', 60_000_000)
        self.surface.grant([dict(coglet=c, operations=b['operations'] + b.get('events', []), resources=[],
                                 expires=self.endpoint.grant_expiry)
                            for c, b in self.bindings.items()])
        self.endpoint.epoch = self.surface._get('epoch')
        self.endpoint.start()

    def poll(self):
        if self.kill_requested and not self.surface._get('killed'):
            self.surface.kill('local operator off-switch')
        if self.domain_stopped:
            for coglet, aid, _ in self.surface._pending():
                self.surface.complete(coglet, aid, status='cancelled',
                                      error=Rejection('unavailable', 'shared endpoint stop domain closed').error)
        try:
            self.endpoint.poll()
        except (ChildProcessError, BrokenPipeError):
            # The independently expiring child may close before serve's next SDK
            # tick. Apply normal grant revocation/custody rather than aborting
            # delivery of the empty snapshot. Other child failures remain fatal.
            if not self.endpoint.grant_expiry or now() < self.endpoint.grant_expiry:
                raise
            self.surface.tick()
            if self.endpoint.process is not None:
                raise
        # A signal may have stopped the child DURING endpoint.poll(). Marshal
        # SDK kill now, before processing stale buffered events/results or output.
        if self.kill_requested and not self.surface._get('killed'):
            self.surface.kill('local operator off-switch')
        events, self.endpoint.events = self.endpoint.events, []
        # Adapter safety control is authority, not an optional private subscription.
        # Connector has already authenticated and generation/route-fenced this event.
        # Inspect the whole batch before releasing any buffered private data/results.
        bodies = {b['body'] for b in self.bindings.values()}
        for message in events:
            notification = message['message']
            params = notification['params']
            if (notification['method'] == 'body.gone' and params['body'] in bodies
                    and self.gone_validator.is_valid(params) and params['data']['reason'] == 'killed'):
                self.kill('authenticated adapter kill')
                return
        for message in events:
            self.endpoint.heartbeat()
            notification = message['message']
            name, params = notification['method'], notification['params']
            coglet = self.event_owners.get(name)
            if coglet is None or params['body'] != self.bindings[coglet]['body']:
                continue  # not provisioned for this authenticated runtime
            if not self.validators[name].is_valid(params):
                raise RuntimeError('invalid selected event schema')
            payload = pack_event(params['data'])
            # Large Paper state validation and SDK whole-frame validation are
            # separate bounded steps. Start the latter with a fresh lease,
            # rather than spending its budget on both plus the polling interval.
            self.endpoint.heartbeat(force=True)
            try:
                self.surface.event(coglet, name, payload, epoch=message['epoch'])
            except Rejection:
                pass  # revoked/expired private input is discarded, never relabelled
        for message in self.endpoint.results:
            self.endpoint.heartbeat()
            ctx = self.endpoint.pending.pop(message['token'], None)
            if ctx is None:
                raise RuntimeError('unknown endpoint custody token')
            value = message['value']
            # SDK has no floats. Preserve unrepresentable endpoint evidence only
            # in the durable audit, never round/coerce it into a different receipt.
            try:
                encode_profile(value)
                if value.get('source') == 'adapter' and value['result']['status'] == 'done':
                    self.surface.complete(ctx.coglet, ctx.action_id, result=value)
                else:
                    error = Rejection('unavailable', 'endpoint did not confirm completion').error
                    error['details'] = value
                    self.surface.complete(ctx.coglet, ctx.action_id, status='failed', error=error)
            except (ValueError, TypeError):
                self.surface.complete(ctx.coglet, ctx.action_id, status='failed',
                                      error=Rejection('unavailable', 'endpoint evidence outside CBOR profile; retained in audit').error)
        self.endpoint.results.clear()

    def request_kill(self):
        self.endpoint.stop()  # independent reflex before any durable/queue work
        marker = self.state / 'killed'
        fd = os.open(marker, os.O_WRONLY | os.O_CREAT | os.O_NOFOLLOW, 0o600)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)
        directory = os.open(self.state, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)
        self.kill_requested = True

    def kill(self, reason='local operator off-switch'):
        self.request_kill()
        self.surface.kill(reason)

    def close(self):
        self.endpoint.stop()
        self.surface.close()

    def run(self):
        with UnixListener(self.state / 'runtime.sock', runtime_uid=self.config['runtime_uid'],
                          runtime_pid=self.config['runtime_pid']) as listener:
            with listener.accept() as peer:
                if self.surface._get('killed'):
                    return  # local reset plus a fresh authenticated connection required
                try:
                    serve_binding(self, peer.fileno())
                except ConnectionResetError:
                    # AF_UNIX peer close with unread health is reset, not EOF.
                    # serve's finally has already revoked grants/stopped effects.
                    # Internal child pipes cannot raise ECONNRESET; keep their
                    # errors visible rather than swallowing arbitrary I/O faults.
                    return


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--config', required=True)
    parser.add_argument('--state', required=True)
    parser.add_argument('--provision', action='store_true', help='fresh identity/ledger only; no server')
    parser.add_argument('--reset', action='store_true', help='explicit local operator reset while disconnected')
    args = parser.parse_args()
    binding = RuntimeBinding(args.config, args.state, create=args.provision)
    try:
        if args.provision:
            return
        if args.reset:
            binding.surface.reset()
            (binding.state / 'killed').unlink(missing_ok=True)
            directory = os.open(binding.state, os.O_RDONLY | os.O_DIRECTORY)
            try:
                os.fsync(directory)
            finally:
                os.close(directory)
            return
        # Signals are local supervisor reflexes, never runtime protocol requests.
        def killed(*_):
            binding.request_kill()
        signal.signal(signal.SIGUSR1, killed)
        binding.run()
    finally:
        binding.close()


if __name__ == '__main__':
    main()
