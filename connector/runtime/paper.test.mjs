// Heavy disposable Paper acceptance: never added to PR smoke.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fixture} from '../../driver/conformance/fixture.mjs';
import {setBlock,handViews,blockViews} from '../../driver/conformance/blocks-fixture.mjs';
import {endpointConfig} from '../../driver/src/client.mjs';

const backend=process.env.AIDE_SHIM_BACKEND??'aide';
assert.ok(['aide','coglet-runtime'].includes(backend),'unknown fixture backend');
const guestMode=backend==='coglet-runtime';
const host=guestMode?'connector/runtime/guest_host.py':'connector/runtime/paper_host.py';
test(`T-CONN-shim real ${guestMode?'coglet-runtime guest':'AIDE'} moves one block through runtime and Connector`, {timeout:90000}, async t=>{
 const f=await fixture(t);
 await setBlock(f,{x:4,y:78,z:0},'minecraft:dirt');
 await setBlock(f,{x:4,y:78,z:2},'minecraft:air');
 await f.r.run(`item replace entity ${f.e.uuid} weapon.mainhand with minecraft:air`);
 await handViews(f,null);
 const audit=()=>readFileSync(`${process.env.CRAFTMAX_STATE}/paper/plugins/CraftmaxAdapter/actions.jsonl`,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
 const baseline=audit().length;
 f.c.close();await f.c.whenClosed();
 const p=spawn('.runtime-venv/bin/python',[host],{stdio:['pipe','pipe','pipe']});
 let output='',errors='';p.stdout.on('data',c=>output+=c);p.stderr.on('data',c=>errors+=c);
 t.after(async()=>{
  if(p.exitCode!==null||p.signalCode!==null)return;
  p.kill('SIGTERM');
  await Promise.race([new Promise(resolve=>p.once('exit',resolve)),new Promise(resolve=>setTimeout(resolve,6000).unref())]);
  if(p.exitCode===null&&p.signalCode===null)p.kill('SIGKILL');
 });
 p.stdin.end(JSON.stringify({body:f.body,server:{id:'paper',...endpointConfig()}})+'\n');
 const code=await new Promise((resolve,reject)=>{p.on('error',reject);p.on('exit',resolve);});
 assert.equal(code,0,errors);
 const complete=JSON.parse(output.trim());
 assert.equal(complete.fixture,'complete');
 assert.equal(complete.result.results.length,2);
 for(const r of complete.result.results)assert.equal(r.status,'succeeded');
 // No reconnect: independent owner and RCON views survive closing the helper wire.
 await blockViews(f,{x:4,y:78,z:0},'minecraft:air');
 await blockViews(f,{x:4,y:78,z:2},'minecraft:dirt');
 const changes=audit().slice(baseline).filter(r=>r.result?.status==='done'&&['mc.dig','mc.place'].includes(r.op));
 assert.deepEqual(changes.map(r=>r.op),['mc.dig','mc.place']);
 assert.equal(changes.length,2,JSON.stringify(changes));
 for(const [i,row] of changes.entries()){
  const r=complete.result.results[i];
  assert.equal(row.helper,f.body);
  assert.equal(r.correlation_id,r.id);
  assert.equal(r.result.source,'adapter');
  assert.equal(r.result.id,row.id);
  assert.deepEqual(r.result.result,row.result);
 }
 await handViews(f,null);
 const views={
  source:{rcon:await f.r.run('execute if block 4 78 0 minecraft:air'),ownerClient:f.o.blockAt(4,78,0)},
  destination:{rcon:await f.r.run('execute if block 4 78 2 minecraft:dirt'),ownerClient:f.o.blockAt(4,78,2)},
  hand:{rcon:await f.r.run(`execute unless data entity ${f.e.uuid} equipment.mainhand.id`),ownerClient:f.o.entityByUuid(f.e.uuid)?.equipment?.[0]??null},
 };
 if(process.env.AIDE_SHIM_CAPTURE){
  const paths=['connector/runtime/paper.test.mjs','connector/runtime/paper_host.py','connector/runtime/paper_echo.mjs','connector/runtime/aide_fixture.mjs','connector/runtime/aide_session.py','connector/runtime/aide_shim.py','connector/runtime/binding.py','connector/runtime/endpoint.mjs','adapter/build/libs/craftmax-adapter.jar'];
  if(guestMode)paths.push('connector/runtime/guest_host.py',...['Cargo.toml','Cargo.lock','build.rs','guest.rs','src/main.rs','src/tests.rs','target/debug/craftmax-real-guest-fixture'].map(p=>`connector/runtime/guest-fixture/${p}`));
  const hashes=Object.fromEntries(paths.map(p=>[p,createHash('sha256').update(readFileSync(p)).digest('hex')]));
  writeFileSync(process.env.AIDE_SHIM_CAPTURE,JSON.stringify({backend,hashes,results:complete.result.results,durableOutcomes:complete.durable_outcomes,audit:changes,views,...(guestMode?{guest:complete.guest,runtime:complete.runtime}:{})},null,2)+'\n');
 }
 console.log(JSON.stringify({fixture:guestMode?'coglet-runtime-paper':'aide-paper',outcomes:2,worldViews:4,auditChanges:changes.length}));
});
