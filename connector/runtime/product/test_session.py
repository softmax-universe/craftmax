"""Product SDK authority fences and real authenticated socket integration."""
import asyncio
import io
import json
import struct
from unittest.mock import AsyncMock, patch
import os
import signal
import subprocess
import sys
import time
import unittest
import uuid

from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(1, str(Path(__file__).resolve().parents[1]))
from session import Session, action_reply, request_snapshot, wire
import test_binding as fixture

C, S = fixture.COGLET, fixture.SURFACE


def request(epoch=1, **changes):
    action = dict(id=uuid.uuid4().hex, coglet=C, capability='mc.stop', args={},
                  deadline=fixture.now() + 5_000_000, correlation_id=uuid.uuid4().hex)
    action.update(changes)
    return dict(id='backend-request', wire=dict(grant_epoch=epoch, action=action))


def outcome(req, status='succeeded'):
    a = req['wire']['action']
    p = dict(id=a['id'], correlation_id=a['correlation_id'], status=status)
    if status == 'succeeded':
        p['result'] = dict(source='adapter', result=dict(status='done'))
    else:
        p['error'] = dict(code='unavailable', message='not confirmed', retryable=False)
    return dict(type='event', body=dict(source=S, kind='action.outcome', seq=1,
                logical_time=fixture.now(), correlation_id=a['correlation_id'], payload=p))


class RecordingWriter(asyncio.StreamWriter):
    """Test transport: readiness never receives the private message."""
    def __init__(self, messages=None, gate=None, entered=None):
        self.messages = messages if messages is not None else []
        self.gate, self.entered = gate, entered
        self.closed = False

    async def drain(self):
        if self.entered:
            self.entered.set()
        if self.gate:
            await self.gate.wait()
        if self.closed:
            raise ConnectionError('backend disconnected')

    def write(self, data):
        self.messages.append(json.loads(bytes(data)))

    def is_closing(self):
        return self.closed

    def close(self):
        self.closed = True

    async def wait_closed(self):
        pass

    def __del__(self, _warnings=None):
        pass


