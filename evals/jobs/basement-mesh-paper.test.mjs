// Partial mechanism qualification only; NOT the final T-JOB-golem exam.
import test from 'node:test';
import assert from 'node:assert/strict';
import {ownedMesh,transferOwner} from './mesh-fixture.mjs';
import {until} from '../../driver/conformance/fixture.mjs';
import {initialMemory,step,dispatchable} from '../../minds/basement-mesh/index.js';
import {heard} from '../../minds/basement-owner/index.js';
import {createModelPort,recordedBackend} from '../../minds/model-port/index.js';
import {OwnerReplyGate} from '../../minds/reply-filter/owner.js';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
const cp=v=>JSON.parse(JSON.stringify(v));
const enabled=process.env.CRAFTMAX_BASEMENT_MESH_PAPER==='1';
for(const mismatch of [false,true])test(`partial basement mesh: real recorded start/crossing, ${mismatch?'destination cargo mismatch fails closed':'fresh destination movement and stale-source fences'}`,{skip:!enabled,timeout:720000},async t=>{
 const f=await ownedMesh(t);f.r=f.rcons.a;await f.r.run('helper class Owner minor');
 if(mismatch){await f.r.run('setblock -4 78 2 chest');await f.r.run('data merge block -4 78 2 {Items:[{Slot:0b,id:"minecraft:dirt",count:1}]}');}
 const ownerLines=[];f.o.bot.on('messagestr',line=>ownerLines.push(line));
 const state=await f.c.next(m=>m.method==='mc.state'&&m.params.body===f.body);
 const context={session:'paper-owner',helper_name:f.identity.name,ops:f.identity.capabilities.ops,params:{origin:{x:0,y:78,z:0},staging:{x:-5,y:78,z:5},drops_to:{x:1,y:78,z:5}},basement:{claim:{min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7}},pos:state.params.data.pos,capabilities:{moves:f.identity.capabilities.moves,inventory_stacks:f.identity.capabilities.inventory_stacks,reach:4}}};
 const policy={data_class:'minor',owner_online:true,reply_allowed:true,reply_chars:f.c.hello.limits.reply_chars};
 // Generate host connection epochs only after authenticated hello; they are not
 // claimed wire fields. Reconnect creates new bindings, never reuses this run.
 const endpoints=Object.fromEntries([...f.connections].map(([s])=>[s,randomUUID()]));
 let memory=initialMemory(f.body,f.identity.owner.player,context,policy,{run:randomUUID(),source:'demo-a',endpoints});const initial=cp(memory),tape=[],queue=[],actions=[];
 const feed=(event,server=memory.server,seq)=>{const input={event,server,session:endpoints[server],...(seq?{seq}:{})},out=step(input,memory);tape.push({input:cp(input),out:cp(out)});memory=out.memory;queue.push(...out.actions);};
 const event=(kind,payload={},correlation_id)=>({kind,body:f.body,payload,...(correlation_id?{correlation_id}:{})});
 const sent=a=>{assert.equal(dispatchable(a,memory),true);feed(event('effect.sent',a),a.server);actions.push(cp(a));};
 const result=(a,r)=>feed(event('mc.result',r,a.action.correlation_id),a.server);
 const ledger=mkdtempSync(join(tmpdir(),'mesh-owner-'));t.after(()=>rmSync(ledger,{recursive:true,force:true}));
 const gate=new OwnerReplyGate(ledger,f.identity.owner.player),port=createModelPort({backend:recordedBackend({directory:new URL('../recordings/basement-owner/',import.meta.url)})});
 f.o.bot.chat('Pip, dig out a 5 x 5 basement under the house.');
 const chat=await f.c.next(m=>m.method==='mc.heard'&&m.params.body===f.body);feed(heard(chat,`paper:${chat.params.seq}`),'demo-a',chat.params.seq);
 let modelRequests=0,crossing;
 while(queue.length){
  const a=queue.shift();if(!dispatchable(a,memory))continue;sent(a);
  if(a.action.kind==='llm.complete'){modelRequests++;feed({...await port.dispatch(a.action),body:f.body},a.server);continue;}
  let r;
  if(mismatch&&a.action.kind==='mc.goto'){
   // A separate real endpoint action models inventory tampering after the
   // admitted initial empty query. Never manufacture a changed receipt.
   const changed=await f.c.act('mc.take',f.body,{x:-4,y:78,z:2,item:'minecraft:dirt',count:1});assert.equal(changed.result.code,'taken');
  }
  if(a.action.kind==='mc.reply'){
   const checked=await gate.send(a.action,()=>({owner:f.identity.owner.player,available:memory.inner.available,policy:memory.inner.policy}),async wire=>({kind:'mc.result',body:f.body,correlation_id:wire.correlation_id,payload:(await f.c.act(wire.kind,wire.body,wire.payload,{id:wire.correlation_id})).result}),{purpose:'template'});
   assert.equal(checked.sent,true);r=checked.receipt.payload;assert.equal(r.code,'shown');await until(()=>ownerLines.some(line=>line.includes(a.action.payload.text)));
  }else r=(await f.connections.get(a.server).act(a.action.kind,f.body,a.action.payload,{id:a.action.correlation_id,deadline_s:30})).result;
  result(a,r);if(r.code==='crossing'){crossing={a,r};break;}assert.equal(r.status,'done',JSON.stringify(r));
 }
 assert.ok(crossing);assert.equal(modelRequests,1);assert.equal(memory.phase,'transit');
 const old=f.connections.get('demo-a'),next=f.connections.get('demo-b');
 const departed=await old.next(m=>m.method==='body.departed'&&m.params.body===f.body);feed(event('body.departed',departed.params.data),'demo-a',departed.params.seq);
 const arrived=await next.next(m=>m.method==='body.arrived'&&m.params.body===f.body);feed(event('body.arrived',arrived.params.data),'demo-b',arrived.params.seq);
 const appeared=await next.next(m=>m.method==='body.appeared'&&m.params.body===f.body);
 for(const k of ['kind','name','capabilities'])assert.deepEqual(appeared.params.data[k],f.identity[k]);
 assert.equal(appeared.params.data.owner.player,f.identity.owner.player);assert.equal(appeared.params.data.owner.online,false);
 const absent=await next.next(m=>m.method==='mc.state'&&m.params.body===f.body&&m.params.data.owner.online===false);feed(event('mc.state',absent.params.data),'demo-b',absent.params.seq);assert.equal(memory.phase,'transit');assert.equal(queue.filter(a=>dispatchable(a,memory)).length,0);
 const staleRead=await old.act('mc.query',f.body,{what:'inventory'});assert.equal(staleRead.result.code,'not_here');
 const staleWrite=await old.act('mc.dig',f.body,{x:0,y:77,z:0,expectedBlock:'minecraft:stone'});assert.equal(staleWrite.result.code,'not_here');
 const duplicate=await old.act(crossing.a.action.kind,f.body,crossing.a.action.payload,{id:crossing.a.action.correlation_id,deadline_s:30});assert.deepEqual(duplicate.result,crossing.r);
 await transferOwner(f,'b');const online=await next.next(m=>m.method==='mc.state'&&m.params.body===f.body&&m.params.data.owner.online===true);feed(event('mc.state',online.params.data),'demo-b',online.params.seq);
 feed(event('mesh.ready',{context,policy}),'demo-b');assert.equal(memory.phase,'reconciling');
 const probe=queue.find(a=>dispatchable(a,memory));assert.equal(probe.action.payload.what,'inventory');sent(probe);
 const inv=await next.act(probe.action.kind,f.body,probe.action.payload,{id:probe.action.correlation_id});assert.deepEqual(inv.result.evidence.inventory,mismatch?[{item:'minecraft:dirt',count:1}]:[]);result(probe,inv.result);
 if(mismatch){
  assert.equal(memory.failure,'destination-inventory-mismatch');
  const stops=queue.filter(a=>dispatchable(a,memory));assert.equal(stops.length,2);assert.ok(stops.every(a=>a.action.kind==='mc.stop'));
  for(const a of stops){sent(a);const r=await f.connections.get(a.server).act(a.action.kind,f.body,a.action.payload,{id:a.action.correlation_id});assert.equal(r.result.code,a.server==='demo-a'?'not_here':'stopped');result(a,r.result);}
  assert.equal(memory.phase,'failed');assert.equal(queue.some(a=>dispatchable(a,memory)&&a.action.kind==='mc.goto'),false);
  assert.deepEqual((await next.act('mc.query',f.body,{what:'inventory'})).result.evidence.inventory,[{item:'minecraft:dirt',count:1}]);
 }else {
 const movement=queue.find(a=>dispatchable(a,memory));assert.equal(movement.server,'demo-b');assert.equal(movement.action.kind,'mc.goto');assert.notEqual(movement.action.correlation_id,crossing.a.action.correlation_id);sent(movement);
 const moved=await next.act(movement.action.kind,f.body,movement.action.payload,{id:movement.action.correlation_id,deadline_s:30});assert.equal(moved.result.code,'arrived');result(movement,moved.result);
 const before=cp(memory);result(crossing.a,crossing.r);assert.deepEqual(memory,before);feed(event('body.departed',departed.params.data),'demo-a',departed.params.seq);assert.deepEqual(memory,before);
 // No excavation is claimed by this partial mechanism test. Stop the queued scan.
 f.o.bot.chat('Pip, stop');const stopChat=await next.next(m=>m.method==='mc.heard'&&m.params.body===f.body&&m.params.data.text==='Pip, stop');feed(heard(stopChat,`paper:${stopChat.params.seq}`),'demo-b',stopChat.params.seq);
 for(const a of queue.filter(a=>dispatchable(a,memory)&&a.action.kind==='mc.stop')){sent(a);const r=await next.act(a.action.kind,f.body,a.action.payload,{id:a.action.correlation_id});assert.equal(r.result.code,'stopped');result(a,r.result);}
 }
 assert.equal(memory.inner.cancelled,true);assert.equal(memory.inner.core.job.cleared,0);
 for(const [server,rcon] of Object.entries(f.rcons)){
  assert.match(await rcon.run('execute if entity @e[type=item]'),/Test failed/);
  assert.match(await rcon.run('execute if entity @e[type=iron_golem]'),server==='b'?/Test passed/:/Test failed/);
 }
 let replay=initial;for(const {input,out} of tape){assert.deepEqual(step(input,replay),out);replay=out.memory;}assert.deepEqual(replay,memory);
 for(const c of f.connections.values())assert.deepEqual(c.violations,[]);
 await until(()=>f.o.entities('iron_golem').some(e=>f.o.customName(e)==='[AI] Pip'));
 t.diagnostic(JSON.stringify({scope:'partial movement-only qualification; not T-JOB-golem',modelRequests,crossings:1,cargoMismatch:mismatch,replaySteps:tape.length,cleared:0,staleRead:staleRead.result.code,staleWrite:staleWrite.result.code,actions:actions.length}));
});
