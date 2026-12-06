"""Live async shim host against the production binding and real socket fixture."""
import asyncio
import json
import inspect
import struct
from unittest.mock import AsyncMock, patch
import os
import signal
import subprocess
import sys
import time
import unittest
import uuid

import test_binding as fixture
from test_aide_shim import request, C, S, SCOPE
from aide_shim import Binding
from aide_session import Session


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
            raise ConnectionError('AIDE disconnected')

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


class AuthorityRaceTests(unittest.IsolatedAsyncioTestCase):
    def session(self, output):
        # Keep the regression executable on the pre-redesign source too. The
        # legacy adapter reproduces the former production JSONL emit callback.
        kwargs: dict = dict(peer_uid=os.getuid(), peer_pid=os.getpid())
        if 'aide_writer' in inspect.signature(Session).parameters:
            kwargs['aide_writer'] = output
        else:
            async def emit(message):
                await output.drain()
                output.write(json.dumps(message).encode() + b'\n')
                await output.drain()
            kwargs['emit'] = emit
        session = Session(Binding(C, 'bench', SCOPE), S, **kwargs)
        self.addAsyncCleanup(session.close)
        return session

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
                with patch('aide_session.asyncio.open_unix_connection', delayed):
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
        from test_aide_shim import outcome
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
        action = req['params']['data']['action']
        await session.send_lock.acquire()
        task = asyncio.create_task(session.act(req, authenticated_agent='bench'))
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
        from test_aide_shim import outcome
        from coglet_surface.codec import encode_profile
        from coglet_surface.transport import frame
        session = self.session(RecordingWriter())
        session.stopped, session.epoch = False, 1
        session.expires = session.clock() + 5_000_000
        session.reader = asyncio.StreamReader()
        req = request(1)
        aid = req['params']['data']['action']['id']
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
        action = req['params']['data']['action']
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
        from aide_shim import event_to_aide
        output = RecordingWriter()
        session = self.session(output)
        session.stopped, session.epoch = False, 1
        session.expires = session.clock() + 5_000_000
        event = dict(type='event', body=dict(source=S, kind='private.observation', seq=1,
                     logical_time=session.clock(), payload=dict(text='é' * 200_000),
                     correlation_id=uuid.uuid4().hex))
        message = event_to_aide(session.binding, event, 'bounded-event')
        with self.assertRaisesRegex(ValueError, 'JSONL frame limit'):
            await session.write_aide(message)
        self.assertEqual(output.messages, [])

    async def test_action_encoding_cannot_cross_deadline(self):
        from aide_session import encode_profile
        session = self.session(RecordingWriter())
        surface = RecordingWriter()
        writes = []
        surface.write = writes.append
        session.writer, session.stopped, session.epoch = surface, False, 1
        session.expires = session.clock() + 5_000_000
        req = request(1)
        deadline = req['params']['data']['action']['deadline']
        def encode(value):
            payload = encode_profile(value)
            session.clock = lambda: deadline
            return payload
        errors = []
        loop = asyncio.get_running_loop()
        prior = loop.get_exception_handler()
        loop.set_exception_handler(lambda loop, context: errors.append(context))
        try:
            with patch('aide_session.encode_profile', encode):
                with self.assertRaises(PermissionError):
                    await session.act(req, authenticated_agent='bench')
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
        with patch('aide_session.asyncio.open_unix_connection', AsyncMock(return_value=(None, surface))), \
                patch('aide_session.time.monotonic_ns', return_value=2_000_000_000):
            with self.assertRaisesRegex(PermissionError, 'expired grant'):
                await session.start('authenticated-test-peer')
        self.assertEqual(output.messages, [])

    async def reply_during_drain(self, revoke):
        from test_aide_shim import outcome
        from aide_shim import action_reply
        entered, ready = asyncio.Event(), asyncio.Event()
        session = self.session(RecordingWriter())
        surface = RecordingWriter(gate=ready, entered=entered)
        surface.write = lambda data: None
        surface.close = lambda: None
        session.writer = surface
        session.stopped, session.epoch = False, 1
        session.expires = session.clock() + 5_000_000
        req = request(1)
        task = asyncio.create_task(session.act(req, authenticated_agent='bench'))
        await entered.wait()
        retained, future = session.pending[req['params']['data']['action']['id']]
        future.set_result(action_reply(session.binding, retained, outcome(req), authenticated_agent='bench'))
        if revoke == 'stop':
            session.stop('grant revoked')
        elif revoke == 'epoch':
            session.epoch += 1
        elif revoke == 'grant deadline':
            session.expires = session.clock()
        else:
            # Cross the original action deadline without letting timeout timers run.
            session.clock = lambda: req['params']['data']['action']['deadline']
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
        session = Session(Binding(C, 'bench', SCOPE), S, aide_writer=output, peer_uid=os.getuid(), peer_pid=os.getpid())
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
        sent = [m['params']['data']['message'] for m in sent]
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
        session = Session(Binding(C, 'bench', SCOPE), S, aide_writer=output,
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
            await session.act(request(session.epoch), authenticated_agent='bench')


class SessionTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.h = fixture.RuntimeTests()
        self.h.setUp()
        self.addCleanup(self.h.tearDown)
        self.h.proc = subprocess.Popen([sys.executable, str(fixture.HERE / 'binding.py'),
                         '--config', str(self.h.path), '--state', str(self.h.state)], stderr=subprocess.PIPE)
        self.events = []
        self.gate = asyncio.Event()
        self.gate.set()
        output = RecordingWriter(self.events, self.gate)
        self.session = Session(Binding(C, 'bench', SCOPE), S, aide_writer=output,
                               peer_uid=os.getuid(), peer_pid=self.h.proc.pid)
        self.addAsyncCleanup(self.session.close)
        end = time.monotonic() + 5
        while not (self.h.state / 'runtime.sock').exists():
            self.assertLess(time.monotonic(), end)
            self.assertIsNone(self.h.proc.poll())
            await asyncio.sleep(.01)
        await self.session.start(str(self.h.state / 'runtime.sock'))
        end = time.monotonic() + 3
        while not any(e['params']['data']['message']['type'] == 'event' for e in self.events):
            self.assertLess(time.monotonic(), end)
            await asyncio.sleep(.01)

    async def act(self, req=None):
        return await self.session.act(req or request(self.session.epoch), authenticated_agent='bench')

    async def test_real_action_and_exact_retry(self):
        req = request(self.session.epoch)
        first = await self.act(req)
        self.assertEqual(first['result']['data']['status'], 'succeeded')
        self.assertEqual(await self.act(req), first)
        self.assertEqual(len(self.h.control(type='stats')['applications']), 1)

    async def test_blocked_aide_event_ack_does_not_delay_kill_fence(self):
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
        req['params']['data']['action']['correlation_id'] = '0' * 32
        self.h.control(type='release')
        result = await task
        self.assertEqual(result['id'], 'aide-request')
        self.assertEqual(result['result']['data']['status'], 'succeeded')

    async def test_aide_delivery_failure_stops_endpoint(self):
        self.session.aide_writer.close()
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
        req = request(self.session.epoch, deadline=self.session.clock() + 1_200_000)
        with self.assertRaises((TimeoutError, ConnectionError)):
            await self.act(req)
        self.assertTrue(self.session.stopped)
        self.assertEqual(len(self.h.control(type='stats')['applications']), 1)
        with self.assertRaises(PermissionError):
            await self.act()

    async def test_wrong_agent_denied_before_wire(self):
        with self.assertRaises(PermissionError):
            await self.session.act(request(self.session.epoch), authenticated_agent='foreign')
        self.assertEqual(self.h.control(type='stats')['applications'], [])

    @unittest.skipUnless(os.environ.get('AIDE_SHIM_HARNESS'), 'requires pinned private AIDE and working bwrap')
    async def test_real_aide_backend_echo(self):
        backend = await asyncio.create_subprocess_exec('node', str(fixture.HERE / 'aide_fixture.mjs'),
                      os.environ['AIDE_SHIM_HARNESS'], str(self.session.epoch),
                      stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
                      stderr=asyncio.subprocess.PIPE)
        async def cleanup():
            backend.stdin.close()
            try:
                await asyncio.wait_for(backend.wait(), 5)
            except asyncio.TimeoutError:
                backend.terminate()
                await asyncio.wait_for(backend.wait(), 5)
        self.addAsyncCleanup(cleanup)
        while True:
            raw = await asyncio.wait_for(backend.stdout.readline(), 35)
            if not raw:
                self.fail((await backend.stderr.read()).decode())
            message = json.loads(raw)
            if message.get('fixture') == 'ready':
                prior = list(self.events)
                assert backend.stdin is not None
                self.session.aide_writer = backend.stdin
                for event in prior:
                    await self.session.write_aide(event)
            elif message.get('method') == 'surface.act':
                await self.session.write_aide(await self.session.act(message, authenticated_agent='bench'))
            elif message.get('fixture') == 'complete':
                self.assertEqual(message['result']['status'], 'succeeded')
                self.assertEqual(len(self.h.control(type='stats')['applications']), 1)
                self.assertEqual(await asyncio.wait_for(backend.wait(), 5), 0,
                                 (await backend.stderr.read()).decode())
                break

    async def test_backend_close_revokes_endpoint_session(self):
        await self.session.close()
        with self.assertRaises(PermissionError):
            await self.act()
        self.assertEqual(self.h.control(type='stats')['applications'], [])
