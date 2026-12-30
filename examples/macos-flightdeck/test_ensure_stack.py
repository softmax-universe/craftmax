import hashlib
import http.server
import importlib.util
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('ensure_stack', HERE / 'ensure_stack.py')
stack = importlib.util.module_from_spec(spec)
spec.loader.exec_module(stack)

# A launcher stand-in: serves both health endpoints like a started stack.
SERVE = '''exec python3 - <<'PY'
import http.server, os, threading
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        body = '{"result":{"state":"ready"}}'
        if self.path == "/api/overview" and replies:
            body = '{"status":{"connected":%s}}' % (replies.pop(0) if len(replies) > 1 else replies[0])
        self.send_response(200); self.end_headers(); self.wfile.write(body.encode())
    def log_message(self, *a): pass
# Successive /api/overview answers; the last one repeats.
replies = os.environ.get("TEST_CONNECTED", "").split()
open(os.environ["TEST_PID"], "w").write(str(os.getpid()))
servers = [http.server.HTTPServer(("127.0.0.1", int(os.environ[k])), H) for k in ("COMMAND_DECK_PORT", "COGLET_DAEMON_PORT")]
threading.Thread(target=servers[0].serve_forever, daemon=True).start()
servers[1].serve_forever()
PY
'''


class EnsureTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)
        (self.home / 'repo/scripts').mkdir(parents=True)
        (self.home / 'bin').mkdir()
        self.opened = self.home / 'minecraft-checked'
        # pgrep "finds" Minecraft, so no test launches it, and records that it was asked.
        self.executable('bin/pgrep', f'#!/bin/sh\ntouch "{self.opened}"\n')
        held = [socket.create_server(('127.0.0.1', 0)) for _ in range(2)]
        ports = [str(s.getsockname()[1]) for s in held]
        for s in held:
            s.close()
        self.pid = self.home / 'pid'
        self.addCleanup(self.stop_stack)
        self.config = {'repository': str(self.home / 'repo'), 'player': 'Tester',
                       'env': {'COMMAND_DECK_PORT': ports[0], 'COGLET_DAEMON_PORT': ports[1], 'TEST_PID': str(self.pid)}}
        self.env = {**os.environ, 'HOME': str(self.home), 'CRAFTMAX_APP_CONFIG': str(self.home / 'config.json'),
                    'CRAFTMAX_APP_LOGS': str(self.home / 'logs'), 'PATH': f'{self.home}/bin:{os.environ["PATH"]}'}

    def executable(self, name, text):
        path = self.home / name
        path.write_text(text)
        path.chmod(0o755)

    def stop_stack(self):
        if self.pid.exists():
            os.kill(int(self.pid.read_text()), 15)

    def spawn(self):
        (self.home / 'config.json').write_text(json.dumps(self.config))
        return subprocess.Popen([sys.executable, str(HERE / 'ensure_stack.py')], env=self.env,
                                stdout=subprocess.PIPE, text=True)

    def ensure(self):
        with self.spawn() as child:
            output, _ = child.communicate(timeout=30)
        return json.loads(output)

    def launcher(self, text):
        (self.home / 'repo/scripts/demo-coglet.sh').write_text(text)

    def test_launcher_refusal_reaches_the_window_and_minecraft_stays_closed(self):
        self.launcher('echo "building"\necho "CraftMax could not start: port 25865 is in use." >&2\n'
                      'echo "Fabric fixture stopped"\nexit 1\n')
        result = self.ensure()
        self.assertEqual(result['state'], 'failed')
        self.assertEqual(result['message'], 'CraftMax could not start: port 25865 is in use.')
        self.assertIn('building', Path(result['log']).read_text())
        self.assertEqual(Path(result['log']).stat().st_mode & 0o777, 0o600)
        self.assertFalse(self.opened.exists())

    def test_start_then_reopen_uses_one_stack(self):
        self.launcher('echo started >> "$HOME/starts"\n' + SERVE)
        # Finder can reopen the app while the first start is still running.
        children = [self.spawn(), self.spawn()]
        for child in children:
            with child:
                self.assertEqual(json.loads(child.communicate(timeout=30)[0])['state'], 'ready')
        self.assertEqual((self.home / 'starts').read_text(), 'started\n')
        self.assertTrue(self.opened.exists())

    def test_running_stack_without_fabric_is_not_reused(self):
        self.launcher('echo started >> "$HOME/starts"\n' + SERVE)
        env = {**self.env, **self.config['env'], 'TEST_CONNECTED': 'false'}
        running = subprocess.Popen(['bash', 'scripts/demo-coglet.sh'], cwd=self.home / 'repo', env=env)
        # Cleanups run last first: forget the PID, then kill and reap the stack.
        self.addCleanup(running.wait)
        self.addCleanup(running.kill)
        self.addCleanup(self.pid.unlink, missing_ok=True)
        deadline = time.monotonic() + 10
        while not stack.ready(env) and time.monotonic() < deadline:
            time.sleep(.05)
        self.assertTrue(stack.ready(env))
        result = self.ensure()
        self.assertEqual(result['state'], 'failed')
        self.assertIn('disconnected from Fabric', result['message'])
        self.assertEqual((self.home / 'starts').read_text(), 'started\n')
        self.assertFalse(self.opened.exists())

    def test_new_stack_is_waited_for_until_fabric_connects(self):
        self.launcher(SERVE)
        self.config['env']['TEST_CONNECTED'] = 'false false true'
        self.assertEqual(self.ensure()['state'], 'ready')
        self.assertTrue(self.opened.exists())

    def test_killed_start_does_not_block_the_next_one(self):
        self.launcher('echo $$ > "$TEST_PID"; exec sleep 60\n')
        child = self.spawn()
        deadline = time.monotonic() + 10
        while not self.pid.exists() and time.monotonic() < deadline:
            time.sleep(.05)
        child.kill()
        child.communicate()
        self.stop_stack()
        self.pid.unlink()
        self.launcher(SERVE)
        self.assertEqual(self.ensure()['state'], 'ready')

    def test_setup_problems_are_named(self):
        self.launcher('exit 0\n')
        self.assertIn('without saying why', self.ensure()['message'])
        self.config['commandPrefix'] = ['~/missing-tool', 'exec', '--']
        self.assertIn('missing-tool could not run', self.ensure()['message'])
        self.config['repository'] = '~/elsewhere'
        self.assertIn('was not found in', self.ensure()['message'])
        del self.config['player']
        self.assertIn('must set "repository" and "player"', self.ensure()['message'])
        self.env['CRAFTMAX_APP_CONFIG'] = str(self.home / 'none.json')
        self.assertIn('not set up on this Mac', self.ensure()['message'])

    def test_slow_start_is_reported_and_left_running(self):
        self.launcher('echo $$ > "$TEST_PID"; exec sleep 60\n')
        env = {**self.env, **self.config['env']}
        with patch.object(stack, 'START_SECONDS', .6), patch.object(stack, 'LOGS', self.home / 'logs'), \
             self.assertRaisesRegex(stack.Failed, 'still trying'):
            stack.start_stack({'repository': self.home / 'repo'}, env)
        os.kill(int(self.pid.read_text()), 0)

    def test_old_logs_are_pruned(self):
        logs = self.home / 'logs'
        logs.mkdir()
        for index in range(14):
            (logs / f'demo-20260101-0000{index:02}-1.log').write_text('')
        with patch.object(stack, 'LOGS', logs):
            newest = stack.new_log('demo')
        kept = sorted(logs.glob('demo-*.log'))
        self.assertEqual(len(kept), stack.KEEP_LOGS)
        self.assertEqual(kept[-1], newest)

    def test_minecraft_command_uses_the_installed_version(self):
        home = self.home / 'minecraft'
        (home / 'versions/26.4').mkdir(parents=True)
        library = {'downloads': {'artifact': {'path': 'a.jar'}}}
        windows = {'downloads': {'artifact': {'path': 'w.jar'}}, 'rules': [{'action': 'allow', 'os': {'name': 'windows'}}]}
        (home / 'versions/26.4/26.4.json').write_text(json.dumps({'libraries': [library, windows], 'assetIndex': {'id': 9}}))
        (self.home / 'repo/demo').mkdir()
        (self.home / 'repo/demo/jdk.sh').write_text('echo /jdk\n')
        command = stack.minecraft_command({'repository': self.home / 'repo', 'player': 'Tester'}, {**self.env}, home)
        self.assertEqual(command[0], '/jdk/bin/java')
        self.assertEqual(command[command.index('-cp') + 1], f'{home}/libraries/a.jar:{home}/versions/26.4/26.4.jar')
        self.assertEqual(command[command.index('--username') + 1], 'Tester')

    def test_ensure_library_downloads_missing_jar_and_verifies_sha1(self):
        payload = b'fake-shaderc-jar-bytes'
        sha1 = hashlib.sha1(payload).hexdigest()

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                self.send_response(200)
                self.end_headers()
                self.wfile.write(payload)

            def log_message(self, *args):
                pass

        server = http.server.HTTPServer(('127.0.0.1', 0), Handler)
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        port = server.server_address[1]

        home = self.home / 'minecraft'
        dest = stack.ensure_library(home, {
            'path': 'org/lwjgl/shaderc.jar',
            'url': f'http://127.0.0.1:{port}/shaderc.jar',
            'sha1': sha1.upper(),
        })
        self.assertEqual(dest, home / 'libraries/org/lwjgl/shaderc.jar')
        self.assertEqual(dest.read_bytes(), payload)

        with self.assertRaisesRegex(ValueError, 'SHA-1 mismatch'):
            stack.ensure_library(home, {
                'path': 'org/lwjgl/corrupt.jar',
                'url': f'http://127.0.0.1:{port}/corrupt.jar',
                'sha1': '0' * 40,
            })
        self.assertFalse((home / 'libraries/org/lwjgl/corrupt.jar').exists())
        self.assertEqual(list((home / 'libraries/org/lwjgl').glob('.download-*')), [])

        with self.assertRaisesRegex(ValueError, 'invalid library path'):
            stack.ensure_library(home, {'path': '../escape.jar', 'url': f'http://127.0.0.1:{port}/escape.jar'})
        with self.assertRaisesRegex(ValueError, 'unsupported library URL'):
            stack.ensure_library(home, {'path': 'org/lwjgl/local.jar', 'url': 'file:///etc/passwd'})

    def test_start_minecraft_launches_with_game_dir_as_cwd(self):
        fake_home = self.home / 'Library/Application Support/minecraft'
        with patch.object(stack.subprocess, 'run', return_value=subprocess.CompletedProcess([], 1)), \
             patch.object(stack.Path, 'home', return_value=self.home), \
             patch.object(stack, 'LOGS', self.home / 'logs'), \
             patch.object(stack, 'minecraft_command', return_value=['java']), \
             patch.object(stack, 'detached') as detached:
            self.assertEqual(stack.start_minecraft({'repository': self.home / 'repo', 'player': 'Tester'}, {}), '')
        detached.assert_called_once()
        self.assertEqual(detached.call_args.kwargs.get('cwd'), fake_home)


if __name__ == '__main__':
    unittest.main()
