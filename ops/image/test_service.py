"""Foundation only: real container processes/sockets, fake endpoint, no Paper claim."""
import copy
import json
import os
from pathlib import Path
import signal
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request

from service import load_config, open_binding, read_private, VERSION
from coglet_surface.codec import encode_profile, decode_profile
from coglet_surface.transport import frame

ROOT = Path(__file__).resolve().parents[2]
SERVICE = Path(__file__).parent / 'service.py'
C = 'coglet:' + '1' * 64
S = 'surface:' + 'a' * 64
TOKEN = '729087310456'  # Existing synthetic endpoint canary; never a broker value.


class ServiceTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix='image-test-')
        self.root = Path(self.tmp.name)
        self.state = self.root / 'state'
        self.state.mkdir(mode=0o700)
        self.secret = self.root / 'bearer'
        self.secret.write_text(TOKEN + '\n')
        self.secret.chmod(0o600)
        self.path = self.root / 'config.json'
        self.config = dict(configVersion=1, interfaceVersion='0.1', state=str(self.state),
                           surface=S, runtime_uid=os.getuid(), runtime_pid=os.getpid(),
                           servers=[dict(id='reference', url='ws://127.0.0.1:12345', tokenFile=str(self.secret))],
                           bindings=[dict(coglet=C, body='h_00000001', operations=['mc.stop'], events=['body.appeared'])])
        self.save()
        self.process = self.fixture = self.peer = None

    def tearDown(self):
        if self.peer:
            self.peer.close()
        if self.process:
            if self.process.poll() is None:
                self.process.terminate()
            self.process.wait(timeout=5)
            self.process.stderr.close()
        if self.fixture:
            self.fixture.stdin.close()
            self.fixture.wait(timeout=5)
            self.fixture.stdout.close()
        self.tmp.cleanup()

    def save(self):
        self.path.write_text(json.dumps(self.config))
        self.path.chmod(0o600)

    def command(self, command):
        return [sys.executable, str(SERVICE), command, '--config', str(self.path)]

    def provision(self):
        result = subprocess.run(self.command('provision'), capture_output=True, timeout=10)
        self.assertEqual(result.returncode, 0, result.stderr.decode())
        self.assertEqual(list(Path('/run/helper').iterdir()), [])

    def launch(self):
        self.process = subprocess.Popen(self.command('serve'), stderr=subprocess.PIPE)
        end = time.monotonic() + 5
        while not (self.state / 'runtime.sock').exists():
            if self.process.poll() is not None:
                self.fail(self.process.stderr.read().decode())
            if time.monotonic() >= end:
                self.fail('startup timeout')
            time.sleep(.01)

    def endpoint(self):
        self.fixture = subprocess.Popen(['node', str(ROOT/'connector/runtime/fixture.mjs')],
                                        stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        server = json.loads(self.fixture.stdout.readline())
        self.assertEqual(server.pop('token'), TOKEN)
        server['tokenFile'] = str(self.secret)
        self.config['servers'] = [server]
        self.save()

    def send(self, kind, body):
        self.peer.sendall(frame(encode_profile(dict(type=kind, body=body))))

    def receive(self, kind):
        def exact(n):
            data = b''
            while len(data) < n:
                part = self.peer.recv(n-len(data))
                self.assertTrue(part, 'unexpected peer EOF')
                data += part
            return data
        for _ in range(100):
            size = int.from_bytes(exact(4), 'big')
            self.assertLessEqual(size, 1_048_576)
            message = decode_profile(exact(size))
            if message['type'] == kind:
                return message['body']
            self.assertEqual(message['type'], 'health')
        self.fail('too many health messages')

    def connect(self):
        self.peer = socket.socket(socket.AF_UNIX)
        self.peer.settimeout(4)
        self.peer.connect(str(self.state/'runtime.sock'))
        hello = self.receive('hello')
        self.send('hello_reply', dict(selection=dict(version='0.1'), correlation_id=hello['correlation_id']))
        self.receive('capabilities')
        grants = self.receive('grants')
        self.epoch = grants['epoch']
        return grants

    def test_versions_and_external_snapshot(self):
        snapshot, state, port = load_config(self.path)
        self.assertEqual(snapshot['servers'][0]['token'], TOKEN)
        self.assertNotIn(TOKEN, self.path.read_text())
        self.assertEqual((state, port), (self.state, 8080))
        self.assertEqual(VERSION['interfaceVersion'], '0.1')

    def test_rejects_invalid_config_without_creating_ledger(self):
        original = copy.deepcopy(self.config)
        changes = [dict(configVersion=True), dict(configVersion=2), dict(interfaceVersion='1.0'),
                   dict(unknown='x'), dict(runtime_uid=True), dict(runtime_pid=0), dict(grant_us=0),
                   dict(grant_us=3_600_000_001), dict(minIntervalMs=False), dict(servers=[]),
                   dict(bindings=[]), dict(surface='surface:not-an-id'), dict(state='relative')]
        for change in changes:
            with self.subTest(change=change):
                self.config = original | change
                self.save()
                with self.assertRaises((ValueError, TypeError)):
                    load_config(self.path)
                self.assertFalse((self.state/'receipts.sqlite').exists())

    def test_inline_tokens_insecure_urls_and_binding_extras_refused(self):
        original = copy.deepcopy(self.config)
        servers = [dict(id='x', url='ws://example.com:80', tokenFile=str(self.secret)),
                   dict(id='x', url='wss://example.com/?secret=x', tokenFile=str(self.secret)),
                   dict(id='x', url='wss://user:pass@example.com/', tokenFile=str(self.secret)),
                   dict(id='x', url='wss://example.com:bad', tokenFile=str(self.secret)),
                   dict(id='x', url='ws://127.0.0.1', token=TOKEN)]
        for server in servers:
            with self.subTest(server=server['url']):
                self.config = original | dict(servers=[server])
                self.save()
                with self.assertRaises(ValueError):
                    load_config(self.path)
        self.config = copy.deepcopy(original)
        self.config['bindings'][0]['untrusted'] = True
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
        self.path.write_text('{"configVersion":1,"configVersion":1}')
        with self.assertRaises(ValueError):
            load_config(self.path)

    def test_reprovision_refused_and_binding_identity_not_reassigned(self):
        self.provision()
        result = subprocess.run(self.command('provision'), capture_output=True, timeout=10)
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn(TOKEN.encode(), result.stderr)
        self.config['bindings'][0]['body'] = 'h_00000002'
        self.save()
        snapshot, state, _ = load_config(self.path)
        with self.assertRaisesRegex(RuntimeError, 'binding changed'):
            open_binding(snapshot, state)

    def test_real_service_auth_action_health_durable_receipt_and_stop(self):
        self.endpoint()
        self.provision()
        self.launch()
        with urllib.request.urlopen('http://127.0.0.1:8080/live', timeout=2) as response:
            self.assertEqual(json.load(response)['status'], 'not_ready')
        with self.assertRaises(urllib.error.HTTPError) as error:
            urllib.request.urlopen('http://127.0.0.1:8080/ready', timeout=2)
        self.assertEqual(error.exception.code, 503)
        error.exception.close()
        self.connect()
        self.assertEqual(self.receive('event')['kind'], 'body.appeared')
        request = dict(grant_epoch=self.epoch, action=dict(id='a'*32, coglet=C,
                       capability='mc.stop', args={}, deadline=time.monotonic_ns()//1000+5_000_000,
                       correlation_id='a'*32))
        self.send('act', request)
        self.assertTrue(self.receive('accept')['accepted'])
        outcome = self.receive('event')['payload']
        self.assertEqual(outcome['status'], 'succeeded')
        self.send('act', request)
        self.assertTrue(self.receive('accept')['accepted'])
        self.assertEqual(self.receive('event')['payload'], outcome)
        with urllib.request.urlopen('http://127.0.0.1:8080/ready', timeout=2) as response:
            health = json.load(response)
            self.assertEqual(health['status'], 'connected')
            self.assertNotIn('surface', health)
        self.process.terminate()
        self.assertEqual(self.process.wait(timeout=5), 0)
        self.assertFalse((self.state/'killed').exists(), 'deployment stop must not latch operator kill')
        with sqlite3.connect(self.state/'receipts.sqlite') as db:
            stored = decode_profile(db.execute('SELECT outcome FROM actions').fetchone()[0])
            self.assertEqual(stored, outcome)
        self.assertNotIn(TOKEN, (self.state/'endpoint-audit.jsonl').read_text())
        self.assertNotIn(TOKEN.encode(), self.process.stderr.read())
        self.assertEqual(list(Path('/run/helper').iterdir()), [])
        self.assertFalse((self.state/'runtime.sock').exists())

    def test_operator_kill_is_persistent(self):
        self.endpoint()
        self.provision()
        self.launch()
        self.connect()
        self.receive('event')
        self.process.send_signal(signal.SIGUSR1)
        end = time.monotonic()+3
        while not (self.state/'killed').exists():
            self.assertLess(time.monotonic(), end)
            time.sleep(.01)
        with self.assertRaises(urllib.error.HTTPError) as error:
            urllib.request.urlopen('http://127.0.0.1:8080/ready', timeout=2)
        self.assertEqual(error.exception.code, 503)
        error.exception.close()

    def test_wrong_peer_is_refused_before_hello(self):
        self.config['runtime_pid'] = os.getpid()+1_000_000
        self.save()
        self.provision()
        self.launch()
        self.peer = socket.socket(socket.AF_UNIX)
        self.peer.settimeout(3)
        self.peer.connect(str(self.state/'runtime.sock'))
        self.assertEqual(self.peer.recv(1), b'')
        self.assertNotEqual(self.process.wait(timeout=5), 0)
        self.assertFalse((self.state/'endpoint-audit.jsonl').exists())


if __name__ == '__main__':
    unittest.main()
