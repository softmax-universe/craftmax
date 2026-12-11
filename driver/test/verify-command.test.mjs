import test from 'node:test';
import assert from 'node:assert/strict';
import {command} from '../../demo/verify-command.mjs';
const run=(source,options={})=>command(process.execPath,['-e',source],process.env,{capture:true,...options});
test('verifier command collects success and rejects failed spawn/exit',async()=>{
  assert.equal(await run('console.log("ok")'),'ok');
  await assert.rejects(run('process.exit(7)'),/exited 7/);
  await assert.rejects(command('/nonexistent-verifier-command',[],process.env,{capture:true}),/ENOENT/);
});
for(const [name,handler] of [['clean exit','()=>process.exit(0)'],['ignored termination','()=>{}']]) {
  test(`verifier command timeout rejects ${name} and escalates within bounded grace`,{timeout:6000},async()=>{
    const start=Date.now();
    await assert.rejects(run(`process.on('SIGTERM',${handler});setInterval(()=>{},100)`,{timeout:1000,grace:100}),/timed out after 1000ms/);
    assert(Date.now()-start<5000);
  });
}

import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
for(const capture of [true,false]) test(`deadline terminates owned descendant with capture=${capture}`,{timeout:7000},async t=>{
  const dir=mkdtempSync(join(tmpdir(),'verify-command-tree-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const pidFile=join(dir,'child.pid');
  const child=`require('node:fs').writeFileSync(${JSON.stringify(pidFile)},String(process.pid));process.on('SIGTERM',()=>{});setInterval(()=>{},100);`;
  // Captured case exits the immediate parent; inherited pipe handles must not
  // prevent deadline settlement or let its still-owned descendant escape.
  const source=`require('node:child_process').spawn(process.execPath,['-e',${JSON.stringify(child)}],{stdio:'inherit'});${capture?'setTimeout(()=>process.exit(0),250);':"process.on('SIGTERM',()=>process.exit(0));setInterval(()=>{},100);"}`;
  const start=Date.now();
  await assert.rejects(command(process.execPath,['-e',source],process.env,{capture,timeout:1200,grace:100}),/timed out/);
  assert(Date.now()-start<4000);
  const pid=Number(readFileSync(pidFile,'utf8'));
  const running=()=>{try{process.kill(pid,0);return !/^.*\) Z /.test(readFileSync(`/proc/${pid}/stat`,'utf8'));}catch(e){if(['ESRCH','ENOENT'].includes(e.code))return false;throw e;}};
  t.after(()=>{if(running())process.kill(pid,'SIGKILL');});
  for(let i=0;i<40 && running();i++)await sleep(25);
  assert.equal(running(),false,'owned descendant must not remain executing');
});
