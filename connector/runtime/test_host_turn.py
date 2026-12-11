"""Progress checkpoints service the real 400ms child lease, never a timer thread."""
import json
import os
from pathlib import Path
import sys
import subprocess
import time
import unittest
import uuid
from unittest.mock import patch, Mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_binding
from binding import now
from coglet_surface import Surface
from coglet_surface.codec import encode_profile, decode_profile


class HostTurnTests(unittest.TestCase):
    def setUp(self):
        self.fixture = test_binding.RuntimeTests()
        self.fixture.setUp()

    def tearDown(self):
        self.fixture.tearDown()

    def state_batch(self, count):
        f = self.fixture
        surface = f.direct_binding()
        endpoint = f.binding.endpoint
        wire = json.loads((test_binding.HERE / '../../spec/v0.1/examples/valid/event.mc.state.json').read_text())['message']
        wire['params']['body'] = 'h_00000001'
        endpoint.events.extend(dict(type='event', incarnation=endpoint.incarnation,
                                    epoch=endpoint.epoch, server='fixture', message=wire)
                               for _ in range(count))
        return surface, endpoint

    def test_progressing_event_batch_longer_than_lease_still_dispatches_stop(self):
        surface, endpoint = self.state_batch(8)
        original = surface.event
        def slow_event(*args, **kwargs):
            value = original(*args, **kwargs)  # real pinned schema, CBOR and ledger
            time.sleep(.08)  # bounded individual work; aggregate exceeds watchdog
            return value
        started = now()
        with patch.object(surface, 'event', side_effect=slow_event):
            self.fixture.binding.poll()
        self.assertGreater(now() - started, 600_000)
        self.assertIsNone(endpoint.process.poll(), 'progressing batch starved endpoint lease')
        messages = [decode_profile(raw) for raw in surface.drain()]
        self.assertEqual([m['body']['kind'] for m in messages], ['mc.state'] * 8)
        self.assertEqual(len({m['body']['seq'] for m in messages}), 8)
        # The initial stop must have actual adapter completion, not just a live PID.
        endpoint.heartbeat()
        aid = uuid.uuid4().hex
        surface.receive(encode_profile(dict(type='act', body=dict(grant_epoch=endpoint.epoch,
            action=dict(id=aid, coglet=test_binding.COGLET, capability='mc.stop', args={},
                        deadline=now() + 5_000_000, correlation_id=aid)))))
        end = time.monotonic() + 3
        while not any(m['type'] == 'event' and m['body']['kind'] == 'action.outcome' for m in messages):
            self.fixture.binding.poll()
            messages.extend(decode_profile(raw) for raw in surface.drain())
            self.assertLess(time.monotonic(), end)
            time.sleep(.01)
        outcome = next(m['body']['payload'] for m in messages
                       if m['type'] == 'event' and m['body']['kind'] == 'action.outcome')
        self.assertEqual(outcome['id'], aid)
        self.assertEqual(outcome['status'], 'succeeded')
        self.assertEqual([a['method'] for a in self.fixture.control(type='stats')['applications']], ['mc.stop'])

    def test_validation_and_sdk_work_get_separate_lease_budgets(self):
        # Paper diagnostic: 88ms polling age + 70ms schema + 290ms SDK
        # crossed 400ms even though neither individual step was stuck.
        surface, endpoint = self.state_batch(1)
        validator = self.fixture.binding.validators['mc.state']
        validate, event = validator.is_valid, surface.event
        def slow_schema(value):
            time.sleep(.07)
            return validate(value)
        def slow_sdk(*args, **kwargs):
            time.sleep(.29)
            return event(*args, **kwargs)
        endpoint.heartbeat(force=True)
        time.sleep(.085)
        with patch.dict(self.fixture.binding.validators, {'mc.state': Mock(is_valid=slow_schema)}), \
                patch.object(surface, 'event', side_effect=slow_sdk):
            self.fixture.binding.poll()
        self.assertIsNone(endpoint.process.poll())
        endpoint.poll()
        self.assertEqual(decode_profile(surface.drain()[0])['body']['kind'], 'mc.state')

    def test_transport_batches_service_lease_between_sdk_frames(self):
        # Delay real pinned SDK receive/output work, not the lease clock or child.
        bootstrap = r'''
import sys, time, runpy
from pathlib import Path
sys.path.insert(0, str(Path(sys.argv[1]).parent))
import binding
from coglet_surface import Surface
from coglet_surface.transport import Output
receive, append = Surface.receive, Output.append
slow = Path(sys.argv[-1]) / 'slow-sdk'
def slow_receive(self, raw):
    if slow.exists():
        time.sleep(.08)
    return receive(self, raw)
def slow_append(self, *args, **kwargs):
    if slow.exists():
        time.sleep(.08)
    return append(self, *args, **kwargs)
Surface.receive, Output.append = slow_receive, slow_append
sys.argv = sys.argv[1:]
runpy.run_path(sys.argv[0], run_name='__main__')
'''
        popen = subprocess.Popen
        def child(argv, **kwargs):
            return popen([argv[0], '-c', bootstrap, *argv[1:]], **kwargs)
        f = self.fixture
        with patch('test_binding.subprocess.Popen', side_effect=child):
            f.connect()
        # Exercise the established transport batch, not startup/import timing.
        (f.state / 'slow-sdk').touch()
        from coglet_surface.transport import frame
        aid = uuid.uuid4().hex
        # One recv batch; authority, ledger, endpoint and output queue are real.
        # Replay one admitted ID: independently scheduled child dispatches may
        # otherwise coalesce and legitimately hit negotiated adapter pacing.
        # Duplicate frames still execute the slow SDK receive/output work, but
        # must produce exactly one physical application and durable outcome.
        ids = [aid] * 8
        packet = frame(encode_profile(dict(type='act', body=dict(grant_epoch=f.epoch,
            action=dict(id=aid, coglet=test_binding.COGLET, capability='mc.stop', args={},
                        deadline=now() + 10_000_000, correlation_id=aid)))))
        started = now()
        f.peer.sendall(packet * len(ids))
        outcomes, accepts = {}, 0
        while accepts < len(ids) or not outcomes:
            message = f.receive()
            if 'accepted' in message:
                self.assertTrue(message['accepted'])
                accepts += 1
            elif message.get('kind') == 'action.outcome':
                outcomes[message['payload']['id']] = message['payload']
        self.assertEqual(accepts, len(ids))
        self.assertGreater(now() - started, 600_000)
        self.assertEqual({key: value['status'] for key, value in outcomes.items()},
                         {aid: 'succeeded'}, json.dumps(outcomes, sort_keys=True))
        self.assertEqual(len(f.control(type='stats')['applications']), 1)
        self.assertIsNone(f.proc.poll())

    def test_coalesced_distinct_actions_retain_local_pacing_failure_custody(self):
        f = self.fixture
        # A long local gap makes the disposition independent of disk/scheduler
        # jitter. The separate lease batch must not require eight distinct sends
        # to succeed merely because their parent SDK calls were delayed.
        f.config['minIntervalMs'] = 10_000
        f.save()
        surface = f.direct_binding()
        endpoint = f.binding.endpoint
        send = endpoint.send
        packets = []
        def coalesce(message):
            if message['type'] != 'act':
                return send(message)
            raw = json.dumps(message, separators=(',', ':')).encode()
            packets.append(len(raw).to_bytes(4, 'big') + raw)
        ids = [uuid.uuid4().hex for _ in range(2)]
        with patch.object(endpoint, 'send', side_effect=coalesce):
            for aid in ids:
                surface.receive(encode_profile(dict(type='act', body=dict(grant_epoch=endpoint.epoch,
                    action=dict(id=aid, coglet=test_binding.COGLET, capability='mc.stop', args={},
                                deadline=now() + 5_000_000, correlation_id=aid)))))
        self.assertEqual(len(packets), 2)
        # Deliver both real parent commands in one pipe write, representing a
        # child scheduled after multiple IPC frames accumulated. No clock,
        # Connector result, endpoint application or SDK completion is mocked.
        endpoint.heartbeat(force=True)
        packet = b''.join(packets)
        self.assertEqual(os.write(endpoint.process.stdin.fileno(), packet), len(packet))
        outcomes, accepts = {}, []
        end = time.monotonic() + 3
        while len(outcomes) < len(ids):
            f.binding.poll()
            for raw in surface.drain():
                message = decode_profile(raw)
                if message['type'] == 'accept':
                    accepts.append(message['body'])
                elif message['type'] == 'event' and message['body']['kind'] == 'action.outcome':
                    payload = message['body']['payload']
                    outcomes[payload['id']] = payload
            self.assertLess(time.monotonic(), end, json.dumps(outcomes, sort_keys=True))
            time.sleep(.01)
        self.assertEqual(len(accepts), 2)
        self.assertTrue(all(a['accepted'] for a in accepts), accepts)
        self.assertEqual(outcomes[ids[0]]['status'], 'succeeded', outcomes)
        failed = outcomes[ids[1]]
        self.assertEqual(failed['status'], 'failed', outcomes)
        self.assertEqual(failed['error']['code'], 'unavailable', failed)
        self.assertFalse(failed['error']['retryable'], failed)
        self.assertEqual(failed['error']['details']['source'], 'local', failed)
        self.assertEqual(failed['error']['details']['result']['code'], 'paced', failed)
        rows = {aid: decode_profile(outcome) for aid, outcome in surface.db.execute(
            'SELECT id,outcome FROM actions').fetchall()}
        self.assertEqual(outcomes, rows)
        self.assertEqual(len(f.control(type='stats')['applications']), 1)
        self.assertIsNone(endpoint.process.poll())

    def test_sdk_operation_and_frame_validation_have_progress_boundary(self):
        surface, endpoint = self.state_batch(1)
        validate, emit = Surface._validate_operation, Surface._emit
        def slow_validate(self, *args, **kwargs):
            time.sleep(.23)
            return validate(self, *args, **kwargs)
        def slow_emit(self, *args, **kwargs):
            time.sleep(.23)
            return emit(self, *args, **kwargs)
        endpoint.heartbeat(force=True)
        started = now()
        with patch.object(Surface, '_validate_operation', slow_validate), \
                patch.object(Surface, '_emit', slow_emit):
            self.fixture.binding.poll()
        self.assertGreater(now() - started, 450_000)
        endpoint.heartbeat(force=True)
        self.assertIsNone(endpoint.process.poll())
        self.assertEqual(decode_profile(surface.drain()[0])['body']['kind'], 'mc.state')

    def test_stuck_frame_encoding_still_loses_lease(self):
        surface, endpoint = self.state_batch(1)
        emit = Surface._emit
        def stalled(self, *args, **kwargs):
            time.sleep(.55)
            return emit(self, *args, **kwargs)
        with patch.object(Surface, '_emit', stalled):
            self.fixture.binding.poll()
        self.assertIsNotNone(endpoint.process.poll())
        with self.assertRaises(ChildProcessError):
            endpoint.heartbeat(force=True)
        self.assertEqual(self.fixture.control(type='stats')['applications'], [])

    def test_one_stuck_event_still_loses_lease(self):
        surface, endpoint = self.state_batch(1)
        original = surface.event
        def stalled(*args, **kwargs):
            time.sleep(.55)
            self.assertIsNotNone(endpoint.process.poll(), 'no background lease renewal allowed')
            return original(*args, **kwargs)
        with patch.object(surface, 'event', side_effect=stalled):
            with self.assertRaises(ChildProcessError):
                self.fixture.binding.poll()
        self.assertEqual(self.fixture.control(type='stats')['applications'], [])
        with self.assertRaises(ChildProcessError):
            endpoint.heartbeat()
        self.assertIsNotNone(endpoint.process.poll())


if __name__ == '__main__':
    unittest.main()
