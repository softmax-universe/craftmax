"""Actual Paper-origin kill observer; no local kill until Session revokes authority."""
import asyncio
import json
import os
from pathlib import Path
import signal
import sys
import tempfile
import time
from aide_session import Session
from aide_shim import Binding

HERE=Path(__file__).resolve().parent
C='coglet:'+'1'*64
S='surface:'+'2'*64

def clock():
    return time.monotonic_ns()//1000

def group(pgid):
    rows=[]
    for path in Path('/proc').glob('[0-9]*/stat'):
        try:
            raw=path.read_text(); fields=raw[raw.rindex(')')+2:].split()
            if int(fields[2])==pgid and fields[0]!='Z':
                rows.append({'pid':int(path.parent.name),'state':fields[0]})
        except (FileNotFoundError,ProcessLookupError,PermissionError):
            pass
    return rows

class ObservedSession(Session):
    def stop(self,reason,control=None):
        if not self.revoked:
            self.fenced_at_us=clock()
            self.stop_control=control
        super().stop(reason,control)

async def main():
    task=asyncio.current_task()
    assert task is not None
    asyncio.get_running_loop().add_signal_handler(signal.SIGTERM,task.cancel)
    endpoint=json.loads(sys.stdin.readline())
    with tempfile.TemporaryDirectory(prefix='kill-paper-',dir=os.environ['TMPDIR']) as tmp:
        root=Path(tmp)
        config=dict(surface=S,runtime_uid=os.getuid(),runtime_pid=os.getpid(),
                    servers=[endpoint['server']],grant_us=60_000_000,
                    bindings=[dict(coglet=C,body=endpoint['body'],operations=['mc.stop'],events=['body.appeared'])])
        path=root/'config.json';path.write_text(json.dumps(config));path.chmod(0o600)
        command=[sys.executable,str(HERE/'binding.py'),'--config',str(path),'--state',tmp]
        provision=await asyncio.create_subprocess_exec(*command,'--provision')
        if await provision.wait():raise RuntimeError('provision failed')
        backend=await asyncio.create_subprocess_exec('node',str(HERE/'aide_fixture.mjs'),os.environ['AIDE_SHIM_HARNESS'],'1',str(HERE/'kill_echo.mjs'),'kill-observe',stdin=asyncio.subprocess.PIPE,stdout=asyncio.subprocess.PIPE)
        assert backend.stdin is not None and backend.stdout is not None
        peer=None; session=None; actions=None
        try:
            ready=json.loads(await asyncio.wait_for(backend.stdout.readline(),35))
            if ready.get('fixture')!='ready':raise RuntimeError('backend not ready')
            pgid=ready['backend_pid']
            peer=await asyncio.create_subprocess_exec(*command)
            end=time.monotonic()+5
            while not (root/'runtime.sock').exists():
                if time.monotonic()>end or peer.returncode is not None:raise RuntimeError('binding not listening')
                await asyncio.sleep(.01)
            session=ObservedSession(Binding(C,'bench',{'scope':'workspace','coworld':None,'league':None}),S,aide_writer=backend.stdin,peer_uid=os.getuid(),peer_pid=peer.pid)
            await session.start(str(root/'runtime.sock'))
            successful=[]
            async def serve_actions():
                while True:
                    raw=await backend.stdout.readline()
                    if not raw:raise RuntimeError('backend EOF before kill')
                    request=json.loads(raw)
                    if request.get('method')!='surface.act':raise RuntimeError('unexpected backend message')
                    reply=await session.act(request,authenticated_agent='bench')
                    await session.write_aide(reply)
                    successful.append(reply)
                    if len(successful)==1:
                        live=group(pgid)
                        if len(live)<3:raise RuntimeError('actual backend/bubblewrap/policy not observed')
                        print(json.dumps({'fixture':'active','at_us':clock(),'processes':live}),flush=True)
            actions=asyncio.create_task(serve_actions())
            end=time.monotonic()+15
            while not session.stopped:
                if actions.done():await actions
                if time.monotonic()>end:raise RuntimeError('adapter kill never revoked session')
                await asyncio.sleep(.001)
            control=session.stop_control
            if not control or control['type'] not in {'kill','grants'}:raise RuntimeError('not adapter-driven surface control')
            actions.cancel();await asyncio.gather(actions,return_exceptions=True)
            backend.stdin.close()
            if await asyncio.wait_for(backend.wait(),2):raise RuntimeError('backend teardown failed')
            live=group(pgid)
            if live:raise RuntimeError(f'policy process group still live: {live}')
            reaped_at=clock()
            audit=[json.loads(row) for row in (root/'endpoint-audit.jsonl').read_text().splitlines()]
            print(json.dumps({'fixture':'killed','fenced_at_us':session.fenced_at_us,'reaped_at_us':reaped_at,
                              'control':control,'live_after':live,'successful':successful,'endpoint_audit':audit}),flush=True)
        finally:
            if actions:actions.cancel();await asyncio.gather(actions,return_exceptions=True)
            if session:await session.close()
            backend.stdin.close()
            for child in [backend,peer]:
                if child and child.returncode is None:
                    child.terminate()
                    try:await asyncio.wait_for(child.wait(),5)
                    except asyncio.TimeoutError:child.kill();await child.wait()

if __name__=='__main__':asyncio.run(main())
