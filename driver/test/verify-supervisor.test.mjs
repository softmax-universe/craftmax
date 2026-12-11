import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,existsSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {supervise} from '../../demo/verify-supervisor.mjs';
for(const stage of ['Deck startup','observation']) for(const interrupted of [false,true]) {
 test(`supervisor reaps stalled ${stage} and attempts fixture shutdown on ${interrupted?'interrupt':'deadline'}`,{timeout:4000},async t=>{
  const dir=mkdtempSync(join(tmpdir(),'verify-supervisor-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const ready=join(dir,'ready'),down=join(dir,'down');
  const source=`require('node:fs').writeFileSync(${JSON.stringify(ready)},'${stage}');process.on('SIGTERM',()=>{});setInterval(()=>{},100);`;
  const shutdown=`require('node:fs').writeFileSync(${JSON.stringify(down)},'stopped');`;
  const abort=new AbortController();let timer;
  if(interrupted)timer=setTimeout(()=>abort.abort(Error('verification interrupted')),200);
  t.after(()=>clearTimeout(timer));const start=Date.now();
  await assert.rejects(supervise({worker:{file:process.execPath,args:['-e',source]},
   shutdown:{file:process.execPath,args:['-e',shutdown]},env:process.env,
   signal:abort.signal,timeout:interrupted?10000:200,grace:50}),interrupted?/interrupted/:/timed out/);
  assert(existsSync(ready));assert(existsSync(down));assert(Date.now()-start<2000);
 });
}
test('supervisor stops fixture after worker failure and refuses failed shutdown',async()=>{
 await assert.rejects(supervise({worker:{file:process.execPath,args:['-e','process.exit(7)']},
  shutdown:{file:process.execPath,args:['-e','process.exit(8)']},env:process.env}),/supervised verifier teardown failed/);
});

import {readFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
for(const code of [0,7]) test(`supervisor reaps surviving descendant after worker exit ${code}`,{timeout:4000},async t=>{
 const dir=mkdtempSync(join(tmpdir(),'verify-exited-worker-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const pidFile=join(dir,'child.pid'),down=join(dir,'down');
 const child=`process.on('SIGTERM',()=>{});require('node:fs').writeFileSync(${JSON.stringify(pidFile)},String(process.pid));setInterval(()=>{},100);`;
 const source=`require('node:child_process').spawn(process.execPath,['-e',${JSON.stringify(child)}],{stdio:'ignore'});setInterval(()=>{if(require('node:fs').existsSync(${JSON.stringify(pidFile)}))process.exit(${code});},5);`;
 const running=pid=>{try{process.kill(pid,0);return !/^.*\) Z /.test(readFileSync(`/proc/${pid}/stat`,'utf8'));}catch(e){if(['ESRCH','ENOENT'].includes(e.code))return false;throw e;}};
 t.after(()=>{if(existsSync(pidFile)){const pid=Number(readFileSync(pidFile,'utf8'));if(running(pid))process.kill(pid,'SIGKILL');}});
 const result=supervise({worker:{file:process.execPath,args:['-e',source]},shutdown:{file:process.execPath,args:['-e',`require('node:fs').writeFileSync(${JSON.stringify(down)},'stopped');`]},env:process.env,timeout:1000,grace:50});
 if(code)await assert.rejects(result,/exited 7/);else await result;
 assert(existsSync(down),'fixture shutdown must still run');
 const pid=Number(readFileSync(pidFile,'utf8'));for(let i=0;i<20&&running(pid);i++)await sleep(10);
 assert.equal(running(pid),false,'exited worker descendant must not remain executing');
});
