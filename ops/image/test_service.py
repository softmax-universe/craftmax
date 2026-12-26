"""Foundation only: real container processes/sockets, fake endpoint, no Paper claim."""
import copy
import json
import os
from pathlib import Path
import queue
import signal
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request

from service import load_config, read_private, VERSION

ROOT = Path(__file__).resolve().parents[2]
SERVICE = Path(__file__).parent / 'service.py'
PEER = 'craftmax-surface-peer'  # Verification image only.
FAKE_ADAPTERS = Path(__file__).resolve().parent / 'fake-adapter'  # Verification image only.
C = 'coglet:' + '1' * 64
S = 'surface:' + 'a' * 64
TOKEN = '729087310456'  # Existing synthetic endpoint canary; never a broker value.


class ServiceTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix='image-test-')
        self.root = Path(self.tmp.name)
        self.state = self.root / 'state'
        self.state.mkdir(mode=0o700)
        self.socket = self.root / 'sock' / 'runtime.sock'
        self.secret = self.root / 'bearer'
        self.secret.write_text(TOKEN + '\n')
        self.secret.chmod(0o600)
        self.path = self.root / 'config.json'
        self.config = dict(configVersion=2, interfaceVersion='0.2', state=str(self.state),
                           socket=str(self.socket), surface=S, coglet=C, body='h_00000001',
                           runtime_uid=os.getuid(), runtime_pid=os.getpid(),
                           server=dict(url='ws://127.0.0.1:12345', tokenFile=str(self.secret)),
                           operations=['mc.stop'], events=['mc.body_appeared'])
        self.save()
        self.process = self.fixture = self.peer = None
        self.stopped = threading.Event()
        self.writing = threading.Lock()

    def tearDown(self):
        self.stopped.set()
        if self.process:
            if self.process.poll() is None:
                self.process.terminate()
            self.process.wait(timeout=5)
            self.process.stderr.close()
        for child in [self.peer, self.fixture]:
            if child:
                child.kill()
                child.wait(timeout=5)
                child.stdin.close()
                child.stdout.close()
        self.tmp.cleanup()

    def save(self):
        self.path.write_text(json.dumps(self.config))
        self.path.chmod(0o600)

    def command(self, command):
        return [sys.executable, str(SERVICE), command, '--config', str(self.path)]

    def provision(self):
        result = subprocess.run(self.command('provision'), capture_output=True, timeout=30)
        self.assertEqual(result.returncode, 0, result.stderr.decode())
        self.assertTrue((self.state / 'ledger.log').is_file())
        self.assertEqual(list(Path('/run/helper').iterdir()), [])

    def endpoint(self):
        self.fixture = subprocess.Popen(['node', str(ROOT/'connector/runtime/fixture.mjs')],
                                        stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        server = json.loads(self.fixture.stdout.readline())
        self.assertEqual(server['token'], TOKEN)
        self.config['server'] = dict(url=server['url'], tokenFile=str(self.secret))
        self.save()

    def listen(self, pid_offset=0):
        """Start the runtime side of the socket; the service dials it and checks its PID."""
        self.peer = subprocess.Popen([PEER, str(self.socket)], stdin=subprocess.PIPE,
                                     stdout=subprocess.PIPE, text=True)
        self.config['runtime_pid'] = self.peer.pid + pid_offset
        self.save()
        self.messages = queue.Queue()

        def read(stream):
            for line in stream:
                self.messages.put(json.loads(line))

        threading.Thread(target=read, args=(self.peer.stdout,), daemon=True).start()
        end = time.monotonic() + 5
        while not self.socket.exists():
            self.assertLess(time.monotonic(), end, 'peer startup timeout')
            time.sleep(.01)

    def launch(self):
        self.process = subprocess.Popen(self.command('serve'), stderr=subprocess.PIPE)

    def send(self, kind, body):
        with self.writing:
            self.peer.stdin.write(json.dumps(dict(type=kind, body=body)) + '\n')
            self.peer.stdin.flush()

    def receive(self, kind, event=None):
        end = time.monotonic() + 10
        while True:
            message = self.messages.get(timeout=max(0.1, end - time.monotonic()))
            self.assertLess(time.monotonic(), end, f'no {kind} {event}')
            body = message['body']
            if message['type'] == kind and (event is None or body['kind'] == event):
                return body

    def clock(self):
        return self.start_clock + int((time.monotonic() - self.started) * 1_000_000)

    def connect(self):
        hello = self.receive('hello')
        self.start_clock, self.started = hello['clock'], time.monotonic()
        self.send('hello_reply', dict(selection=dict(version='0.2'),
                                      correlation_id=hello['correlation_id']))

        def health():
            while not self.stopped.wait(1):
                try:
                    self.send('health', dict(state='ready', clock=self.clock(), pending=0,
                                             correlation_id='0'*32))
                except (OSError, ValueError):
                    return

        threading.Thread(target=health, daemon=True).start()
        self.epoch = self.receive('grants')['epoch']
        self.receive('event', 'mc.body_appeared')

    def http(self, path):
        try:
            with urllib.request.urlopen('http://127.0.0.1:8080' + path, timeout=2) as response:
                return response.status, json.load(response)
        except urllib.error.HTTPError as error:
            with error:
                return error.code, json.load(error)

    def await_ready(self, code):
        end = time.monotonic() + 5
        while self.http('/ready')[0] != code:
            self.assertLess(time.monotonic(), end)
            time.sleep(.02)

    def test_versions_and_external_snapshot(self):
        snapshot, state = load_config(self.path)
        self.assertEqual(snapshot['server']['token'], TOKEN)
        self.assertNotIn(TOKEN, self.path.read_text())
        self.assertEqual(state, self.state)
        self.assertEqual(VERSION['interfaceVersion'], '0.2')

    def test_rejects_invalid_config_without_creating_ledger(self):
        original = copy.deepcopy(self.config)
        changes = [dict(configVersion=True), dict(configVersion=1), dict(interfaceVersion='0.1'),
                   dict(unknown='x'), dict(runtime_uid=True), dict(runtime_pid=0), dict(grant_us=0),
                   dict(grant_us=3_600_000_001), dict(server={}), dict(coglet='coglet:x'),
                   dict(body='x'), dict(operations=['mc.stop', 'mc.stop']), dict(events=[1]),
                   dict(surface='surface:not-an-id'), dict(state='relative'), dict(socket='relative')]
        for change in changes:
            with self.subTest(change=change):
                self.config = original | change
                self.save()
                with self.assertRaises((ValueError, TypeError)):
                    load_config(self.path)
                self.assertFalse((self.state/'ledger.log').exists())

    def test_inline_tokens_insecure_urls_and_extras_refused(self):
        original = copy.deepcopy(self.config)
        servers = [dict(url='ws://example.com:80', tokenFile=str(self.secret)),
                   dict(url='wss://example.com/?secret=x', tokenFile=str(self.secret)),
                   dict(url='wss://user:pass@example.com/', tokenFile=str(self.secret)),
                   dict(url='wss://example.com:bad', tokenFile=str(self.secret)),
                   dict(url='ws+unix:///run/adapter.sock', tokenFile=str(self.secret)),
                   dict(url='ws://127.0.0.1', token=TOKEN)]
        for server in servers:
            with self.subTest(server=server['url']):
                self.config = original | dict(server=server)
                self.save()
                with self.assertRaises(ValueError):
                    load_config(self.path)

    def test_private_files_modes_links_fifo_bounds(self):
        self.secret.chmod(0o644)
        with self.assertRaises(ValueError):
            load_config(self.path)
        self.secret.chmod(0o600)
        link = self.root/'link'
        link.symlink_to(self.secret)
        with self.assertRaises(ValueError):
            read_private(link, 4096)
        fifo = self.root/'fifo'
        os.mkfifo(fifo, 0o600)
        with self.assertRaises(ValueError):
            read_private(fifo, 4096)
        self.secret.write_text('x'*4097)
        with self.assertRaises(ValueError):
            load_config(self.path)

    def test_malformed_bearers_and_duplicate_fields(self):
        for value in ['', 'x y', 'x\n\n', '[REDACTED]', 'x\u0000y']:
            self.secret.write_text(value)
            with self.subTest(value=value), self.assertRaises(ValueError):
                load_config(self.path)
        self.path.write_text('{"configVersion":2,"configVersion":2}')
        with self.assertRaises(ValueError):
            load_config(self.path)

    def test_reprovision_refused_and_binding_identity_not_reassigned(self):
        self.provision()
        result = subprocess.run(self.command('provision'), capture_output=True, timeout=30)
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn(TOKEN.encode(), result.stderr)
        self.config['body'] = 'h_00000002'
        self.save()
        result = subprocess.run(self.command('serve'), capture_output=True, timeout=30)
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn(TOKEN.encode(), result.stderr)

    def test_serve_requires_provisioned_state(self):
        result = subprocess.run(self.command('serve'), capture_output=True, timeout=30)
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.state/'ledger.log').exists())

    def test_reset_never_provisions(self):
        result = subprocess.run(self.command('reset'), capture_output=True, timeout=30)
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.state/'ledger.log').exists())

    def test_real_service_auth_action_health_durable_receipt_and_stop(self):
        self.endpoint()
        self.provision()
        self.listen()
        self.launch()
        hello_deadline = time.monotonic() + 5
        while self.messages.empty():
            self.assertLess(time.monotonic(), hello_deadline)
            time.sleep(.01)
        self.assertEqual(self.http('/live')[1]['status'], 'not_ready')
        self.assertEqual(self.http('/ready')[0], 503)
        self.connect()
        self.await_ready(200)
        health = self.http('/ready')[1]
        self.assertEqual(health['status'], 'connected')
        self.assertNotIn('surface', health)
        action = dict(id='a'*32, coglet=C, capability='mc.stop', args={},
                      deadline=self.clock()+30_000_000, correlation_id='a'*32)
        request = dict(grant_epoch=self.epoch, action=action)
        self.send('act', request)
        self.assertTrue(self.receive('accept')['accepted'])
        outcome = self.receive('event', 'action.outcome')['payload']
        self.assertEqual(outcome['status'], 'succeeded')
        self.send('act', request)
        self.assertTrue(self.receive('accept')['accepted'])
        self.assertEqual(self.receive('event', 'action.outcome')['payload'], outcome)
        # The retry was answered from custody, not sent to the game again.
        self.fixture.stdin.write('{}\n')
        self.fixture.stdin.flush()
        applied = json.loads(self.fixture.stdout.readline())['applications']
        self.assertEqual([m['method'] for m in applied], ['mc.stop'])
        self.process.terminate()
        self.assertEqual(self.process.wait(timeout=5), 0)
        self.assertFalse((self.state/'kill.latch').exists(), 'deployment stop must not latch operator kill')
        ledger = (self.state/'ledger.log').read_bytes()
        self.assertIn(action['id'].encode(), ledger)
        self.assertNotIn(TOKEN.encode(), ledger)
        self.assertNotIn(TOKEN.encode(), self.process.stderr.read())
        self.assertEqual(list(Path('/run/helper').iterdir()), [])

    def test_operator_kill_is_persistent(self):
        self.endpoint()
        self.provision()
        self.listen()
        self.launch()
        self.connect()
        self.await_ready(200)
        self.process.send_signal(signal.SIGUSR1)
        self.receive('kill')
        self.await_ready(503)
        self.assertTrue((self.state/'kill.latch').is_file())
        # A running service holds the ledger, so it cannot be reset under it.
        busy = subprocess.run(self.command('reset'), capture_output=True, timeout=30)
        self.assertNotEqual(busy.returncode, 0)
        self.process.terminate()
        self.assertEqual(self.process.wait(timeout=5), 0)
        self.assertTrue((self.state/'kill.latch').is_file())
        result = subprocess.run(self.command('reset'), capture_output=True, timeout=30)
        self.assertEqual(result.returncode, 0, result.stderr.decode())
        self.assertFalse((self.state/'kill.latch').exists())

    def test_operator_kill_latches_when_the_adapter_misses_it(self):
        self.provision()
        # A lost exec bit would let PATH fall through to the real adapter.
        self.assertTrue(os.access(FAKE_ADAPTERS / 'craftmax-minecraft-body-surface', os.X_OK))
        path = f'{FAKE_ADAPTERS}{os.pathsep}{os.environ["PATH"]}'
        self.process = subprocess.Popen(self.command('serve'), stderr=subprocess.PIPE,
                                        env=os.environ | dict(PATH=path))
        end = time.monotonic() + 5
        while True:
            try:
                if self.http('/ready')[0] == 200:
                    break
            except OSError:  # Not listening yet.
                pass
            self.assertLess(time.monotonic(), end)
            time.sleep(.02)
        self.process.send_signal(signal.SIGUSR1)
        self.assertEqual(self.process.wait(timeout=10), 0)
        self.assertTrue((self.state/'kill.latch').is_file())

    def test_wrong_peer_is_refused_before_hello(self):
        self.endpoint()
        self.provision()
        self.listen(pid_offset=1_000_000)
        self.launch()
        self.assertNotEqual(self.process.wait(timeout=10), 0)
        self.assertEqual(self.peer.wait(timeout=5), 0)
        self.assertTrue(self.messages.empty())


if __name__ == '__main__':
    unittest.main()
