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