class ProtocolTests(unittest.TestCase):
    def test_constructor_and_real_socket_start_without_legacy_imports(self):
        # A fresh interpreter must bootstrap vendor/ itself, with historical
        # modules forbidden even as transitive imports. The selected test dials
        # a real authenticated SDK socket and completes negotiation.
        code = '''
import importlib.abc, sys, unittest
class NoLegacy(importlib.abc.MetaPathFinder):
    def find_spec(self, fullname, path=None, target=None):
        if fullname in {'aide_session', 'aide_shim'}:
            raise AssertionError('legacy module imported: ' + fullname)
sys.meta_path.insert(0, NoLegacy())
import supervisor
from test_session import SessionTests
# Route readiness must not require a private body.appeared subscription.
class RouteOnlySessionTests(SessionTests):
    startup_events = ('mc.state',)
    async def asyncSetUp(self):
        await super().asyncSetUp()
        self.assertFalse(any(e['type'] == 'event' for e in self.events))
suite = unittest.TestSuite([RouteOnlySessionTests('test_backend_close_revokes_endpoint_session')])
result = unittest.TextTestRunner().run(suite)
assert not {'aide_session', 'aide_shim'} & sys.modules.keys()
sys.exit(not result.wasSuccessful())
'''
        result = subprocess.run([sys.executable, '-c', code],
            cwd=Path(__file__).resolve().parent, capture_output=True, text=True, timeout=20)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_startup_failure_diagnostics_do_not_block_on_live_stderr(self):
        original = Session.start

        async def stopped_before_route(session, path):
            await original(session, path)
            session.stop('injected pre-route failure')

        stream = io.StringIO()
        suite = unittest.TestSuite([SessionTests('test_backend_close_revokes_endpoint_session')])
        with patch.object(Session, 'start', stopped_before_route):
            result = unittest.TextTestRunner(stream=stream).run(suite)
        self.assertEqual(len(result.failures), 1, stream.getvalue())
        self.assertEqual(result.errors, [], stream.getvalue())
        self.assertIn('surface stopped before fixture route readiness; events=', stream.getvalue())
        self.assertIn('tasks=', stream.getvalue())
        self.assertIn('runtime=', stream.getvalue())

    def test_closed_request_shape_and_safe_integer_profile(self):
        import copy
        mutations = [lambda r: r.update(extra=True), lambda r: r.update(id=1),
            lambda r: r.update(id=''), lambda r: r.pop('wire'),
            lambda r: r['wire'].pop('grant_epoch'),
            lambda r: r['wire'].update(extra=True),
            lambda r: r['wire']['action'].update(coglet='bad'),
            lambda r: r['wire']['action'].update(id='not-repaired'),
            lambda r: r['wire']['action'].update(deadline=True),
            lambda r: r['wire']['action']['args'].update(value=1.5),
            lambda r: r['wire']['action']['args'].update(value=[{'n': 2**53}])]
        for mutate in mutations:
            req = copy.deepcopy(request())
            mutate(req)
            with self.subTest(request=req), self.assertRaises(ValueError):
                request_snapshot(req)
        legacy = dict(jsonrpc='2.0', id='old', method='surface.act',
                      params=dict(scope={}, data=request()['wire']))
        with self.assertRaises(ValueError):
            request_snapshot(legacy)

    def test_profile_and_snapshot_are_lossless(self):
        req = request()
        req['wire']['action']['args']['n'] = [-(2**53 - 1), 2**53 - 1]
        detached = request_snapshot(req)
        self.assertEqual(detached, req)
        detached['wire']['action']['args'].clear()
        self.assertTrue(req['wire']['action']['args'])
        event = outcome(req)
        event['body']['payload']['result']['n'] = 2**53
        with self.assertRaises(ValueError):
            wire(event)

    def test_only_correlated_terminal_outcome_or_refusal_is_a_reply(self):
        import copy
        req = request()
        a = req['wire']['action']
        accept = dict(type='accept', body=dict(id=a['id'], accepted=True,
                      correlation_id=a['correlation_id']))
        self.assertIsNone(action_reply(req, accept))
        accept['body'].update(accepted=False,
            error=dict(code='unavailable', message='refused', retryable=False))
        reply = action_reply(req, accept)
        self.assertEqual(set(reply), {'id', 'error'})
        self.assertEqual(reply['id'], req['id'])
        event = outcome(req)
        self.assertEqual(action_reply(req, event),
                         {'id': req['id'], 'result': event['body']['payload']})
        for field in ('id', 'correlation_id'):
            changed = copy.deepcopy(event)
            changed['body']['payload'][field] = uuid.uuid4().hex
            with self.assertRaises(ValueError):
                action_reply(req, changed)
        event['body']['correlation_id'] = uuid.uuid4().hex
        with self.assertRaises(ValueError):
            action_reply(req, event)


