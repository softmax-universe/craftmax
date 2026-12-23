#!/usr/bin/env python3
"""Custody of scripts/demo-coglet.sh runs, so a launch can clear up after a dead one.

  demo_runs.py record RUN NAME PID [PORT]   remember a process this run started
  demo_runs.py reclaim PARENT               stop leftovers holding the ports this launch needs

Each launch gets a fresh RUN directory, so `fabric-server.sh down` cannot see an
earlier run whose launcher was killed. Reclaim stops only processes recorded by
such a run, only when that run's launcher is provably gone and nobody is playing,
and never escalates past SIGTERM: Minecraft saves the world on SIGTERM. World and
run directories are kept.
"""
import contextlib
import fcntl
import importlib.util
import json
import os
from pathlib import Path
import re
import signal
import socket
import struct
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('fabric_server', HERE / 'fabric-server.py')
assert spec is not None and spec.loader is not None
fixture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture)

# Stop order: UI, companion, owner proxy, then the server that saves the world.
OWNED = ('deck', 'daemon', 'proxy', 'fabric')
STOP_SECONDS = 60


class Refused(RuntimeError):
    """A leftover that must not be stopped automatically."""


def born(pid):
    """Process birth time. Unlike argv it survives the fork-to-exec window."""
    result = subprocess.run(['ps', '-p', str(pid), '-o', 'lstart='], capture_output=True, text=True,
                            check=False, env={**os.environ, 'TZ': 'UTC', 'LC_ALL': 'C'})
    return result.stdout.strip()


def record(run, name, pid, port=None):
    started = born(pid)
    if not started:
        raise RuntimeError(f'{name} process {pid} is not running')
    path = Path(run) / f'{name}.owner'
    path.write_text(json.dumps({'pid': pid, 'born': started, 'port': port}))


def running(pid):
    try:
        return fixture.alive(pid)
    except PermissionError:
        return False  # reused by another user's process


def recorded(run, name):
    """(pid, port) while the exact recorded process is alive, else None."""
    path = run / f'{name}.owner'
    if not path.is_file():
        return None
    entry = json.loads(path.read_text())
    return (entry['pid'], entry['port']) if born(entry['pid']) == entry['born'] and running(entry['pid']) else None


def server_process(run, name):
    """Live Fabric/ViaProxy PID, matched on birth and command by the fixture's own custody check."""
    fixture.STATE = run / 'server'
    try:
        return fixture.process(name)
    except (RuntimeError, PermissionError, subprocess.CalledProcessError):
        return None  # the PID now belongs to something else: not ours to touch


def server_ports(run):
    path = run / 'server/ports.json'
    return json.loads(path.read_text()) if path.is_file() else {}


def players_online(run):
    """Number of connected players, or None when the server does not answer."""
    def packet(kind, text):
        body = struct.pack('<ii', 7, kind) + text.encode() + b'\0\0'
        return struct.pack('<i', len(body)) + body

    def reply(stream):
        size = struct.unpack('<i', stream.read(4))[0]
        body = stream.read(size)
        return struct.unpack('<i', body[:4])[0], body[8:-2].decode(errors='replace')

    try:
        password = (run / 'server/rcon.secret').read_text()
        with socket.create_connection(('127.0.0.1', server_ports(run)['RCON_PORT']), timeout=5) as conn, \
             conn.makefile('rb') as stream:
            conn.sendall(packet(3, password))
            if reply(stream)[0] != 7:
                return None
            conn.sendall(packet(2, 'list'))
            match = re.search(r'There are (\d+)', reply(stream)[1])
            return int(match.group(1)) if match else None
    except (OSError, KeyError, struct.error):
        return None


def stop(name, pid, still_owned):
    # still_owned() is rechecked right before the signal, so a reused PID is never signalled.
    if still_owned():
        with contextlib.suppress(ProcessLookupError):
            os.kill(pid, signal.SIGTERM)
    deadline = time.monotonic() + STOP_SECONDS
    while still_owned():
        if time.monotonic() > deadline:
            raise Refused(f'the earlier {name} process (PID {pid}) is still shutting down; try again in a minute')
        time.sleep(.1)


def reclaim_run(run, wanted):
    owned = {name: recorded(run, name) for name in ('deck', 'daemon')}
    servers = {name: server_process(run, name) for name in ('proxy', 'fabric')}
    held = {entry[1] for entry in owned.values() if entry}
    if any(servers.values()):
        held |= set(server_ports(run).values())
    if not held & wanted:
        return False
    manual = f'CRAFTMAX_STATE="{run}/server" demo/fabric-server.sh down'
    if not (run / 'launcher.owner').is_file():
        raise Refused(f'an earlier CraftMax server is still running from {run}, and that run did not record '
                      f'its launcher. If you are done with it, stop it with: {manual}')
    launcher = recorded(run, 'launcher')
    if launcher:
        raise Refused(f'CraftMax is already running (PID {launcher[0]}). Quit it before starting another')
    if servers['fabric']:
        players = players_online(run)
        if players is None:
            raise Refused(f'an earlier CraftMax server is still running but does not answer, so CraftMax cannot '
                          f'tell whether someone is playing. If nobody is, stop it with: {manual}')
        if players:
            raise Refused('someone is still playing in a world left over from an earlier CraftMax run. '
                          'Leave that world, then start CraftMax again')
    print(f'Stopping servers left running by an earlier CraftMax run; its world stays in {run}/server/fabric/world')
    for name in OWNED:
        if name in owned:
            entry = owned[name]
            if entry:
                stop(name, entry[0], lambda name=name: recorded(run, name))
        elif servers[name]:
            stop(name, servers[name], lambda name=name: server_process(run, name))
            (run / f'server/{name}.pid').unlink(missing_ok=True)
    return True


def wanted_ports():
    return {*fixture.ports().values(), int(os.environ.get('COMMAND_DECK_PORT') or 25800),
            int(os.environ.get('COGLET_DAEMON_PORT') or 25801)}


def reclaim(parent):
    wanted = wanted_ports()
    for run in sorted(Path(parent).glob('run.*')):
        if not (run / 'server/.fabric-fixture').is_file():
            continue
        # The fixture lock is held for the whole of up/down: never act on a run in transition.
        with (run / 'server/.fixture.lock').open('a') as lock:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                if set(server_ports(run).values()) & wanted:
                    raise Refused(f'another CraftMax run is starting or stopping ({run}); try again in a minute') from None
                continue
            reclaim_run(run, wanted)
    busy = sorted(port for port in wanted if fixture.listening(port))
    if busy:
        raise Refused(f'port {", ".join(map(str, busy))} on 127.0.0.1 is used by a program CraftMax did not start. '
                      'Close that program, or start with --isolated to use free ports')


def main(args):
    if len(args) in (4, 5) and args[0] == 'record':
        record(args[1], args[2], int(args[3]), int(args[4]) if len(args) == 5 else None)
    elif len(args) == 2 and args[0] == 'reclaim':
        reclaim(args[1])
    else:
        raise RuntimeError('usage: demo_runs.py record RUN NAME PID [PORT] | reclaim PARENT')


if __name__ == '__main__':
    try:
        main(sys.argv[1:])
    except (RuntimeError, OSError, ValueError, KeyError) as error:
        print(f'CraftMax could not start: {error}.', file=sys.stderr)
        sys.exit(1)
