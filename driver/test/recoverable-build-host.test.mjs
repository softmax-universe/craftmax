import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {RecoverableBuildHost} from '../src/recoverable-build-host.mjs';
const claim={min:{x:-10,y:70,z:-10},max:{x:10,y:90,z:10}};
const job={id:'build1',kind:'build',params:{source:{x:-6,y:78,z:7},shape:'floor',origin:{x:0,y:78,z:0},size:{width:2,depth:1},block:'minecraft:oak_planks'}};
const context=()=>({owner:'Owner',custody:'fresh',policy:{data_class:'minor',owner_online:true},capabilities:{moves:'fly'},ops:['mc.stop','mc.query','mc.goto','mc.view_container','mc.take','mc.place','mc.store','mc.reply']});
const wait=()=>new Promise(r=>setTimeout(r,100));
async function setup(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'build-host-test-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return {body:'allay:1',root:path.join(dir,'safety'),context,claim,claimRevision:'fixture-world-owner-claim1'};}
test('recovery starts only with fresh stop and inventory; durable record has no text/actions',async t=>{
 const o=await setup(t),sent=[];const first=await RecoverableBuildHost.open({...o,deliver:async a=>{sent.push(a);throw Error('connection lost');}});
 await assert.rejects(first.start(job),/connection lost/);first.close();await wait();
 const files=fs.readdirSync(`${o.root}-builds`),record=JSON.parse(fs.readFileSync(path.join(`${o.root}-builds`,files[0],'intent.json')));
 assert.deepEqual(Object.keys(record).sort(),['binding','createdAtMs','job','seen','status','version']);assert.equal(record.status,'active');
 const recovered=[];const second=await RecoverableBuildHost.open({...o,deliver:async a=>{
  recovered.push(a);
  if(a.kind==='mc.stop')return {kind:'mc.result',body:o.body,correlation_id:a.correlation_id,payload:{status:'done',code:'stopped'}};
  throw Error('inventory boundary');
 }});t.after(()=>second.close());await assert.rejects(second.resume(),/inventory boundary/);
 assert.deepEqual(recovered.map(a=>[a.kind,a.payload]),[['mc.stop',{}],['mc.query',{what:'inventory'}]]);
 assert.notEqual(sent[0].correlation_id,recovered[1].correlation_id);
});
test('single writer and owner/class/claim mismatches fail closed',async t=>{
 const o=await setup(t),h=await RecoverableBuildHost.open({...o,deliver:async()=>{throw Error('drop');}});
 await assert.rejects(RecoverableBuildHost.open({...o,deliver:async()=>{}}),/writer/);
 await assert.rejects(h.start(job),/drop/);h.close();await wait();
 for(const changes of [{claimRevision:'changed'},{context:()=>({...context(),policy:{data_class:'adult'}})}])await assert.rejects(RecoverableBuildHost.open({...o,...changes,deliver:async()=>{}}),/binding/);
});
test('terminal body removal persists and never resumes or replays text',async t=>{
 const o=await setup(t),h=await RecoverableBuildHost.open({...o,deliver:async()=>{throw Error('drop');}});
 await assert.rejects(h.start(job),/drop/);h.receive({method:'body.gone',params:{body:o.body}});await wait();
 const sent=[],fresh=await RecoverableBuildHost.open({...o,deliver:async a=>sent.push(a)});t.after(()=>fresh.close());
 assert.deepEqual(await fresh.resume(),{status:'terminal',resumed:false});assert.deepEqual(sent,[]);
});
test('expired intent stops but never continues physical work',async t=>{
 const o={...await setup(t),maxAgeMs:0};const h=await RecoverableBuildHost.open({...o,deliver:async()=>{throw Error('drop');}});
 await assert.rejects(h.start(job),/drop/);h.close();await wait();
 const sent=[],fresh=await RecoverableBuildHost.open({...o,deliver:async a=>{sent.push(a.kind);return {kind:'mc.result',body:o.body,correlation_id:a.correlation_id,payload:{status:'done',code:'stopped'}};}});t.after(()=>fresh.close());
 assert.equal((await fresh.resume()).status,'needs-help');assert.deepEqual(sent,['mc.stop']);
});
test('owner cancellation is a durable terminal fence, not transport recovery',async t=>{
 const o=await setup(t),h=await RecoverableBuildHost.open({...o,deliver:async()=>{throw Error('drop');}});
 await assert.rejects(h.start(job),/drop/);await h.cancel();
 const sent=[],fresh=await RecoverableBuildHost.open({...o,deliver:async a=>sent.push(a)});t.after(()=>fresh.close());
 assert.deepEqual(await fresh.resume(),{status:'terminal',resumed:false});
 await assert.rejects(fresh.start({...job,id:'replacement'}),/occupied/);assert.deepEqual(sent,[]);
});
test('an unconfirmed failure stop cannot be bypassed by a new job',async t=>{
 const o=await setup(t),sent=[],h=await RecoverableBuildHost.open({...o,deliver:async a=>{
  sent.push(a.kind);if(a.kind==='mc.stop')throw Error('lost stop');
  return {kind:'mc.result',body:o.body,correlation_id:a.correlation_id,payload:{status:'failed',code:'timeout'}};
 }});t.after(()=>h.close());await assert.rejects(h.start(job),/lost stop/);
 assert.deepEqual(sent,['mc.query','mc.stop']);await assert.rejects(h.start({...job,id:'new'}),/occupied/);
});
test('loss of the lock supervisor revokes dispatch and releases the inherited lock',async t=>{
 const o=await setup(t),sent=[],h=await RecoverableBuildHost.open({...o,deliver:async a=>sent.push(a)});t.after(()=>h.close());
 const lease=process._getActiveHandles().find(p=>p.spawnargs?.[0]==='flock'&&p.spawnargs.includes(path.join(`${o.root}-builds`,fs.readdirSync(`${o.root}-builds`)[0],'writer.lock')));
 assert.ok(lease);lease.kill('SIGKILL');await wait();
 await assert.rejects(h.start(job),/occupied|custody/);assert.deepEqual(sent,[]);
 const replacement=await RecoverableBuildHost.open({...o,deliver:async()=>{throw Error('drop');}});await replacement.close();
});
test('admission cannot create an intent larger than the recovery reader limit',async t=>{
 const o=await setup(t),claim={min:{x:-10,y:70,z:-10},max:{x:40,y:90,z:40}},sent=[];
 const h=await RecoverableBuildHost.open({...o,claim,deliver:async a=>sent.push(a)});t.after(()=>h.close());
 const placements=Array.from({length:2048},(_,i)=>({x:i%32,y:78+Math.floor(i/1024),z:Math.floor(i/32)%32,block:'minecraft:oak_planks'}));
 await assert.rejects(h.start({id:'large',kind:'build',params:{source:job.params.source,placements}}),/capacity/);assert.deepEqual(sent,[]);
});
