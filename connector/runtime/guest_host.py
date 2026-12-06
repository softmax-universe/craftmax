"""Disposable shim-free Paper supervisor: actual coglet-runtime owns the socket."""
import asyncio
import json
import os
from pathlib import Path
import signal
import sqlite3
import subprocess
import sys
import tempfile
import time

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE/'vendor'))
C = 'coglet:' + '1' * 64
S = 'surface:' + '2' * 64

async def line(process, timeout=35):
    raw = await asyncio.wait_for(process.stdout.readline(), timeout)
    if not raw:
        raise RuntimeError('fixture child EOF')
    return json.loads(raw)

async def main():
    task = asyncio.current_task()
    assert task is not None
    asyncio.get_running_loop().add_signal_handler(signal.SIGTERM, task.cancel)
    coglet = HERE.parents[2]/'coglet'
    revision = subprocess.check_output(['git','-C',str(coglet),'rev-parse','HEAD'],text=True).strip()
    if (revision != '5d15d6c7859727530f8327a4333ed0cd7e8df955'
            or subprocess.check_output(['git','-C',str(coglet),'status','--porcelain','--untracked-files=no'],text=True).strip()):
        raise RuntimeError('clean pinned coglet checkout required; SDK pin remains unchanged')
    endpoint = json.loads(sys.stdin.readline())
    with tempfile.TemporaryDirectory(prefix='guest-paper-', dir=os.environ['TMPDIR']) as tmp:
        root = Path(tmp)
        guest = await asyncio.create_subprocess_exec(str(HERE/'guest-fixture/target/debug/craftmax-real-guest-fixture'),
                    str(root/'runtime.sock'), str(root/'guest.wal'),
                    stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, limit=8_388_608)
        assert guest.stdin is not None
        peer = None
        try:
            ready = await line(guest)
            if ready.get('fixture') != 'ready' or ready['pid'] != guest.pid or ready['uid'] != os.getuid():
                raise RuntimeError('wrong guest process identity')
            config = dict(surface=S, runtime_uid=os.getuid(), runtime_pid=guest.pid,
                          servers=[endpoint['server']], grant_us=60_000_000,
                          bindings=[dict(coglet=C, body=endpoint['body'],
                                         operations=['mc.dig', 'mc.place'], events=[])])
            path = root/'config.json'
            path.write_text(json.dumps(config));path.chmod(0o600)
            command = [sys.executable, str(HERE/'binding.py'), '--config', str(path), '--state', tmp]
            provision = await asyncio.create_subprocess_exec(*command, '--provision')
            if await provision.wait():
                raise RuntimeError('provision failed')
            peer = await asyncio.create_subprocess_exec(*command)
            guest.stdin.write((json.dumps({'peer_pid':peer.pid})+'\n').encode())
            await guest.stdin.drain()
            bound = await line(guest)
            if bound != {'fixture':'bound', 'epoch':1}:
                raise RuntimeError(f'not bound: {bound}')
            # Observe the actual endpoint's authenticated appearance before waking guest.
            end = time.monotonic()+10
            while True:
                audits = list(root.glob('*.jsonl'))
                found = False
                for audit in audits:
                    for raw in audit.read_text().splitlines():
                        row = json.loads(raw)
                        msg = row.get('message', {})
                        if row.get('direction') == 'to_runtime' and msg.get('method') == 'body.appeared' and msg.get('params', {}).get('body') == endpoint['body']:
                            found = True
                if found:
                    break
                if time.monotonic() > end or peer.returncode is not None:
                    raise RuntimeError('actual helper route not observed')
                await asyncio.sleep(.01)
            guest.stdin.write(b'{"run":true}\n');await guest.stdin.drain()
            complete = await line(guest)
            if complete.get('fixture') != 'complete' or await asyncio.wait_for(guest.wait(), 5):
                raise RuntimeError('guest failed')
            from coglet_surface.codec import decode_profile
            with sqlite3.connect(f'file:{root}/receipts.sqlite?mode=ro', uri=True) as db:
                rows = db.execute('SELECT coglet,id,outcome FROM actions ORDER BY rowid').fetchall()
            stored = [decode_profile(row[2]) for row in rows]
            if [row[0] for row in rows] != [C,C] or stored != complete['outcomes']:
                raise RuntimeError('SDK durable outcomes differ from runtime outcomes')
            print(json.dumps({'fixture':'complete','result':{'results':complete['outcomes']},
                              'durable_outcomes':stored,'runtime':complete,'guest':ready}),flush=True)
        finally:
            if guest.stdin:
                guest.stdin.close()
            for child in [guest,peer]:
                if child and child.returncode is None:
                    child.terminate()
                    try:
                        await asyncio.wait_for(child.wait(),5)
                    except asyncio.TimeoutError:
                        child.kill();await child.wait()

if __name__ == '__main__':
    asyncio.run(main())