class AuthorityRaceTests(unittest.IsolatedAsyncioTestCase):
    def session(self, output):
        session = Session(C, S, writer=output, peer_uid=os.getuid(), peer_pid=os.getpid())
        self.addAsyncCleanup(session.close)
        return session

    async def test_stale_epoch_and_expired_deadline_never_write(self):
        session = self.session(RecordingWriter())
        session.writer = RecordingWriter()
        session.stopped, session.epoch = False, 1
        session.expires = session.clock() + 5_000_000
        with self.assertRaises(PermissionError):
            await session.act(request(2))
        with self.assertRaises(ValueError):
            await session.act(request(deadline=session.clock()))
        self.assertEqual(session.writer.messages, [])

    async def test_real_socket_peer_uid_and_pid_checked_before_hello(self):
        import tempfile
        for uid, pid in ((os.getuid() + 1, os.getpid()), (os.getuid(), os.getpid() + 1)):
            observed = asyncio.get_running_loop().create_future()
            async def peer(reader, writer):
                observed.set_result(await reader.read())
                writer.close()
                await writer.wait_closed()
            with tempfile.TemporaryDirectory(dir=os.environ.get('TMPDIR')) as root:
                path = str(Path(root) / 'peer.sock')
                server = await asyncio.start_unix_server(peer, path)
                try:
                    session = Session(C, S, writer=RecordingWriter(), peer_uid=uid, peer_pid=pid)
                    with self.assertRaisesRegex(PermissionError, 'peer not enrolled'):
                        await session.start(path)
                    self.assertEqual(await asyncio.wait_for(observed, 1), b'')
                    self.assertTrue(session.revoked)
                    with self.assertRaises(RuntimeError):
                        await session.start(path)
                finally:
                    server.close()
                    await server.wait_closed()

    async def test_only_event_control_messages_reach_backend(self):
        output = RecordingWriter()
        session = self.session(output)
        session.stopped = False
        session.expires = session.clock() + 5_000_000
        session.events.put_nowait(dict(type='hello_reply', body=dict(
            selection=dict(version='0.1'), correlation_id=uuid.uuid4().hex)))
        with self.assertRaisesRegex(ValueError, 'not a surface event/control'):
            await session.deliver()
        self.assertTrue(session.stopped)
        self.assertEqual(output.messages, [])

    async def test_jsonl_write_checks_authority_after_drain(self):
        entered, gate = asyncio.Event(), asyncio.Event()
        output = RecordingWriter(gate=gate, entered=entered)
        session = self.session(output)
        session.stopped, session.epoch = False, 1
        session.expires = session.clock() + 5_000_000
        writing = asyncio.create_task(session.write_backend({'id': 'reply', 'result': {}}))
        await entered.wait()
        session.stop('operator kill')
        gate.set()
        with self.assertRaises(PermissionError):
            await writing
        self.assertEqual(output.messages, [])

    async def test_foreign_or_reordered_event_revokes_session(self):
        from coglet_surface.codec import encode_profile
        from coglet_surface.transport import frame
        for foreign in (False, True):
            session = self.session(RecordingWriter())
            session.reader = asyncio.StreamReader()
            session.stopped = False
            session.expires = session.clock() + 5_000_000
            session.sequence = 1
            event = outcome(request())
            event['body']['kind'] = 'private.observation'
            if foreign:
                event['body'].update(source='surface:' + 'b' * 64, seq=2)
            session.reader.feed_data(frame(encode_profile(event)))
            with self.assertRaisesRegex(ValueError, 'foreign/reordered event'):
                await session.receive()
            self.assertTrue(session.revoked)

    async def test_close_cancels_inflight_dial_and_denies_second_start(self):
        import tempfile
        from pathlib import Path
        session = self.session(RecordingWriter())
        entered, release = asyncio.Event(), asyncio.Event()
        observed = []
        async def peer(reader, writer):
            observed.append(await reader.read())
            writer.close()
            await writer.wait_closed()
        with tempfile.TemporaryDirectory() as root:
            path = str(Path(root) / 'peer.sock')
            server = await asyncio.start_unix_server(peer, path)
            original = asyncio.open_unix_connection
            async def delayed(*args, **kwargs):
                reader, writer = await original(*args, **kwargs)
                entered.set()
                try:
                    await release.wait()
                    return reader, writer
                except BaseException:
                    writer.close()
                    await writer.wait_closed()
                    raise
            try:
                with patch('session.asyncio.open_unix_connection', delayed):
                    startup = asyncio.create_task(session.start(path))
                    await entered.wait()
                    with self.assertRaises(RuntimeError):
                        await session.start(path)
                    await session.close()
                    release.set()
                    with self.assertRaises(asyncio.CancelledError):
                        await startup
                    await asyncio.sleep(.01)
                    self.assertEqual(observed, [b''])
                    with self.assertRaises(RuntimeError):
                        await session.start(path)
            finally:
                server.close()
                await server.wait_closed()

    async def test_queued_unsent_action_cannot_accept_receipts(self):
        from coglet_surface.codec import encode_profile
        from coglet_surface.transport import frame
        session = self.session(RecordingWriter())
        writes = []
        surface = RecordingWriter()
        surface.write = writes.append
        session.writer = surface
        session.reader = asyncio.StreamReader()
        session.stopped, session.epoch = False, 1
        session.expires = session.clock() + 5_000_000
        req = request(1)
        action = req['wire']['action']
        await session.send_lock.acquire()
        task = asyncio.create_task(session.act(req))
        try:
            await asyncio.sleep(0)
            self.assertIn(action['id'], session.pending)
            accept = dict(type='accept', body=dict(id=action['id'], accepted=True,
                          correlation_id=action['correlation_id']))
            session.reader.feed_data(frame(encode_profile(accept)) + frame(encode_profile(outcome(req))))
            with self.assertRaisesRegex(ValueError, 'receipt before action write'):
                await session.receive()
        finally:
            session.send_lock.release()
        with self.assertRaises((PermissionError, ConnectionError)):
            await task
        self.assertEqual(writes, [])
        self.assertTrue(session.stopped)

    async def test_outcome_before_admission_is_never_released(self):
        from coglet_surface.codec import encode_profile
        from coglet_surface.transport import frame
        session = self.session(RecordingWriter())
        session.stopped, session.epoch = False, 1
        session.expires = session.clock() + 5_000_000
        session.reader = asyncio.StreamReader()
        req = request(1)
        aid = req['wire']['action']['id']
        future = asyncio.get_running_loop().create_future()
        session.pending[aid] = (req, future)
        session.sent.add(aid)
        session.reader.feed_data(frame(encode_profile(outcome(req))))
        with self.assertRaisesRegex(ValueError, 'outcome before positive admission'):
            await session.receive()
        with self.assertRaises(ConnectionError):
            await future
        self.assertTrue(session.stopped)

    async def test_duplicate_positive_admission_fails_closed(self):
        from coglet_surface.codec import encode_profile
        from coglet_surface.transport import frame
        session = self.session(RecordingWriter())
        session.stopped, session.epoch = False, 1
        session.expires = session.clock() + 5_000_000
        session.reader = asyncio.StreamReader()
        req = request(1)
        action = req['wire']['action']
        future = asyncio.get_running_loop().create_future()
        session.pending[action['id']] = (req, future)
        session.sent.add(action['id'])
        accept = dict(type='accept', body=dict(id=action['id'], accepted=True,
                      correlation_id=action['correlation_id']))
        session.reader.feed_data(frame(encode_profile(accept)) * 2)
        with self.assertRaisesRegex(ValueError, 'repeated admission'):
            await session.receive()
        with self.assertRaises(ConnectionError):
            await future
        self.assertTrue(session.stopped)

    async def test_escaped_jsonl_is_bounded_before_write(self):
        output = RecordingWriter()
        session = self.session(output)
        session.stopped, session.epoch = False, 1
        session.expires = session.clock() + 5_000_000
        event = dict(type='event', body=dict(source=S, kind='private.observation', seq=1,
                     logical_time=session.clock(), payload=dict(text='é' * 200_000),
                     correlation_id=uuid.uuid4().hex))
        message = event
        with self.assertRaisesRegex(ValueError, 'JSONL frame limit'):
            await session.write_backend(message)
        self.assertEqual(output.messages, [])

    async def test_action_encoding_cannot_cross_deadline(self):
        from session import encode_profile
        session = self.session(RecordingWriter())
        surface = RecordingWriter()
        writes = []
        surface.write = writes.append
        session.writer, session.stopped, session.epoch = surface, False, 1
        session.expires = session.clock() + 5_000_000
        req = request(1)
        deadline = req['wire']['action']['deadline']
        def encode(value):
            payload = encode_profile(value)
            session.clock = lambda: deadline
            return payload
        errors = []
        loop = asyncio.get_running_loop()
        prior = loop.get_exception_handler()
        loop.set_exception_handler(lambda loop, context: errors.append(context))
        try:
            with patch('session.encode_profile', encode):
                with self.assertRaises(PermissionError):
                    await session.act(req)
            import gc
            gc.collect()
            await asyncio.sleep(0)
            self.assertEqual(errors, [])
            self.assertEqual(writes, [])
        finally:
            loop.set_exception_handler(prior)

    async def test_ready_before_overdue_timer_cannot_write_private_data(self):
        entered, ready = asyncio.Event(), asyncio.Event()
        output = RecordingWriter(gate=ready, entered=entered)
        session = self.session(output)
        session.stopped = False
        session.expires = session.clock() + 150_000
        control = dict(type='event', body=dict(source=S, kind='private.observation', seq=1,
                       logical_time=session.clock(), payload=dict(text='private-do-not-send'),
                       correlation_id=uuid.uuid4().hex))
        session.events.put_nowait(control)
        session.delivery = asyncio.create_task(session.deliver())
        session.tasks.append(session.delivery)
        await entered.wait()
        timer_fired = []
        def expire():
            timer_fired.append(True)
            session.stop('expired')
        session.expiry_timer = asyncio.get_running_loop().call_later(
            (session.expires - session.clock()) / 1_000_000, expire)
        # Queue drain's continuation FIRST, then stall this loop past expiry.
        # asyncio runs that ready task before moving the overdue timer to ready.
        ready.set()
        time.sleep(max(0, (session.expires - session.clock()) / 1_000_000) + .02)
        await asyncio.sleep(0)
        self.assertEqual(output.messages, [])
        self.assertFalse(timer_fired, 'must exercise ready-before-timer ordering')

    async def test_delayed_hello_does_not_extend_expired_grant(self):
        output = RecordingWriter()
        session = self.session(output)
        surface = RecordingWriter()
        # Model a hello stamped one second before its local receipt. Both
        # authenticated Linux processes share the exact same monotonic clock.
        class Peer:
            def getsockopt(self, *args):
                return struct.pack('3i', os.getpid(), os.getuid(), os.getgid())
        surface.get_extra_info = lambda name, default=None: Peer()
        surface.write = lambda data: None
        session.read = AsyncMock(side_effect=[
            dict(type='hello', body=dict(surface=S, clock=1_000_000,
                 offer=dict(versions=['0.1']), correlation_id=uuid.uuid4().hex)),
            dict(type='capabilities', body={}),
            dict(type='grants', body=dict(epoch=1, entries=[dict(coglet=C, expires=1_500_000)]))])
        with patch('session.asyncio.open_unix_connection', AsyncMock(return_value=(None, surface))), \
                patch('session.time.monotonic_ns', return_value=2_000_000_000):
            with self.assertRaisesRegex(PermissionError, 'expired grant'):
                await session.start('authenticated-test-peer')
        self.assertEqual(output.messages, [])

    async def reply_during_drain(self, revoke):
        entered, ready = asyncio.Event(), asyncio.Event()
        session = self.session(RecordingWriter())
        surface = RecordingWriter(gate=ready, entered=entered)
        surface.write = lambda data: None
        surface.close = lambda: None
        session.writer = surface
        session.stopped, session.epoch = False, 1
        session.expires = session.clock() + 5_000_000
        req = request(1)
        task = asyncio.create_task(session.act(req))
        await entered.wait()
        retained, future = session.pending[req['wire']['action']['id']]
        future.set_result(action_reply(retained, outcome(req)))
        if revoke == 'stop':
            session.stop('grant revoked')
        elif revoke == 'epoch':
            session.epoch += 1
        elif revoke == 'grant deadline':
            session.expires = session.clock()
        else:
            # Cross the original action deadline without letting timeout timers run.
            session.clock = lambda: req['wire']['action']['deadline']
        ready.set()
        with self.assertRaises((PermissionError, TimeoutError)):
            await task

    async def test_resolved_reply_not_released_after_stop_during_drain(self):
        await self.reply_during_drain('stop')

    async def test_resolved_reply_not_released_after_epoch_change_during_drain(self):
        await self.reply_during_drain('epoch')

    async def test_resolved_reply_not_released_after_grant_expiry_during_drain(self):
        await self.reply_during_drain('grant deadline')

    async def test_resolved_reply_not_released_after_action_expiry_during_drain(self):
        await self.reply_during_drain('action deadline')


