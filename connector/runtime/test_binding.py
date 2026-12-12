"""Real AF_UNIX -> pinned SDK/ledger -> Node Connector -> real WS fake endpoint."""
import json
from contextlib import closing
import os
from pathlib import Path
import select
import signal
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
import unittest
import uuid

sys.path.insert(0, str(Path(__file__).resolve().parent))
from binding import RuntimeBinding, now, verify_pin
from coglet_surface.codec import encode_profile, decode_profile
from coglet_surface.transport import frame, UnixListener

HERE = Path(__file__).resolve().parent
COGLET = 'coglet:' + '1' * 64
OTHER = 'coglet:' + '2' * 64
SURFACE = 'surface:' + 'a' * 64


class RuntimeTests(unittest.TestCase):
    def setUp(self, *, events=('body.appeared', 'mc.state')):
        self.tmp = tempfile.TemporaryDirectory(prefix='cm-runtime-', dir=os.environ.get('TMPDIR'))
        self.state = Path(self.tmp.name)
        self.fixture = subprocess.Popen(['node', str(HERE / 'fixture.mjs')], stdin=subprocess.PIPE,
                                        stdout=subprocess.PIPE, text=True)
        server = json.loads(self.fixture.stdout.readline())
        self.config = dict(surface=SURFACE, runtime_uid=os.getuid(), runtime_pid=os.getpid(),
                           servers=[server], minIntervalMs=1,
                           bindings=[dict(coglet=COGLET, body='h_00000001', operations=['mc.stop', 'mc.goto'], events=list(events))])
        self.path = self.state / 'config.json'
        self.save()
        self.binding = RuntimeBinding(self.path, self.state, create=True)
        self.state_validator = self.binding.validators['mc.state']
        self.binding.close()
        self.binding = None
        self.proc = None
        self.peer = None

    def save(self):
        self.path.write_text(json.dumps(self.config))
        self.path.chmod(0o600)

    def tearDown(self):
        if self.peer:
            self.peer.close()
        if self.proc:
            self.proc.terminate()
            self.proc.wait(timeout=5)
            self.proc.stderr.close()
        if self.binding:
            self.binding.close()
        self.fixture.stdin.close()
        self.fixture.wait(timeout=5)
        self.fixture.stdout.close()
        self.tmp.cleanup()

    def control(self, **message):
        self.fixture.stdin.write(json.dumps(message) + '\n')
        self.fixture.stdin.flush()
        return json.loads(self.fixture.stdout.readline())

    def connect(self):
        self.proc = subprocess.Popen([sys.executable, str(HERE / 'binding.py'), '--config', str(self.path),
                                      '--state', str(self.state)], stderr=subprocess.PIPE)
        end = time.monotonic() + 5
        while not (self.state / 'runtime.sock').exists():
            if self.proc.poll() is not None:
                self.fail(self.proc.stderr.read().decode())
            if time.monotonic() >= end:
                self.fail('runtime startup timeout')
            time.sleep(.01)
        self.peer = socket.socket(socket.AF_UNIX)
        self.peer.settimeout(4)
        self.peer.connect(str(self.state / 'runtime.sock'))
        hello = self.receive('hello')
        self.send('hello_reply', dict(selection=dict(version='0.1'), correlation_id=hello['correlation_id']))
        capabilities = self.receive('capabilities')
        self.assertEqual(set(capabilities['entries'][0]['actions']), {'mc.stop', 'mc.goto'})
        grants = self.receive('grants')
        self.epoch = grants['epoch']
        if not grants['entries']:
            return
        # Endpoint startup is not authority; wait for fixture's authenticated announcement.
        end = time.monotonic() + 2
        while self.control(type='stats')['connections'] == 0:
            if time.monotonic() > end:
                self.fail('endpoint startup timeout')
            time.sleep(.01)
        observation = self.receive('event')
        self.assertEqual(observation['kind'], 'body.appeared')
        self.assertEqual(observation['payload']['kind'], 'allay')

    def send(self, kind, body):
        self.peer.sendall(frame(encode_profile(dict(type=kind, body=body))))

    def receive(self, kind=None):
        def exact(n):
            data = b''
            while len(data) < n:
                part = self.peer.recv(n - len(data))
                if not part:
                    # The socket can close before exception unwinding emits stderr.
                    # Never block reading a pipe while the runtime is still alive.
                    deadline = time.monotonic() + .5
                    try:
                        returncode = self.proc.wait(timeout=.5)
                    except subprocess.TimeoutExpired:
                        returncode = None
                    # Descendants can inherit stderr even after the runtime exits.
                    # Both time and bytes are bounded, including partial tracebacks.
                    fd = self.proc.stderr.fileno()
                    os.set_blocking(fd, False)
                    stderr = bytearray()
                    while len(stderr) < 16_384:
                        try:
                            chunk = os.read(fd, 16_384 - len(stderr))
                        except BlockingIOError:
                            remaining = deadline - time.monotonic()
                            if remaining <= 0 or not select.select([fd], [], [], remaining)[0]:
                                break
                            continue
                        if not chunk:
                            break
                        stderr.extend(chunk)
                        if time.monotonic() >= deadline:
                            break
                    self.fail(f'EOF waiting for {kind}: returncode={returncode}; '
                              f'stderr={stderr.decode(errors="replace")}')
                data += part
            return data
        while True:
            n = int.from_bytes(exact(4), 'big')
            self.assertLessEqual(n, 1_048_576)
            m = decode_profile(exact(n))
            if kind is None or m['type'] == kind:
                return m['body']
            self.assertEqual(m['type'], 'health', m)

    def action(self, aid='act1', *, epoch=None, coglet=COGLET, op='mc.stop', args=None, deadline=None):
        aid = uuid.uuid4().hex
        body = dict(grant_epoch=self.epoch if epoch is None else epoch,
                    action=dict(id=aid, coglet=coglet, capability=op, args=args or {},
                                deadline=deadline or now() + 5_000_000, correlation_id=aid))
        self.send('act', body)
        return body

    def test_receive_eof_bounds_stderr_with_inherited_writer(self):
        self.proc = subprocess.Popen([sys.executable, '-c',
            'import os,time; os.write(2,b"runtime diagnostic"); '
            'pid=os.fork(); time.sleep(30) if pid == 0 else os._exit(7)'],
            stderr=subprocess.PIPE, start_new_session=True)
        self.peer, closed = socket.socketpair()
        closed.close()
        try:
            self.assertEqual(self.proc.wait(timeout=2), 7)
            start = time.monotonic()
            with self.assertRaisesRegex(AssertionError, 'returncode=7; stderr=runtime diagnostic'):
                self.receive('kill')
            self.assertLess(time.monotonic() - start, 1.5)
        finally:
            os.killpg(self.proc.pid, signal.SIGKILL)

    def test_authenticated_dispatch_durable_exact_retry_and_conflict(self):
        self.connect()
        body = self.action()
        self.assertTrue(self.receive('accept')['accepted'])
        outcome = self.receive('event')
        self.assertEqual(outcome['kind'], 'action.outcome')
        self.assertEqual(outcome['payload']['status'], 'succeeded')
        self.assertEqual(outcome['payload']['result']['source'], 'adapter')
        self.assertEqual(len(self.control(type='stats')['applications']), 1)
        self.send('act', body)
        self.assertTrue(self.receive('accept')['accepted'])
        retry = self.receive('event')
        self.assertEqual(retry['payload'], outcome['payload'])
        self.assertGreater(retry['seq'], outcome['seq'])
        self.assertEqual(len(self.control(type='stats')['applications']), 1)
        body['grant_epoch'] += 1
        self.send('act', body)
        self.assertEqual(self.receive('accept')['error']['code'], 'conflict')
        with closing(sqlite3.connect(self.state / 'receipts.sqlite')) as db:
            self.assertEqual(db.execute('SELECT count(*) FROM actions WHERE outcome IS NOT NULL').fetchone()[0], 1)
        audit = (self.state / 'endpoint-audit.jsonl').read_text()
        self.assertNotIn('729087310456', audit)
        self.assertIn('"type":"result"', audit)

    def test_numeric_reflection_is_redacted_in_actual_child_audit(self):
        self.connect()
        message = json.loads((HERE / '../../spec/v0.1/examples/valid/event.body.appeared.json').read_text())['message']
        message['params'].update(body='h_00000001', seq=2, at=729087310456)
        self.control(type='wire', message=message)
        observation = self.receive('event')
        self.assertEqual(observation['kind'], 'body.appeared')
        audit = (self.state / 'endpoint-audit.jsonl').read_text()
        self.assertNotIn('729087310456', audit)
        rows = [json.loads(line) for line in audit.splitlines()]
        reflected = [r for r in rows if r.get('message', {}).get('params', {}).get('seq') == 2]
        self.assertEqual(len(reflected), 1)
        self.assertEqual(reflected[0]['message']['params']['at'], '[REDACTED]')

    def test_fractional_selected_events_cross_authenticated_sdk_and_node_ws(self):
        # Same real-process diagnostic path as attachment 698, now positive for
        # schema-valid fractional hp. Synthetic endpoint, NOT Paper acceptance.
        self.connect()
        messages = []
        expected_payloads = []
        for seq, hp in enumerate((19.5, 19.333333333333332, 0.1, 20), 2):
            wire = json.loads((HERE / '../../spec/v0.1/examples/valid/event.mc.state.json').read_text())['message']
            wire['params'].update(body='h_00000001', seq=seq)
            wire['params']['data']['hp'] = hp
            # Both the actual binding and this explicit assertion use the selected
            # local schema; no fractional block-coordinate mismatch is invented.
            self.assertTrue(self.state_validator.is_valid(wire['params']))
            expected_payloads.append(wire['params']['data'])
            self.control(type='wire', message=wire)
            observation = self.receive('event')
            self.assertEqual(observation['kind'], 'mc.state')
            messages.append(dict(type='event', body=observation))
        relay = subprocess.run(['node', str(HERE / 'numbers_ws_fixture.mjs')],
                               input=json.dumps(messages), text=True, capture_output=True, timeout=10)
        self.assertEqual(relay.returncode, 0, relay.stderr)
        delivered = json.loads(relay.stdout)
        self.assertEqual([m['body']['payload'] for m in delivered], expected_payloads)
        self.assertEqual([m['body']['payload']['hp'] for m in delivered],
                         [19.5, 19.333333333333332, 0.1, 20])
        self.assertNotIn('__craftmax_decimal_v1__', relay.stdout)

    def test_epoch_coglet_and_arguments_denied_before_endpoint(self):
        self.connect()
        self.action('stale', epoch=self.epoch + 1)
        self.assertEqual(self.receive('accept')['error']['code'], 'permission_denied')
        self.action('foreign', coglet=OTHER)
        self.assertEqual(self.receive('accept')['error']['code'], 'permission_denied')
        self.action('bad', args=dict(unexpected=True))
        self.assertEqual(self.receive('accept')['error']['code'], 'invalid_argument')
        self.assertEqual(self.control(type='stats')['applications'], [])

    def test_kill_stops_child_latches_and_denies(self):
        self.connect()
        self.control(type='hold', value=True)
        self.action()
        self.assertTrue(self.receive('accept')['accepted'])
        os.kill(self.proc.pid, signal.SIGUSR1)
        # SDK emits cancellation outcome plus kill/stopped health (queue prioritizes kill).
        self.receive('kill')
        health = self.receive('health')
        self.assertEqual(health['state'], 'stopped')
        self.assertEqual(health['pending'], 0)
        self.action('afterkill')
        # Cancellation outcome can precede this accept, and must remain terminal.
        m = self.receive()
        while 'accepted' not in m:
            if 'kind' in m:
                self.assertEqual(m['kind'], 'action.outcome')
                self.assertEqual(m['payload']['status'], 'cancelled')
            else:
                # Periodic stopped health may interleave with terminal custody.
                self.assertEqual(m['state'], 'stopped')
                self.assertEqual(m['pending'], 0)
            m = self.receive()
        self.assertFalse(m['accepted'])
        self.assertEqual(m['error']['code'], 'permission_denied')
        count = len(self.control(type='stats')['applications'])
        time.sleep(.1)
        self.assertEqual(len(self.control(type='stats')['applications']), count)
        with closing(sqlite3.connect(self.state / 'receipts.sqlite')) as db:
            self.assertEqual(db.execute("SELECT value FROM meta WHERE key='killed'").fetchone()[0], '1')

    def test_signal_inside_endpoint_poll_retains_live_kill_and_terminal_custody(self):
        from unittest.mock import patch
        # Trace the real subprocess, not a mocked poll: deliver actual SIGUSR1
        # immediately before its read on an already-captured child handle.
        arm, fired = self.state / 'signal-arm', self.state / 'signal-fired'
        bootstrap = r'''
import inspect, os, runpy, signal, sys
from pathlib import Path
sys.path.insert(0, str(Path(sys.argv[1]).parent))
from binding import Endpoint
poll = getattr(Endpoint, '_poll', Endpoint.poll)
lines, start = inspect.getsourcelines(poll)
target = start + next(i for i, line in enumerate(lines) if 'data = os.read' in line)
arm, fired = map(Path, sys.argv[-2:])
def trace(frame, event, arg):
    if (event == 'line' and frame.f_code.co_filename == poll.__code__.co_filename
            and frame.f_lineno == target and arm.exists() and not fired.exists()):
        os.kill(os.getpid(), signal.SIGUSR1)
        proc = frame.f_locals['proc']
        assert proc.poll() is not None
        fired.touch()
    return trace
def calls(frame, event, arg):
    if (event == 'call' and frame.f_code.co_filename == poll.__code__.co_filename
            and frame.f_code.co_name == poll.__name__):
        return trace
    return None
sys.settrace(calls)
sys.argv = sys.argv[1:-2]
runpy.run_path(sys.argv[0], run_name='__main__')
'''
        popen = subprocess.Popen
        def traced(argv, **kwargs):
            return popen([argv[0], '-c', bootstrap, *argv[1:], str(arm), str(fired)], **kwargs)
        with patch('test_binding.subprocess.Popen', side_effect=traced):
            self.connect()
        self.control(type='hold', value=True)
        body = self.action()
        self.assertTrue(self.receive('accept')['accepted'])
        arm.touch()
        self.receive('kill')
        health = self.receive('health')
        self.assertEqual(health['state'], 'stopped')
        self.assertEqual(health['pending'], 0)
        outcome = self.receive('event')
        self.assertEqual(outcome['kind'], 'action.outcome')
        self.assertEqual(outcome['payload']['id'], body['action']['id'])
        self.assertEqual(outcome['payload']['status'], 'cancelled')
        self.assertTrue(fired.exists())
        self.assertTrue((self.state / 'killed').exists())
        self.assertIsNone(self.proc.poll(), 'kill must not accidentally close the runtime session')
        self.action()
        self.assertEqual(self.receive('accept')['error']['code'], 'permission_denied')
        with closing(sqlite3.connect(self.state / 'receipts.sqlite')) as db:
            row = db.execute('SELECT outcome FROM actions WHERE id=?', (body['action']['id'],)).fetchone()
            self.assertEqual(decode_profile(row[0]), outcome['payload'])

    def locked_poll_signal(self, site):
        from unittest.mock import patch
        arm, fired, reaped = (self.state / name for name in ('arm', 'fired', 'reaped'))
        bootstrap = r'''
import inspect, os, runpy, signal, subprocess, sys
from pathlib import Path
sys.path.insert(0, str(Path(sys.argv[1]).parent))
from binding import Endpoint, RuntimeBinding
poll = subprocess.Popen._internal_poll
lines, start = inspect.getsourcelines(poll)
target = start + next(i for i, line in enumerate(lines) if 'pid, sts = ' in line and 'waitpid(' in line)
arm, fired, reaped = map(Path, sys.argv[-4:-1])
site = getattr(Endpoint, sys.argv[-1]).__code__
child = None
def trace(frame, event, arg):
    global child
    if (event == 'line' and frame.f_code is poll.__code__
            and frame.f_lineno == target and arm.exists() and not fired.exists()):
        caller = frame.f_back
        while caller is not None and (caller.f_code.co_filename != site.co_filename
                                      or caller.f_code.co_name != site.co_name):
            caller = caller.f_back
        if caller is not None:
            child = frame.f_locals['self']
            assert child._waitpid_lock.locked()
            fired.touch()
            os.kill(os.getpid(), signal.SIGUSR1)
            assert signal.SIGUSR1 in signal.sigpending()
            assert child._waitpid_lock.locked()
    if (event == 'return' and frame.f_code.co_name == 'request_kill'
            and frame.f_code.co_filename == RuntimeBinding.request_kill.__code__.co_filename
            and child is not None and not child._waitpid_lock.locked()):
        assert not child._waitpid_lock.locked()
        assert child.returncode == -signal.SIGKILL
        try:
            os.waitpid(child.pid, os.WNOHANG)
        except ChildProcessError:
            reaped.touch()
        else:
            raise AssertionError('endpoint child was not reaped')
    return trace
sys.settrace(trace)
sys.argv = sys.argv[1:-4]
runpy.run_path(sys.argv[0], run_name='__main__')
'''
        popen = subprocess.Popen
        def traced(argv, **kwargs):
            return popen([argv[0], '-c', bootstrap, *argv[1:],
                          str(arm), str(fired), str(reaped), site], **kwargs)
        with patch('test_binding.subprocess.Popen', side_effect=traced):
            self.connect()
        self.control(type='hold', value=True)
        body = self.action()
        self.assertTrue(self.receive('accept')['accepted'])
        arm.touch()
        self.receive('kill')
        health = self.receive('health')
        self.assertEqual((health['state'], health['pending']), ('stopped', 0))
        outcome = self.receive('event')
        self.assertEqual(outcome['kind'], 'action.outcome')
        self.assertEqual(outcome['payload']['id'], body['action']['id'])
        self.assertEqual(outcome['payload']['status'], 'cancelled')
        self.assertTrue(fired.exists(), 'must inject at the real held waitpid lock')
        self.assertTrue(reaped.exists(), 'handler must reap after the poll lock releases')
        self.assertTrue((self.state / 'killed').exists())
        self.assertIsNone(self.proc.poll(), 'runtime connection must remain live')
        self.action()
        self.assertEqual(self.receive('accept')['error']['code'], 'permission_denied')
        with closing(sqlite3.connect(self.state / 'receipts.sqlite')) as db:
            row = db.execute('SELECT outcome FROM actions WHERE id=?', (body['action']['id'],)).fetchone()
            self.assertEqual(decode_profile(row[0]), outcome['payload'])
            self.assertEqual(db.execute("SELECT value FROM meta WHERE key='killed'").fetchone()[0], '1')
        count = len(self.control(type='stats')['applications'])
        time.sleep(.1)
        self.assertEqual(len(self.control(type='stats')['applications']), count)
        self.assertFalse(self.control(type='stats')['connected'])

    def test_signal_inside_locked_endpoint_poll_preserves_kill_custody(self):
        self.locked_poll_signal('_poll')

    def test_signal_inside_locked_endpoint_send_preserves_kill_custody(self):
        self.locked_poll_signal('send')

    def test_poll_child_restores_exact_mask_on_success_and_exception(self):
        from binding import poll_child
        previous = signal.pthread_sigmask(signal.SIG_BLOCK, {signal.SIGUSR2})
        try:
            for already_blocked in (False, True):
                mask = set(previous) | {signal.SIGUSR2}
                if already_blocked:
                    mask.add(signal.SIGUSR1)
                else:
                    mask.discard(signal.SIGUSR1)
                signal.pthread_sigmask(signal.SIG_SETMASK, mask)
                for fail in (False, True):
                    class Probe:
                        def poll(inner):
                            self.assertEqual(signal.pthread_sigmask(signal.SIG_BLOCK, set()),
                                             mask | {signal.SIGUSR1})
                            if fail:
                                raise RuntimeError('poll failure')
                            return 123
                    if fail:
                        with self.assertRaisesRegex(RuntimeError, 'poll failure'):
                            poll_child(Probe())
                    else:
                        self.assertEqual(poll_child(Probe()), 123)
                    self.assertEqual(signal.pthread_sigmask(signal.SIG_BLOCK, set()), mask)
        finally:
            signal.pthread_sigmask(signal.SIG_SETMASK, previous)

    def test_poll_does_not_swallow_current_child_pipe_failure(self):
        self.direct_binding()
        proc = self.binding.endpoint.process
        proc.stdout.close()
        with self.assertRaisesRegex(ValueError, 'closed file'):
            self.binding.poll()
        self.assertIs(self.binding.endpoint.process, proc)
        self.assertFalse(self.binding.kill_requested)

    def test_wrong_pid_receives_no_capabilities(self):
        self.config['runtime_pid'] += 100000
        self.save()
        self.proc = subprocess.Popen([sys.executable, str(HERE / 'binding.py'), '--config', str(self.path),
                                      '--state', str(self.state)], stderr=subprocess.PIPE)
        end = time.monotonic() + 5
        while not (self.state / 'runtime.sock').exists() and time.monotonic() < end:
            time.sleep(.01)
        self.peer = socket.socket(socket.AF_UNIX)
        self.peer.settimeout(3)
        self.peer.connect(str(self.state / 'runtime.sock'))
        self.assertEqual(self.peer.recv(1), b'')
        self.assertNotEqual(self.proc.wait(timeout=3), 0)
        self.assertEqual(self.control(type='stats')['connections'], 0)

    def test_runtime_reset_with_unread_health_stops_cleanly(self):
        self.connect()
        # Unread outbound bytes make AF_UNIX close report ECONNRESET, not EOF.
        time.sleep(1.1)
        self.peer.close(); self.peer = None
        self.assertEqual(self.proc.wait(timeout=5), 0, self.proc.stderr.read().decode())
        end = time.monotonic() + 2
        while self.control(type='stats')['connected']:
            self.assertLess(time.monotonic(), end)
            time.sleep(.01)

    def test_runtime_closed_before_queued_write_disconnects_cleanly(self):
        from runtime_transport import serve_binding
        self.binding = RuntimeBinding(self.path, self.state)
        # Explicitly close the peer to deterministically exercise EPIPE on
        # the initial queued hello, rather than relying on a timing loop.
        local, peer = socket.socketpair()
        peer.close()
        try:
            serve_binding(self.binding, local.fileno())
            self.assertTrue(os.get_blocking(local.fileno()))
            self.assertFalse(self.binding.surface.grants)
            self.assertIsNone(self.binding.endpoint.process)
        finally:
            local.close()

    def test_ledger_restart_preserves_terminal_without_resend(self):
        self.connect()
        body = self.action()
        self.receive('accept')
        outcome = self.receive('event')
        self.peer.close(); self.peer = None
        self.assertEqual(self.proc.wait(timeout=5), 0, self.proc.stderr.read().decode())
        self.proc.stderr.close(); self.proc = None
        self.connect()
        self.send('act', body)
        self.assertTrue(self.receive('accept')['accepted'])
        self.assertEqual(self.receive('event')['payload'], outcome['payload'])
        self.assertEqual(len(self.control(type='stats')['applications']), 1)
        self.assertGreater(self.epoch, body['grant_epoch'])

    def test_lost_ledger_and_rebinding_fail_closed(self):
        self.config['bindings'][0]['body'] = 'h_00000002'
        self.save()
        with self.assertRaisesRegex(RuntimeError, 'binding changed'):
            RuntimeBinding(self.path, self.state)
        (self.state / 'receipts.sqlite').unlink()
        with self.assertRaises(Exception):
            RuntimeBinding(self.path, self.state)

    def test_private_directory_and_uid_required(self):
        self.state.chmod(0o755)
        with self.assertRaises(PermissionError):
            RuntimeBinding(self.path, self.state)
        self.state.chmod(0o700)
        listener_path = self.state / 'auth.sock'
        with UnixListener(listener_path, runtime_uid=os.getuid() + 1) as listener:
            peer = socket.socket(socket.AF_UNIX)
            peer.connect(str(listener_path))
            with self.assertRaises(PermissionError):
                listener.accept()
            self.assertEqual(peer.recv(1), b'')
            peer.close()

    def test_parent_hang_lease_closes_endpoint_without_runtime_ack(self):
        self.connect()
        os.kill(self.proc.pid, signal.SIGSTOP)
        try:
            end = time.monotonic() + 2
            while self.control(type='stats')['connected']:
                self.assertLess(time.monotonic(), end, 'child failed to fence hung supervisor')
                time.sleep(.02)
            self.assertEqual(self.control(type='stats')['applications'], [])
        finally:
            os.kill(self.proc.pid, signal.SIGCONT)

    def test_uncertain_crash_recovers_failed_no_effect_replay(self):
        self.connect()
        self.control(type='hold', value=True)
        body = self.action()
        self.assertTrue(self.receive('accept')['accepted'])
        end = time.monotonic() + 2
        while not self.control(type='stats')['applications']:
            self.assertLess(time.monotonic(), end)
            time.sleep(.01)
        self.proc.kill(); self.proc.wait(timeout=3)
        self.proc.stderr.close(); self.proc = None
        self.peer.close(); self.peer = None
        end = time.monotonic() + 2
        while self.control(type='stats')['connected']:
            self.assertLess(time.monotonic(), end)
            time.sleep(.01)
        # Unclean socket path is never silently unlinked by production code.
        (self.state / 'runtime.sock').unlink()
        self.connect()
        self.send('act', body)
        self.assertTrue(self.receive('accept')['accepted'])
        outcome = self.receive('event')['payload']
        self.assertEqual(outcome['status'], 'failed')
        self.assertEqual(outcome['error']['code'], 'unavailable')
        self.assertEqual(len(self.control(type='stats')['applications']), 1)

    def test_grant_expiry_fences_endpoint_and_new_admission(self):
        # Allow authenticated child imports before expiry; the production 400 ms
        # dispatch watchdog is tested independently, not used as a startup budget.
        self.config['grant_us'] = 2_000_000
        self.save()
        self.connect()
        self.receive('grants')  # higher empty snapshot emitted at lease expiry
        self.action()
        self.assertEqual(self.receive('accept')['error']['code'], 'permission_denied')
        self.assertEqual(self.control(type='stats')['connected'], 0)
        self.assertEqual(self.control(type='stats')['applications'], [])

    def test_kill_marker_survives_restart_and_only_local_reset_clears(self):
        self.binding = RuntimeBinding(self.path, self.state)
        self.binding.request_kill()
        self.binding.close(); self.binding = None
        self.proc = subprocess.Popen([sys.executable, str(HERE / 'binding.py'), '--config', str(self.path),
                                      '--state', str(self.state)], stderr=subprocess.PIPE)
        end = time.monotonic() + 5
        while not (self.state / 'runtime.sock').exists() and time.monotonic() < end:
            time.sleep(.01)
        self.peer = socket.socket(socket.AF_UNIX)
        self.peer.settimeout(3)
        self.peer.connect(str(self.state / 'runtime.sock'))
        self.assertEqual(self.peer.recv(1), b'')
        self.assertEqual(self.proc.wait(timeout=3), 0)
        self.proc.stderr.close(); self.proc = None
        self.peer.close(); self.peer = None
        self.assertTrue((self.state / 'killed').exists())
        self.assertEqual(self.control(type='stats')['connections'], 0)
        subprocess.run([sys.executable, str(HERE / 'binding.py'), '--config', str(self.path),
                        '--state', str(self.state), '--reset'], check=True)
        self.assertFalse((self.state / 'killed').exists())
        self.connect()
        self.action()
        self.assertTrue(self.receive('accept')['accepted'])
        self.assertEqual(self.receive('event')['payload']['status'], 'succeeded')

    def test_duplicate_private_event_owners_refused(self):
        self.config['bindings'][0]['events'] = ['mc.heard']
        self.config['bindings'].append(dict(coglet=OTHER, body='h_00000002', operations=['mc.stop'], events=['mc.heard']))
        self.save()
        with self.assertRaisesRegex(ValueError, 'one enrolled owner'):
            RuntimeBinding(self.path, self.state)

    def test_same_connection_route_aba_cannot_retarget_queued_intent(self):
        self.binding = RuntimeBinding(self.path, self.state)
        surface = self.binding.surface
        hello = decode_profile(surface.open())['body']
        surface.receive(encode_profile(dict(type='hello_reply', body=dict(selection=dict(version='0.1'),
                                                   correlation_id=hello['correlation_id']))))
        self.binding.configure()
        end = time.monotonic() + 3
        while not self.binding.endpoint.routes:
            self.binding.poll()
            self.assertLess(time.monotonic(), end)
            time.sleep(.01)
        old = self.binding.endpoint.routes['h_00000001']
        self.control(type='gone')
        self.control(type='announce')
        while self.binding.endpoint.routes.get('h_00000001', {}).get('routeToken') in (None, old['routeToken']):
            self.binding.poll()
            self.assertLess(time.monotonic(), end)
            time.sleep(.01)
        self.assertEqual(self.binding.endpoint.routes['h_00000001']['generation'], old['generation'])
        # Simulate an intent retaining the pre-ABA parent snapshot. The actual
        # child owns the new route and must refuse before Connector.act sends.
        self.binding.endpoint.routes['h_00000001'] = old
        surface.drain()
        aid = uuid.uuid4().hex
        surface.receive(encode_profile(dict(type='act', body=dict(grant_epoch=surface._get('epoch'),
            action=dict(id=aid, coglet=COGLET, capability='mc.stop', args={},
                        deadline=now() + 5_000_000, correlation_id=aid)))))
        messages = []
        while not any(m['type'] == 'event' and m['body']['kind'] == 'action.outcome' for m in messages):
            self.binding.poll()
            messages.extend(decode_profile(raw) for raw in surface.drain())
            self.assertLess(time.monotonic(), end)
            time.sleep(.01)
        outcome = next(m['body']['payload'] for m in messages if m['type'] == 'event')
        self.assertEqual(outcome['error']['details']['source'], 'local')
        self.assertEqual(outcome['error']['details']['result']['code'], 'stale_binding')
        self.assertEqual(self.control(type='stats')['applications'], [])

    def test_slow_child_start_arms_only_after_ready(self):
        # Module imports may exceed the 400 ms dispatch lease on a busy host.
        # Delay exec deterministically; no endpoint connection may exist meanwhile.
        from unittest.mock import patch
        from binding import Endpoint
        endpoint = Endpoint(self.config, self.state / 'slow-audit.jsonl')
        endpoint.epoch = 1
        endpoint.grant_expiry = now() + 10_000_000
        popen = subprocess.Popen
        def delayed(argv, **kwargs):
            return popen([sys.executable, '-c',
                'import os,sys,time; time.sleep(.7); os.execvp("node", ["node", *sys.argv[1:]])',
                *argv[1:]], **kwargs)
        try:
            with patch('binding.subprocess.Popen', side_effect=delayed):
                endpoint.start()
            start = time.monotonic()
            end = start + 5
            # Let ready queue while the parent is busy. The first lease must
            # leave in the same turn that consumes ready, not a later poll.
            time.sleep(.5)
            self.assertEqual(self.control(type='stats')['connections'], 0)
            self.assertTrue(select.select([endpoint.process.stdout], [], [], 4)[0])
            time.sleep(.5)
            endpoint.poll()
            self.assertGreater(endpoint.last_lease, 0)
            while not endpoint.routes:
                endpoint.poll()
                if time.monotonic() - start < .5:
                    self.assertEqual(self.control(type='stats')['connections'], 0)
                self.assertLess(time.monotonic(), end)
                time.sleep(.01)
            self.assertIsNotNone(endpoint.incarnation)
            self.assertEqual(self.control(type='stats')['connections'], 1)
        finally:
            endpoint.stop()

    def direct_binding(self, *, replace_config=False):
        self.binding = RuntimeBinding(self.path, self.state)
        surface = self.binding.surface
        if replace_config:
            # Supervisor replaces its path after ledger pinning, before child
            # launch. The child must still use the validated original endpoint.
            self.config['servers'][0]['url'] = 'ws://127.0.0.1:1'
            self.save()
        hello = decode_profile(surface.open())['body']
        surface.receive(encode_profile(dict(type='hello_reply', body=dict(selection=dict(version='0.1'),
                                                   correlation_id=hello['correlation_id']))))
        self.binding.configure()
        end = time.monotonic() + 3
        while not self.binding.endpoint.routes:
            self.binding.poll()
            self.assertLess(time.monotonic(), end)
            time.sleep(.01)
        surface.drain()
        return surface

    def test_expired_dispatch_lease_cannot_be_revived_before_watchdog_callback(self):
        from unittest.mock import patch
        preload = self.state / 'delayed-watchdog.mjs'
        preload.write_text('''const interval = globalThis.setInterval;
globalThis.setInterval = (fn, ms, ...args) => interval(fn, ms === 50 ? 5000 : ms, ...args);
''')
        popen = subprocess.Popen
        def child(argv, **kwargs):
            return popen([argv[0], '--import', str(preload), *argv[1:]], **kwargs)
        with patch('binding.subprocess.Popen', side_effect=child):
            surface = self.direct_binding()
        endpoint = self.binding.endpoint
        # Model an overdue watchdog callback, not a relaxed production lease.
        # Queue a genuinely fresh heartbeat and an action after the OLD lease's
        # exclusive boundary while the timer callback has not yet executed.
        time.sleep(.45)
        proc = endpoint.process
        endpoint.send(dict(type='lease', epoch=endpoint.epoch, grant_expiry=endpoint.grant_expiry,
                           until=now() + 400_000))
        aid = uuid.uuid4().hex
        surface.receive(encode_profile(dict(type='act', body=dict(grant_epoch=surface._get('epoch'),
            action=dict(id=aid, coglet=COGLET, capability='mc.stop', args={},
                        deadline=now() + 5_000_000, correlation_id=aid)))))
        time.sleep(.15)
        self.assertEqual(self.control(type='stats')['applications'], [])
        self.assertIsNotNone(proc.poll(), 'expired child must exit, not resume')
        surface.disconnect()  # production serve's mandatory fatal-child cleanup
        row = surface.db.execute('SELECT outcome FROM actions WHERE id=?', (aid,)).fetchone()
        self.assertIsNotNone(row[0])
        self.assertNotEqual(decode_profile(row[0])['status'], 'succeeded')

    def test_child_uses_custody_snapshot_not_replaced_config_path(self):
        surface = self.direct_binding(replace_config=True)
        aid = uuid.uuid4().hex
        surface.receive(encode_profile(dict(type='act', body=dict(grant_epoch=surface._get('epoch'),
            action=dict(id=aid, coglet=COGLET, capability='mc.stop', args={},
                        deadline=now() + 5_000_000, correlation_id=aid)))))
        end = time.monotonic() + 2
        while not surface.db.execute('SELECT outcome FROM actions WHERE id=?', (aid,)).fetchone()[0]:
            self.binding.poll()
            self.assertLess(time.monotonic(), end)
            time.sleep(.01)
        row = surface.db.execute('SELECT outcome FROM actions WHERE id=?', (aid,)).fetchone()
        self.assertEqual(decode_profile(row[0])['status'], 'succeeded')
        self.assertEqual(len(self.control(type='stats')['applications']), 1)

    def test_one_deadline_terminalizes_other_actions_in_shared_stop_domain(self):
        surface = self.direct_binding()
        self.control(type='hold', value=True)
        ids = [uuid.uuid4().hex for _ in range(2)]
        first_deadline = now() + 1_500_000
        for i, aid in enumerate(ids):
            if i:
                # Pacing is live control-thread progress, not a lease-free pause.
                # Sleeping .15s plus SDK admission/SQLite work can consume the
                # child's 400ms lease on CI before the second action is polled.
                paced_until = time.monotonic() + .15
                while time.monotonic() < paced_until:
                    self.binding.poll()
                    time.sleep(.01)
            self.binding.endpoint.heartbeat(force=True)
            surface.receive(encode_profile(dict(type='act', body=dict(grant_epoch=surface._get('epoch'),
                action=dict(id=aid, coglet=COGLET, capability='mc.stop', args={},
                            deadline=first_deadline if i == 0 else now() + 30_000_000,
                            correlation_id=aid)))))
            # Real negotiated admission; no concurrent paced refusal may stand in
            # for two admitted and dispatched actions awaiting endpoint receipts.
            admission = [decode_profile(raw) for raw in surface.drain()]
            accepts = [m['body'] for m in admission if m['type'] == 'accept']
            self.assertEqual(len(accepts), 1)
            self.assertTrue(accepts[0]['accepted'], accepts[0])
            end = time.monotonic() + 1
            while len(self.control(type='stats')['applications']) < i + 1:
                self.binding.poll()
                self.assertLess(time.monotonic(), end)
                time.sleep(.01)
        self.assertEqual(surface.db.execute(
            'SELECT count(*) FROM actions WHERE outcome IS NULL').fetchone()[0], 2)
        self.assertEqual(len(self.binding.endpoint.pending), 2)
        while now() < first_deadline:
            self.binding.poll()
            time.sleep(.01)
        surface.tick()  # first action expires, physically closes the shared child
        self.binding.poll()  # next control turn commits other terminal custody
        rows = {aid: decode_profile(outcome) for aid, outcome in surface.db.execute(
            'SELECT id,outcome FROM actions').fetchall()}
        self.assertEqual(rows[ids[0]]['status'], 'expired')
        self.assertEqual(rows[ids[1]]['status'], 'cancelled')
        self.assertEqual(rows[ids[1]]['error']['code'], 'unavailable')
        self.assertIsNone(self.binding.endpoint.process)
        messages = [decode_profile(raw) for raw in surface.drain()]
        outcomes = {m['body']['payload']['id']: m['body']['payload'] for m in messages
                    if m['type'] == 'event' and m['body']['kind'] == 'action.outcome'}
        self.assertEqual(outcomes, rows)
        self.assertEqual(len(self.control(type='stats')['applications']), 2)

    def expiry_dispatch(self, *, block_audit=False):
        """Exercise real authority while the parent's SDK tick cannot run."""
        from unittest.mock import patch
        self.config['grant_us'] = 2_000_000
        self.save()
        self.binding = RuntimeBinding(self.path, self.state)
        surface = self.binding.surface
        hello = decode_profile(surface.open())['body']
        surface.receive(encode_profile(dict(type='hello_reply', body=dict(selection=dict(version='0.1'),
                                                   correlation_id=hello['correlation_id']))))
        popen = subprocess.Popen
        if block_audit:
            # Delay ONLY the final outbound action audit, not dispatch audit or
            # startup. This blocks the child's event loop/watchdog as well: the
            # post-fsync send fence itself must exclude a late application.
            preload = self.state / 'slow-audit.mjs'
            preload.write_text(r'''import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const original = fs.fsyncSync;
let delayed = false;
fs.fsyncSync = fd => {
  try {
  const rows = fs.readFileSync(process.argv[3], 'utf8').trim().split('\n');
  const last = JSON.parse(rows.at(-1));
  if (!delayed && last.type === 'wire' && last.direction === 'to_adapter'
      && last.message.method === 'mc.stop') {
    delayed = true;
    const expiry = rows.map(JSON.parse).findLast(r => r.type === 'dispatch').command.grant_expiry;
    const clock = () => Number(process.hrtime.bigint() / 1000n);
    const entered = clock();
    fs.writeFileSync(process.argv[3] + '.entered', JSON.stringify({entered, expiry}));
    // Dispatch early; cross the actual exclusive boundary INSIDE wire fsync,
    // rather than racing IPC/SQLite against a 100ms pre-expiry window.
    while (clock() < expiry) {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, (expiry - clock()) / 1000 + 1);
    }
    fs.writeFileSync(process.argv[3] + '.stall', JSON.stringify({entered, released: clock(), expiry}));
  }
  return original(fd);
  } catch (error) { console.error(error); throw error; }
};
syncBuiltinESMExports();
''')
            def child(argv, **kwargs):
                return popen([argv[0], '--import', str(preload), *argv[1:]], **kwargs)
            with patch('binding.subprocess.Popen', side_effect=child):
                self.binding.configure()
        else:
            self.binding.configure()
        expiry = self.binding.endpoint.grant_expiry
        end = time.monotonic() + 4
        while not self.binding.endpoint.routes:
            self.binding.poll()
            self.assertLess(time.monotonic(), end)
            time.sleep(.005)
        self.assertEqual(surface.grants[0]['expires'], expiry)
        # Admit early in both cases. Cross the actual boundary at the selected
        # handoff instead of racing SDK admission against a 100ms window.
        self.binding.poll()
        self.assertLess(now(), expiry)
        surface.drain()
        aid = uuid.uuid4().hex
        original_send = self.binding.endpoint.send
        def delayed_send(message):
            if message['type'] == 'act':
                # Admission has committed. Keep only child watchdog health fresh
                # while withholding this command; do not tick the SDK parent.
                while now() < expiry - 100_000:
                    self.binding.endpoint.poll()
                    time.sleep(.005)
                time.sleep(max(0, (expiry - now()) / 1_000_000) + .05)
                self.assertGreaterEqual(now(), expiry)
            original_send(message)
        envelope = encode_profile(dict(type='act', body=dict(grant_epoch=surface._get('epoch'),
            action=dict(id=aid, coglet=COGLET, capability='mc.stop', args={},
                        deadline=now() + 5_000_000, correlation_id=aid))))
        if block_audit:
            surface.receive(envelope)
            # Maintain the ordinary lease until the child actually enters the
            # injected fsync. Route discovery alone is not dispatch custody.
            entered = self.state / 'endpoint-audit.jsonl.entered'
            while not entered.exists():
                self.assertLess(now(), expiry, 'child never entered wire fsync before expiry')
                self.binding.poll()
                time.sleep(.005)
        else:
            with patch.object(self.binding.endpoint, 'send', side_effect=delayed_send):
                surface.receive(envelope)
        # Do NOT tick/poll the parent until the stale child command has had time
        # to execute. A parent-only fix would leave one fixture application.
        time.sleep(max(0, (expiry - now()) / 1_000_000) + .3)
        self.assertEqual(self.control(type='stats')['applications'], [])
        # Observe child EOF before serve's normal tick, preserving the empty
        # grant snapshot and terminal outcome instead of aborting delivery.
        self.binding.poll()
        surface.tick()
        messages = [decode_profile(raw) for raw in surface.drain()]
        self.assertTrue(next(m['body']['accepted'] for m in messages if m['type'] == 'accept'))
        row = surface.db.execute('SELECT outcome FROM actions WHERE id=?', (aid,)).fetchone()
        self.assertIsNotNone(row[0], 'admitted action must gain terminal custody')
        self.assertNotEqual(decode_profile(row[0])['status'], 'succeeded')
        self.assertTrue(any(m['type'] == 'grants' and m['body']['entries'] == [] for m in messages))
        self.assertTrue(any(m['type'] == 'event' and m['body']['kind'] == 'action.outcome'
                            and m['body']['payload'] == decode_profile(row[0]) for m in messages))
        if block_audit:
            stall = json.loads((self.state / 'endpoint-audit.jsonl.stall').read_text())
            self.assertEqual(stall['expiry'], expiry)
            self.assertLess(stall['entered'], expiry, 'wire fsync must start before grant expiry')
            self.assertGreaterEqual(stall['released'], expiry, 'wire fsync must cross grant expiry')
            audit = [json.loads(line) for line in (self.state / 'endpoint-audit.jsonl').read_text().splitlines()]
            self.assertTrue(any(r['type'] == 'wire' and r['direction'] == 'to_adapter'
                                and r['message'].get('method') == 'mc.stop' for r in audit))

    def test_grant_expiry_during_parent_stall_prevents_child_dispatch(self):
        self.expiry_dispatch()

    def test_grant_expiry_during_child_wire_fsync_prevents_send(self):
        self.expiry_dispatch(block_audit=True)

    def test_local_kill_fences_queued_private_frame_before_runtime_write(self):
        from runtime_transport import write_runtime
        from coglet_surface.transport import Output
        self.binding = RuntimeBinding(self.path, self.state)
        pending = Output()
        pending.append(encode_profile(dict(type='event', body=dict(source=SURFACE,
            kind='mc.heard', seq=1, logical_time=now(), payload=dict(text='private'),
            correlation_id='private1'))), self.binding.surface.revocation)
        writer, reader = socket.socketpair()
        try:
            writer.setblocking(False)
            reader.setblocking(False)
            # The ordinary transport already sampled killed=False and selected
            # this queued frame as writable before the off-switch was applied.
            killed_snapshot = False
            self.binding.request_kill()
            self.assertEqual(write_runtime(self.binding, pending, writer.fileno(), killed_snapshot), 0)
            with self.assertRaises(BlockingIOError):
                reader.recv(65536)
            self.assertEqual(pending.offset, 0)
        finally:
            writer.close()
            reader.close()

    def test_private_output_cannot_cross_grant_expiry_after_queue_check(self):
        from runtime_transport import write_runtime
        from coglet_surface.transport import Output
        clock = [now()]
        self.binding = RuntimeBinding(self.path, self.state, clock=lambda: clock[0])
        surface = self.binding.surface
        hello = decode_profile(surface.open())['body']
        surface.receive(encode_profile(dict(type='hello_reply', body=dict(selection=dict(version='0.1'),
                                                   correlation_id=hello['correlation_id']))))
        expiry = clock[0] + 1_000_000
        surface.grant([dict(coglet=COGLET, operations=['body.appeared'], resources=[], expires=expiry)])
        pending = Output()
        pending.append(encode_profile(dict(type='event', body=dict(source=SURFACE,
            kind='body.appeared', seq=1, logical_time=clock[0], payload=dict(private=True),
            correlation_id='private1'))), surface.revocation)
        pending.revoke(surface.revocation)  # pre-select authority check succeeded
        clock[0] = expiry  # socket becomes writable at the exclusive boundary
        writer, reader = socket.socketpair()
        try:
            writer.setblocking(False)
            reader.setblocking(False)
            self.assertEqual(write_runtime(self.binding, pending, writer.fileno(), False), 0)
            with self.assertRaises(BlockingIOError):
                reader.recv(65536)
            surface.tick()
            pending.revoke(surface.revocation)
            self.assertFalse(pending)
        finally:
            writer.close()
            reader.close()

    def test_pinned_sdk_is_exact(self):
        self.assertEqual(verify_pin()['revision'], 'f185517c067632d71f07ec4ba89c442722587500')


if __name__ == '__main__':
    unittest.main()
