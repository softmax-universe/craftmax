// Heavy disposable Paper acceptance: never added to PR smoke.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createInterface} from 'node:readline';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fixture} from '../../driver/conformance/fixture.mjs';
import {setBlock,handViews,blockViews} from '../../driver/conformance/blocks-fixture.mjs';
import {endpointConfig} from '../../driver/src/client.mjs';

// Retained native/WAMR acceptance: the Rust fixture is the runtime, the shipped
// Rust adapter is its Surface 0.2 peer.
const backend='coglet-runtime';
const host='target/debug/craftmax-real-guest-fixture';
const adapter='target/debug/craftmax-minecraft-body-surface';
const coglet='coglet:'+'1'.repeat(64), surface='surface:'+'2'.repeat(64);

/** A child whose stdout is JSON lines, terminated with the test. */
function child(t,command,args){
 const p=spawn(command,args,{stdio:['ignore','pipe','pipe']});
 const r={p,errors:'',exit:new Promise((resolve,reject)=>{p.on('error',reject);p.on('exit',resolve);})};
 p.stderr.on('data',c=>r.errors+=c);
 const lines=createInterface({input:p.stdout})[Symbol.asyncIterator]();
 r.line=async()=>{
  const {value,done}=await lines.next();
  assert.ok(!done,`${command} closed its output: ${r.errors}`);
  return JSON.parse(value);
 };
 t.after(async()=>{
  if(p.exitCode!==null||p.signalCode!==null)return;
  p.kill('SIGTERM');
  await Promise.race([r.exit,new Promise(resolve=>setTimeout(resolve,6000).unref())]);
  if(p.exitCode===null&&p.signalCode===null)p.kill('SIGKILL');
 });
 return r;
}

test('T-CONN-runtime real coglet-runtime guest moves one block through runtime and Connector', {timeout:90000}, async t=>{
 const f=await fixture(t);
 await setBlock(f,{x:4,y:78,z:0},'minecraft:dirt');
 await setBlock(f,{x:4,y:78,z:2},'minecraft:air');
 await f.r.run(`item replace entity ${f.e.uuid} weapon.mainhand with minecraft:air`);
 await handViews(f,null);
 const audit=()=>readFileSync(`${process.env.CRAFTMAX_STATE}/paper/plugins/CraftmaxAdapter/actions.jsonl`,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
 const baseline=audit().length;
 f.c.close();await f.c.whenClosed();
 const dir=mkdtempSync(path.join(tmpdir(),'guest-paper-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const socket=path.join(dir,'runtime.sock');
 const runtime=child(t,host,[socket,path.join(dir,'guest.wal')]);
 const guest=await runtime.line();
 assert.equal(guest.fixture,'ready');
 assert.equal(guest.pid,runtime.p.pid);
 assert.equal(guest.uid,process.getuid());
 const {url,token}=endpointConfig();
 const config=path.join(dir,'config.json');
 writeFileSync(config,JSON.stringify({surface,coglet,body:f.body,state:path.join(dir,'state'),socket,
  runtime_uid:process.getuid(),runtime_pid:guest.pid,server:{url,token},
  operations:['mc.dig','mc.place'],events:[]}),{mode:0o600});
 const body=child(t,adapter,['serve',config]);
 assert.deepEqual(await runtime.line(),{fixture:'settled'},body.errors);
 // Deployment stop: the adapter disconnects and the runtime reports its records.
 body.p.kill('SIGTERM');
 assert.equal(await body.exit,0,body.errors);
 const complete=await runtime.line();
 assert.equal(await runtime.exit,0,runtime.errors);
 assert.equal(complete.fixture,'complete');
 assert.equal(complete.actions.length,2);
 for(const a of complete.actions)assert.equal(a.outcome.status,'succeeded');
 // No reconnect: independent owner and RCON views survive closing the helper wire.
 await blockViews(f,{x:4,y:78,z:0},'minecraft:air');
 await blockViews(f,{x:4,y:78,z:2},'minecraft:dirt');
 const changes=audit().slice(baseline).filter(r=>r.result?.status==='done'&&['mc.dig','mc.place'].includes(r.op));
 assert.deepEqual(changes.map(r=>r.op),['mc.dig','mc.place']);
 assert.equal(changes.length,2,JSON.stringify(changes));
 for(const [i,row] of changes.entries()){
  const {id,result}=complete.actions[i];
  assert.equal(row.helper,f.body);
  assert.equal(result.id,id);
  assert.equal(result.request,row.id);
  assert.deepEqual(JSON.parse(result.data),row.result);
 }
 await handViews(f,null);
 const views={
  source:{rcon:await f.r.run('execute if block 4 78 0 minecraft:air'),ownerClient:f.o.blockAt(4,78,0)},
  destination:{rcon:await f.r.run('execute if block 4 78 2 minecraft:dirt'),ownerClient:f.o.blockAt(4,78,2)},
  hand:{rcon:await f.r.run(`execute unless data entity ${f.e.uuid} equipment.mainhand.id`),ownerClient:f.o.entityByUuid(f.e.uuid)?.equipment?.[0]??null},
 };
 if(process.env.CRAFTMAX_RUNTIME_CAPTURE){
  const paths=['connector/runtime/paper.test.mjs','adapter/build/libs/craftmax-adapter.jar','Cargo.toml','Cargo.lock',host,adapter,
   'connector/runtime/minecraft-body.catalog.v1.json',
   ...['Cargo.toml','abi-setup.json','build.rs','guest.rs','src/main.rs','src/tests.rs'].map(p=>`connector/runtime/guest-fixture/${p}`)];
  const hashes=Object.fromEntries(paths.map(p=>[p,createHash('sha256').update(readFileSync(p)).digest('hex')]));
  writeFileSync(process.env.CRAFTMAX_RUNTIME_CAPTURE,JSON.stringify({backend,hashes,actions:complete.actions,records:complete.records,audit:changes,views,guest},null,2)+'\n');
 }
 console.log(JSON.stringify({fixture:'coglet-runtime-paper',outcomes:2,worldViews:4,auditChanges:changes.length}));
});