class RevocationQueueTests(unittest.IsolatedAsyncioTestCase):
    async def exercise(self, reason):
        from coglet_surface.codec import encode_profile
        from coglet_surface.transport import frame
        entered, gate = asyncio.Event(), asyncio.Event()
        sent = []
        output = RecordingWriter(sent, gate, entered)
        session = Session(C, S, writer=output, peer_uid=os.getuid(), peer_pid=os.getpid())
        self.addAsyncCleanup(session.close)
        session.reader = asyncio.StreamReader()
        session.stopped = False
        session.expires = session.clock() + 5_000_000
        cid = uuid.uuid4().hex
        health = dict(type='health', body=dict(state='ready', clock=session.clock(), pending=0, correlation_id=cid))
        session.events.put_nowait(health)
        session.delivery = asyncio.create_task(session.deliver())
        session.tasks.append(session.delivery)
        await entered.wait()
        private = dict(type='event', body=dict(source=S, kind='private.observation', seq=1,
                       logical_time=session.clock(), payload=dict(text='private-do-not-send'), correlation_id=cid))
        if reason == 'kill':
            control = dict(type='kill', body=dict(reason='operator', correlation_id=cid))
        else:
            control = dict(type='grants', body=dict(epoch=2, entries=[], correlation_id=cid))
        session.reader.feed_data(frame(encode_profile(private)))
        if reason == 'expiry':
            # Queue private data behind the blocked callback, then expire the
            # real heartbeat loop before that callback is released.
            receiver = asyncio.create_task(session.receive())
            session.tasks.append(receiver)
            await asyncio.sleep(.01)
            session.expires = session.clock()
            heartbeat = asyncio.create_task(session.heartbeat())
            session.tasks.append(heartbeat)
            await heartbeat
        else:
            session.reader.feed_data(frame(encode_profile(control)))
            await session.receive()
        self.assertTrue(session.stopped)
        gate.set()
        await asyncio.sleep(.02)
        self.assertFalse(any(m['type'] == 'event' for m in sent), sent)
        if reason != 'expiry':
            self.assertEqual(sent, [control])

    async def test_queued_private_event_revoked_on_kill(self):
        await self.exercise('kill')

    async def test_queued_private_event_revoked_on_grant_replacement(self):
        await self.exercise('grants')

    async def test_queued_private_event_revoked_on_grant_expiry(self):
        await self.exercise('expiry')


