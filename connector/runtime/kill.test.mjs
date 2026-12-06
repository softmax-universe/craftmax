// Heavy real AIDE/Paper safety acceptance; deliberately outside PR smoke.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createInterface} from 'node:readline';
import {readFileSync,writeFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import {fixture} from '../../driver/conformance/fixture.mjs';
import {endpointConfig} from '../../driver/src/client.mjs';
const clock=()=>Number(process.hrtime.bigint()/1000n);
test('T-CONN-shim adapter kill fences active AIDE and reaps policy within 1 second',{timeout:90000},async t=>{
 const f=await fixture(t);
 f.c.close();await f.c.whenClosed();
 const p=spawn('.runtime-venv/bin/python',['connector/runtime/kill_host.py'],{stdio:['pipe','pipe','pipe']});
 let errors='';p.stderr.on('data',c=>errors+=c);
 const exited=new Promise((resolve,reject)=>{p.on('error',reject);p.on('exit',resolve);});
 t.after(async()=>{
  if(p.exitCode===null&&p.signalCode===null){p.kill('SIGTERM');await Promise.race([exited,sleep(6000)]);if(p.exitCode===null&&p.signalCode===null)p.kill('SIGKILL');}
 });
 const lines=createInterface({input:p.stdout})[Symbol.asyncIterator]();
 const next=async()=>{const v=await lines.next();assert.equal(v.done,false,errors);return JSON.parse(v.value);};
 p.stdin.end(JSON.stringify({body:f.body,server:{id:'paper',...endpointConfig()}})+'\n');
 const active=await next();assert.equal(active.fixture,'active');assert.ok(active.processes.length>=3);
 const start_us=clock();
 const response=await f.r.run(`helper kill ${f.body}`);
 assert.match(response,/helper: killed/);
 const acknowledged_us=clock();
 const killed=await next();assert.equal(killed.fixture,'killed');
 assert.equal(await exited,0,errors);
 const fence_us=killed.fenced_at_us-start_us,reap_us=killed.reaped_at_us-start_us;
 assert.ok(fence_us>=0&&fence_us<=1_000_000,`fence ${fence_us}us`);
 assert.ok(reap_us>=fence_us&&reap_us<=1_000_000,`reap ${reap_us}us`);
 assert.deepEqual(killed.live_after,[]);
 const wire=killed.endpoint_audit.filter(r=>r.type==='wire');
 const gone=wire.findIndex(r=>r.direction==='to_runtime'&&r.message.method==='body.gone'&&r.message.params.body===f.body&&r.message.params.data.reason==='killed');
 assert.ok(gone>=0,'actual authenticated adapter kill notification required');
 assert.equal(wire.slice(gone+1).filter(r=>r.direction==='to_adapter').length,0);
 assert.ok(killed.successful.length>=1,'policy must have succeeded before kill');
 const audit=()=>readFileSync(`${process.env.CRAFTMAX_STATE}/paper/plugins/CraftmaxAdapter/actions.jsonl`,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse).filter(r=>r.helper===f.body&&r.op==='mc.stop');
 const before=audit();assert.ok(before.some(r=>r.result.status==='done'));
 await sleep(1100);
 assert.deepEqual(audit(),before,'no delayed policy action after kill/reap');
 const paths=['connector/runtime/kill.test.mjs','connector/runtime/kill_host.py','connector/runtime/kill_echo.mjs','connector/runtime/aide_fixture.mjs','connector/runtime/binding.py','connector/runtime/aide_session.py','connector/runtime/aide_shim.py','connector/runtime/endpoint.mjs','adapter/build/libs/craftmax-adapter.jar'];
 const hashes=Object.fromEntries(paths.map(p=>[p,createHash('sha256').update(readFileSync(p)).digest('hex')]));
 const capture={hashes,start_us,acknowledged_us,fence_us,reap_us,response,active,killed,adapter_actions:before,observation_window_ms:1100};
 if(process.env.AIDE_KILL_CAPTURE)writeFileSync(process.env.AIDE_KILL_CAPTURE,JSON.stringify(capture,null,2)+'\n');
 console.log(JSON.stringify({fixture:'aide-paper-kill',fence_us,reap_us,postKillWrites:0,livePolicies:0}));
});
