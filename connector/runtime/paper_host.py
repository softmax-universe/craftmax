"""Disposable actual AIDE/Paper host. No synthetic endpoint or invented receipt."""
import asyncio
import json
import os
import signal
import sqlite3
from pathlib import Path
import sys
import tempfile
import time

from aide_session import Session
from aide_shim import Binding

HERE = Path(__file__).resolve().parent
C = 'coglet:' + '1' * 64
S = 'surface:' + '2' * 64
SCOPE = {'scope': 'workspace', 'coworld': None, 'league': None}

async def main():
    task = asyncio.current_task()
    assert task is not None
    asyncio.get_running_loop().add_signal_handler(signal.SIGTERM, task.cancel)
    endpoint = json.loads(sys.stdin.readline())
    with tempfile.TemporaryDirectory(prefix='shim-paper-', dir=os.environ['TMPDIR']) as tmp:
        root = Path(tmp)
        config = dict(surface=S, runtime_uid=os.getuid(), runtime_pid=os.getpid(),
                      servers=[endpoint['server']], grant_us=60_000_000,
                      bindings=[dict(coglet=C, body=endpoint['body'],
                                     operations=['mc.dig', 'mc.place', 'mc.stop'],
                                     events=['body.appeared', 'body.gone'])])
        path = root / 'config.json'
        path.write_text(json.dumps(config));path.chmod(0o600)
        command = [sys.executable, str(HERE/'binding.py'), '--config', str(path), '--state', tmp]
        provision = await asyncio.create_subprocess_exec(*command, '--provision')
        if await provision.wait():
            raise RuntimeError('provision failed')
        backend = await asyncio.create_subprocess_exec('node', str(HERE/'aide_fixture.mjs'),
                    os.environ['AIDE_SHIM_HARNESS'], '1', str(HERE/'paper_echo.mjs'),
                    stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE)
        assert backend.stdin is not None and backend.stdout is not None
        peer = None
        session = None
        try:
            ready = json.loads(await asyncio.wait_for(backend.stdout.readline(), 35))
            if ready != {'fixture': 'ready'}:
                raise RuntimeError('backend not ready')
            peer = await asyncio.create_subprocess_exec(*command)
            end = time.monotonic()+5
            while not (root/'runtime.sock').exists():
                if time.monotonic()>end or peer.returncode is not None:
                    raise RuntimeError('binding not listening')
                await asyncio.sleep(.01)
            session = Session(Binding(C, 'bench', SCOPE), S, aide_writer=backend.stdin,
                              peer_uid=os.getuid(), peer_pid=peer.pid)
            await session.start(str(root/'runtime.sock'))
            if session.epoch != 1:
                raise RuntimeError('fresh fixture requires epoch 1')
            while True:
                raw = await asyncio.wait_for(backend.stdout.readline(), 35)
                if not raw:
                    raise RuntimeError('backend EOF')
                message = json.loads(raw)
                if message.get('method') == 'surface.act':
                    reply = await session.act(message, authenticated_agent='bench')
                    await session.write_aide(reply)
                elif message.get('fixture') == 'complete':
                    if await asyncio.wait_for(backend.wait(), 5):
                        raise RuntimeError('backend failed')
                    from coglet_surface.codec import decode_profile
                    with sqlite3.connect(f'file:{root}/receipts.sqlite?mode=ro', uri=True) as db:
                        rows = db.execute('SELECT coglet,id,outcome FROM actions ORDER BY rowid').fetchall()
                    stored = [decode_profile(row[2]) for row in rows]
                    if [row[0] for row in rows] != [C, C] or stored != message['result']['results']:
                        raise RuntimeError('SDK durable outcomes differ from AIDE replies')
                    message['durable_outcomes'] = stored
                    print(json.dumps(message), flush=True)
                    break
        finally:
            if session:
                await session.close()
            backend.stdin.close()
            if backend.returncode is None:
                backend.terminate()
                await asyncio.wait_for(backend.wait(), 5)
            if peer and peer.returncode is None:
                peer.terminate()
                await asyncio.wait_for(peer.wait(), 5)

if __name__ == '__main__':
    asyncio.run(main())
