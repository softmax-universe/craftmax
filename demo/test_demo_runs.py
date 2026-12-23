import contextlib
import importlib.util
import io
import json
import os
from pathlib import Path
import signal
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('demo_runs', Path(__file__).with_name('demo_runs.py'))
runs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runs)

# Holds a port like a server; on SIGTERM it "saves the world" before exiting.
LISTENER = '''
import signal, socket, sys, time
s = socket.socket(); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
s.bind(("127.0.0.1", int(sys.argv[1]))); s.listen()
def save(*_):
    time.sleep(.3); open(sys.argv[2], "a").write("saved\\n"); sys.exit(0)
signal.signal(signal.SIGTERM, save)
print("ready", flush=True)
while True: time.sleep(1)
'''


def free_ports(count):
    held = [socket.create_server(('127.0.0.1', 0)) for _ in range(count)]
    ports = [s.getsockname()[1] for s in held]
    for s in held:
        s.close()
    return ports


class ReclaimTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.parent = Path(tmp.name)
        self.run_dir = self.parent / 'run.old'
        self.state = self.run_dir / 'server'
        (self.state / 'fabric/world').mkdir(parents=True)
        (self.state / 'fabric/world/level.dat').write_text('world')
        (self.state / '.fabric-fixture').write_text('fixture')
        (self.state / 'rcon.secret').write_text('pw')
        names = ['MC_PORT', 'FABRIC_MC_PORT', 'RCON_PORT', 'ADAPTER_PORT', 'COMMAND_DECK_PORT', 'COGLET_DAEMON_PORT']
        self.ports = dict(zip(names, free_ports(6)))
        env = patch.dict(os.environ, {key: str(port) for key, port in self.ports.items()})
        env.start()
        self.addCleanup(env.stop)
        (self.state / 'ports.json').write_text(json.dumps({key: self.ports[key] for key in names[:4]}))

    def listener(self, name, port):
        child = subprocess.Popen([sys.executable, '-c', LISTENER, str(port), str(self.run_dir / f'{name}.saved')],
                                 stdout=subprocess.PIPE, text=True, start_new_session=True)
        self.addCleanup(child.stdout.close)
        self.addCleanup(child.wait)
        self.addCleanup(child.kill)
        self.assertEqual(child.stdout.readline(), 'ready\n')
        return child

    def leftovers(self, launcher='dead'):
        """The state a SIGKILLed launcher leaves: live detached children and their records."""
        children = {'fabric': self.listener('fabric', self.ports['FABRIC_MC_PORT']),
                    'proxy': self.listener('proxy', self.ports['MC_PORT'])}
        for name, child in children.items():
            (self.state / f'{name}.pid').write_text(json.dumps(
                {'pid': child.pid, 'identity': runs.fixture.identity(child.pid)}))
        for name, port in (('daemon', self.ports['COGLET_DAEMON_PORT']), ('deck', self.ports['COMMAND_DECK_PORT'])):
            children[name] = self.listener(name, port)
            runs.record(self.run_dir, name, children[name].pid, port)
        if launcher:
            owner = subprocess.Popen(['sleep', '60'])
            self.addCleanup(owner.wait)
            self.addCleanup(owner.kill)
            runs.record(self.run_dir, 'launcher', owner.pid)
            if launcher == 'dead':
                owner.kill()
                owner.wait()
        return children

    def assert_untouched(self, children, message):
        with self.assertRaisesRegex(runs.Refused, message):
            runs.reclaim(self.parent)
        self.assertTrue(all(child.poll() is None for child in children.values()))

    def reclaim(self):
        with contextlib.redirect_stdout(io.StringIO()):
            runs.reclaim(self.parent)

    def test_killed_launcher_leftovers_stop_gracefully_and_keep_the_world(self):
        children = self.leftovers()
        with patch.object(runs, 'players_online', return_value=0):
            self.reclaim()
        for name, child in children.items():
            self.assertEqual(child.wait(timeout=5), 0, name)
            self.assertEqual((self.run_dir / f'{name}.saved').read_text(), 'saved\n')
        self.assertEqual((self.state / 'fabric/world/level.dat').read_text(), 'world')
        self.reclaim()  # nothing left: a later launch is unaffected

    def test_live_launcher_is_never_stopped(self):
        children = self.leftovers(launcher='alive')
        with patch.object(runs, 'players_online', return_value=0):
            self.assert_untouched(children, 'already running')

    def test_someone_playing_or_unknown_is_never_stopped(self):
        children = self.leftovers()
        with patch.object(runs, 'players_online', return_value=1):
            self.assert_untouched(children, 'still playing')
        with patch.object(runs, 'players_online', return_value=None):
            self.assert_untouched(children, 'does not answer')

    def test_run_without_launcher_record_is_reported_not_stopped(self):
        self.assert_untouched(self.leftovers(launcher=None), 'did not record its launcher.*fabric-server.sh down')

    def test_other_ports_leave_the_old_run_alone(self):
        children = self.leftovers()
        other = dict(zip(self.ports, free_ports(6)))
        with patch.dict(os.environ, {key: str(port) for key, port in other.items()}):
            self.reclaim()
        self.assertTrue(all(child.poll() is None for child in children.values()))

    def test_unrecorded_program_on_a_port_is_named_and_left_running(self):
        stranger = self.listener('stranger', self.ports['ADAPTER_PORT'])
        self.assert_untouched({'stranger': stranger}, f"port {self.ports['ADAPTER_PORT']} .* did not start")

    def test_recycled_pids_are_not_ours(self):
        stranger = self.listener('stranger', self.ports['MC_PORT'])
        (self.state / 'fabric.pid').write_text(json.dumps({'pid': stranger.pid, 'identity': 'old'}))
        (self.run_dir / 'daemon.owner').write_text(json.dumps(
            {'pid': stranger.pid, 'born': 'old', 'port': self.ports['COGLET_DAEMON_PORT']}))
        self.assert_untouched({'stranger': stranger}, 'did not start')

    def test_run_in_transition_is_refused(self):
        with (self.state / '.fixture.lock').open('a') as lock:
            runs.fcntl.flock(lock, runs.fcntl.LOCK_EX)
            self.assert_untouched({}, 'starting or stopping')

    def test_slow_save_is_not_killed(self):
        child = self.listener('fabric', self.ports['FABRIC_MC_PORT'])
        os.kill(child.pid, signal.SIGSTOP)
        with patch.object(runs, 'STOP_SECONDS', .2), self.assertRaisesRegex(runs.Refused, 'still shutting down'):
            runs.stop('fabric', child.pid, lambda: child.poll() is None)
        os.kill(child.pid, signal.SIGCONT)
        self.assertEqual(child.wait(timeout=5), 0, 'the save still completes')

    def test_player_count_over_rcon(self):
        def serve(answer, server):
            conn, _ = server.accept()
            with conn, conn.makefile('rb') as stream:
                for text in ('', answer):
                    size = struct.unpack('<i', stream.read(4))[0]
                    request = stream.read(size)
                    body = request[:4] + struct.pack('<i', 0) + text.encode() + b'\0\0'
                    conn.sendall(struct.pack('<i', len(body)) + body)

        for answer, expected in (('There are 2 of a max of 20 players online: A, B', 2),
                                 ('There are 0 of a max of 20 players online: ', 0), ('nonsense', None)):
            with socket.create_server(('127.0.0.1', self.ports['RCON_PORT'])) as server:
                thread = threading.Thread(target=serve, args=(answer, server))
                thread.start()
                self.assertEqual(runs.players_online(self.run_dir), expected)
                thread.join()
        self.assertIsNone(runs.players_online(self.run_dir), 'no answer is unknown, not empty')


if __name__ == '__main__':
    unittest.main()