class ExclusiveExpiryTests(unittest.IsolatedAsyncioTestCase):
    async def test_blocked_private_writer_cannot_cross_expiry_with_peer_stopped(self):
        h = fixture.RuntimeTests()
        h.setUp()
        self.addCleanup(h.tearDown)
        h.config['grant_us'] = 2_150_000
        h.save()
        h.proc = subprocess.Popen([sys.executable, str(fixture.HERE / 'binding.py'),
                     '--config', str(h.path), '--state', str(h.state)], stderr=subprocess.PIPE)
        self.addCleanup(lambda: os.kill(h.proc.pid, signal.SIGCONT) if h.proc.poll() is None else None)
        entered, release = asyncio.Event(), asyncio.Event()
        writes = []
        output = RecordingWriter(writes, release, entered)
        session = Session(C, S, writer=output,
                          peer_uid=os.getuid(), peer_pid=h.proc.pid)
        self.addAsyncCleanup(session.close)
        end = time.monotonic() + 5
        while not (h.state / 'runtime.sock').exists():
            self.assertLess(time.monotonic(), end)
            await asyncio.sleep(.01)
        await session.start(str(h.state / 'runtime.sock'))
        await asyncio.wait_for(entered.wait(), 2)
        os.kill(h.proc.pid, signal.SIGSTOP)
        # Peer cannot notify us; release between expiry and the next 0.5s
        # heartbeat. The exclusive timer must already have cancelled delivery.
        await asyncio.sleep(max(0, (session.expires - session.clock()) / 1_000_000) + .05)
        release.set()
        await asyncio.sleep(.02)
        self.assertEqual(writes, [])
        self.assertTrue(session.stopped)
        with self.assertRaises(PermissionError):
            await session.act(request(session.epoch))


class SessionTests(unittest.IsolatedAsyncioTestCase):
    startup_events = ('body.appeared', 'mc.state')

    async def asyncSetUp(self):
        self.h = fixture.RuntimeTests()
        self.h.setUp(events=self.startup_events)
        self.addCleanup(self.h.tearDown)
        self.h.proc = subprocess.Popen([sys.executable, str(fixture.HERE / 'binding.py'),
                         '--config', str(self.h.path), '--state', str(self.h.state)], stderr=subprocess.PIPE)
        self.events = []
        self.gate = asyncio.Event()
        self.gate.set()
        output = RecordingWriter(self.events, self.gate)
        self.session = Session(C, S, writer=output,
                               peer_uid=os.getuid(), peer_pid=self.h.proc.pid)
        self.addAsyncCleanup(self.session.close)
        end = time.monotonic() + 5
        while not (self.h.state / 'runtime.sock').exists():
            self.assertLess(time.monotonic(), end)
            self.assertIsNone(self.h.proc.poll())
            await asyncio.sleep(.01)
        await self.session.start(str(self.h.state / 'runtime.sock'))
        # Probe the actual binding's prepare path, not private event delivery:
        # it checks the authenticated route/capability BEFORE validating args.
        # A deliberate invalid argument proves route readiness without admitting
        # an action or producing an endpoint effect. Startup stays outside the
        # kill/deadline windows exercised below; all authority clocks stay real.
        end = time.monotonic() + 10
        assert self.session.epoch is not None
        while True:
            self.assertLess(time.monotonic(), end, 'fixture route startup timeout')
            if self.session.stopped:
                # Fail closed as before, but retain the child/task cause instead
                # of hiding CI-only startup failures behind a boolean assertion.
                errors = [repr(task.exception()) for task in self.session.tasks
                          if task.done() and not task.cancelled() and task.exception()]
                os.set_blocking(self.h.proc.stderr.fileno(), False)
                try:
                    diagnostic = os.read(self.h.proc.stderr.fileno(), 16_384).decode(errors='replace')
                except BlockingIOError:
                    diagnostic = '<runtime stderr not yet available>'
                self.fail(f'surface stopped before fixture route readiness; '
                          f'events={self.events!r}; tasks={errors!r}; runtime={diagnostic}')
            reply = await self.session.act(request(self.session.epoch, args={'fixture_probe': True}))
            code = reply['error']['data']['code']
            if code == 'invalid_argument':
                break
            self.assertEqual(code, 'unavailable', reply)
            await asyncio.sleep(.01)
        self.assertEqual(self.h.control(type='stats')['applications'], [])

    async def act(self, req=None):
        return await self.session.act(req or request(self.session.epoch))

    async def test_real_action_and_exact_retry(self):
        req = request(self.session.epoch)
        first = await self.act(req)
        self.assertEqual(first['result']['status'], 'succeeded')
        self.assertEqual(await self.act(req), first)
        self.assertEqual(len(self.h.control(type='stats')['applications']), 1)

    async def test_blocked_backend_writer_does_not_delay_kill_fence(self):
        self.gate.clear()
        self.h.control(type='hold', value=True)
        pending = asyncio.create_task(self.act())
        end = time.monotonic() + 2
        while not self.h.control(type='stats')['applications']:
            self.assertLess(time.monotonic(), end)
            await asyncio.sleep(.01)
        os.kill(self.h.proc.pid, signal.SIGUSR1)
        with self.assertRaises(ConnectionError):
            await asyncio.wait_for(pending, 1)
        self.assertTrue(self.session.stopped)
        with self.assertRaises(PermissionError):
            await self.act()
        count = len(self.h.control(type='stats')['applications'])
        await asyncio.sleep(.1)
        self.assertEqual(len(self.h.control(type='stats')['applications']), count)
        self.gate.set()

    async def test_request_snapshot_survives_caller_mutation(self):
        self.h.control(type='hold', value=True)
        req = request(self.session.epoch)
        task = asyncio.create_task(self.act(req))
        end = time.monotonic() + 2
        while not self.h.control(type='stats')['applications']:
            self.assertLess(time.monotonic(), end)
            await asyncio.sleep(.01)
        req['id'] = 'mutated'
        req['wire']['action']['correlation_id'] = '0' * 32
        self.h.control(type='release')
        result = await task
        self.assertEqual(result['id'], 'backend-request')
        self.assertEqual(result['result']['status'], 'succeeded')

    async def test_backend_delivery_failure_stops_endpoint(self):
        self.session.backend_writer.close()
        # Next genuine surface health traverses the event delivery callback.
        end = time.monotonic() + 2
        while not self.session.stopped:
            self.assertLess(time.monotonic(), end)
            await asyncio.sleep(.01)
        with self.assertRaises(PermissionError):
            await self.act()
        self.assertEqual(self.h.control(type='stats')['applications'], [])

    async def test_pending_deadline_stops_session_without_replay(self):
        self.h.control(type='hold', value=True)
        # Model a silent peer after real authenticated startup. The endpoint's
        # whole-second deadline can otherwise return a valid timeout outcome
        # before our absolute deadline, racing the local-expiry assertion.
        # Keep the real socket writer/heartbeat and verify actual dispatch below;
        # only receipt consumption is stalled, not the authority clock or fence.
        receiver = self.session.tasks[0]
        receiver.cancel()
        await asyncio.gather(receiver, return_exceptions=True)
        req = request(self.session.epoch, deadline=self.session.clock() + 1_200_000)
        with self.assertRaises((TimeoutError, ConnectionError)):
            await self.act(req)
        self.assertTrue(self.session.stopped)
        self.assertEqual(len(self.h.control(type='stats')['applications']), 1)
        with self.assertRaises(PermissionError):
            await self.act()

    async def test_foreign_coglet_denied_before_wire(self):
        with self.assertRaises(PermissionError):
            await self.session.act(request(self.session.epoch, coglet=fixture.OTHER))
        self.assertEqual(self.h.control(type='stats')['applications'], [])

    async def test_backend_close_revokes_endpoint_session(self):
        await self.session.close()
        with self.assertRaises(PermissionError):
            await self.act()
        self.assertEqual(self.h.control(type='stats')['applications'], [])
