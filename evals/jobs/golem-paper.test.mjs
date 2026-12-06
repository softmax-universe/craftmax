// Integrated candidate exam. Opt-in until all final gates/review pass; no T-JOB-golem claim yet.
import test from 'node:test';
import assert from 'node:assert/strict';
import {ownedMesh,transferOwner} from './mesh-fixture.mjs';
import {until,sleep} from '../../driver/conformance/fixture.mjs';
import {joinOwner} from '../../driver/src/owner.mjs';
import {ownerChest} from '../../driver/conformance/haul-owner-fixture.mjs';
import {initialMemory,step,dispatchable} from '../../minds/basement-mesh/index.js';
import {heard,lines} from '../../minds/basement-owner/index.js';
import {createModelPort,recordedBackend} from '../../minds/model-port/index.js';
import {OwnerReplyGate} from '../../minds/reply-filter/owner.js';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
const cp=v=>JSON.parse(JSON.stringify(v)),xyz=p=>`${p.x} ${p.y} ${p.z}`;
const origin={x:2,y:78,z:0},staging={x:3,y:78,z:5},drops_to={x:8,y:78,z:5};
// Independent oracle, not imported from the production planner.
const cells=[];
for(let x=-3;x<=1;x++)for(let y=74;y<=76;y++)for(let z=-2;z<=2;z++)cells.push({x,y,z});
for(let x=2;x<=9;x++)for(let y=74+Math.floor((x-2)/2);y<=77;y++)for(let z=-1;z<=1;z++)cells.push({x,y,z});
for(let z=-1;z<=1;z++)cells.push({x:1,y:77,z});
assert.equal(cells.length,138);
const enabled=process.env.CRAFTMAX_GOLEM_PAPER==='1';
test('candidate golem: recorded owner underground job with native terrain continuity and actual loaded hub handoffs',{skip:!enabled,timeout:900000},async t=>{
 const f=await ownedMesh(t,{start:'b',terrainCells:cells});
 // RCON is preparation/grading only. No RCON world writes after the instruction.
 for(const [side,r] of Object.entries(f.rcons)){
  for(const line of ['fill -6 73 -8 9 77 7 stone','fill -6 78 -8 9 85 7 air','fill -4 73 -3 9 77 3 dirt',`setblock ${xyz(staging)} chest`,`setblock ${xyz(drops_to)} chest`])assert.match(await r.run(line),/Successfully|No blocks were filled|Changed the block/);
  assert.match(await r.run('clone -6 73 -8 9 85 7 -6 110 -8 replace force'),/cloned/);
  for(const p of cells)await r.run(`setblock ${p.x} ${p.y+37} ${p.z} air`);
  // Chests are intentionally NOT replicated. Cargo is staged/hauled only east.
  if(side==='b')await r.run('data merge block 8 115 5 {Items:[{Slot:0b,id:"minecraft:dirt",count:64},{Slot:1b,id:"minecraft:dirt",count:64},{Slot:2b,id:"minecraft:dirt",count:10}]}');
 }
 await f.r.run('helper class Owner minor');await f.r.run('tp Owner 5 78 -6');
 const guestLines=[];
 for(const side of ['a','b']){
  const guest=await joinOwner({host:f.cfg[side].host,port:f.cfg[side].minecraft,username:`Guest${side}`});f.observers.push(guest);
  await f.rcons[side].run(`gamemode creative Guest${side}`);await f.rcons[side].run(`tp Guest${side} 5 78 -6`);
  guest.bot.on('messagestr',line=>guestLines.push(line));
 }
 const ownerLines=[];f.o.bot.on('messagestr',line=>ownerLines.push(line));
 const state=await f.c.next(m=>m.method==='mc.state'&&m.params.body===f.body);
 const context={session:'paper-owner',helper_name:f.identity.name,ops:f.identity.capabilities.ops,params:{origin,staging,drops_to},basement:{claim:{min:{x:-6,y:-64,z:-8},max:{x:9,y:319,z:7}},pos:state.params.data.pos,capabilities:{moves:f.identity.capabilities.moves,inventory_stacks:f.identity.capabilities.inventory_stacks,reach:4}}};
 const policy={data_class:'minor',owner_online:true,reply_allowed:true,reply_chars:f.c.hello.limits.reply_chars};
 const endpoints=Object.fromEntries([...f.connections].map(([s])=>[s,randomUUID()]));
 let memory=initialMemory(f.body,f.identity.owner.player,context,policy,{run:randomUUID(),source:'demo-b',endpoints}); const initial=cp(memory),tape=[],queue=[],actions=[],results=[],crossings=[];
 const event=(kind,payload={},correlation_id)=>({kind,body:f.body,payload,...(correlation_id?{correlation_id}:{})});
 const feed=(e,server=memory.server,seq)=>{const input={event:e,server,session:endpoints[server],...(seq?{seq}:{})},out=step(input,memory);tape.push({input:cp(input),out:cp(out)});memory=out.memory;queue.push(...out.actions);};
 const sent=a=>{assert.equal(dispatchable(a,memory),true);feed(event('effect.sent',a),a.server);actions.push(cp(a));};
 const result=(a,r)=>{results.push({server:a.server,action:cp(a.action),result:cp(r)});feed(event('mc.result',r,a.action.correlation_id),a.server);};
 const states=()=>{
  for(const [server,c] of f.connections){
   const pending=c.inbox.filter(m=>['mc.state','mc.heard','mc.stuck'].includes(m.method)&&m.params.body===f.body);c.inbox=c.inbox.filter(m=>!pending.includes(m));
   for(const s of pending){
    if(s.method==='mc.heard')feed(heard(s,`paper:${server}:${s.params.seq}`),server,s.params.seq);
    else if(s.method==='mc.stuck')feed(event('mc.stuck',s.params.data,s.params.data.task),server,s.params.seq);
    else feed(event('mc.state',s.params.data),server,s.params.seq);
   }
  }
 };
 const chat=async line=>{f.o.bot.chat(line);await until(()=>[...f.connections.values()].some(c=>c.inbox.some(m=>m.method==='mc.heard'&&m.params.data.text===line)));states();};
 const ledger=mkdtempSync(join(tmpdir(),'golem-owner-'));t.after(()=>rmSync(ledger,{recursive:true,force:true}));
 const gate=new OwnerReplyGate(ledger,f.identity.owner.player),port=createModelPort({backend:recordedBackend({directory:new URL('../recordings/basement-owner/',import.meta.url)})});
 const baselines=Object.fromEntries(['a','b'].map(s=>[s,readFileSync(join(f.cfg[s].state,'paper/plugins/CraftmaxAdapter/actions.jsonl'),'utf8').trim().split('\n').length]));
 await chat('Pip, dig out a 5 x 5 basement under the house.');
 let modelRequests=0,digs=0,peak=0,status=false,ownerStart,helperStart;
 for(let n=0;queue.length;n++){
  assert.ok(n<1000);states();const a=queue.shift();if(!dispatchable(a,memory))continue;
  assert.equal(memory.phase==='failed',false,memory.failure);sent(a);
  if(a.action.kind==='llm.complete'){modelRequests++;feed({...await port.dispatch(a.action),body:f.body},a.server);continue;}
  const c=f.connections.get(a.server);let r;
  if(a.action.kind==='mc.reply'){
   const checked=await gate.send(a.action,()=>({owner:f.identity.owner.player,available:memory.inner.available,policy:memory.inner.policy}),async wire=>({kind:'mc.result',body:f.body,correlation_id:wire.correlation_id,payload:(await c.act(wire.kind,wire.body,wire.payload,{id:wire.correlation_id})).result}),{purpose:'template'});
   assert.equal(checked.sent,true,JSON.stringify(checked));r=checked.receipt.payload;assert.equal(r.code,'shown');await until(()=>ownerLines.some(line=>line.includes(a.action.payload.text)));
  }else{
   if(a.action.kind==='mc.follow'){
    ownerStart=cp(f.o.bot.entity.position);helperStart=await f.r.run('data get entity @e[type=iron_golem,limit=1] Pos');
    await f.o.bot.look(-Math.PI/2,0,true);const start=setTimeout(()=>f.o.bot.setControlState('forward',true),150),stop=setTimeout(()=>f.o.bot.clearControlStates(),950);t.after(()=>{clearTimeout(start);clearTimeout(stop);f.o.bot.clearControlStates();});
   }
   r=(await c.act(a.action.kind,f.body,a.action.payload,{id:a.action.correlation_id,deadline_s:30})).result;
  }
  if(a.action.kind==='mc.query'&&a.action.payload.what==='inventory')peak=Math.max(peak,r.evidence?.inventory?.length??0);
  if(a.action.kind==='mc.dig'&&r.code==='broken'){
   const expected=memory.inner.core.job.cargo.reduce((sum,v)=>sum+v.count,0)+1;
   if(digs===0){const duplicate=await c.act('mc.dig',f.body,a.action.payload,{id:a.action.correlation_id,deadline_s:30});assert.deepEqual(duplicate.result,r);}
   const actual=(await c.act('mc.query',f.body,{what:'inventory'})).result;
   assert.equal(actual.code,'queried');assert.ok(actual.evidence.inventory.every(v=>v.item==='minecraft:dirt'));
   assert.equal(actual.evidence.inventory.reduce((sum,v)=>sum+v.count,0),expected,'each ONE real dig adds exactly ONE to FULL inventory, including duplicate replay');
   digs++;await until(()=>f.o.blockAt(a.action.payload.x,a.action.payload.y,a.action.payload.z)==='air');
   if(digs===40){await chat("Pip, how's it going?");status=true;assert.equal(queue.find(a=>dispatchable(a,memory)&&a.action.kind==='mc.reply').action.payload.text,'Basement blocks cleared: 39/138; dirt delivered: 0/138.');}
  }
  result(a,r);
  if(r.code==='crossing'){
   assert.equal(r.status,'cancelled');assert.equal(memory.phase,'transit');
   const source=a.server,target=memory.transit.destination,old=c,next=f.connections.get(target);
   const departed=await old.next(m=>m.method==='body.departed'&&m.params.body===f.body);feed(event('body.departed',departed.params.data),source,departed.params.seq);
   const arrived=await next.next(m=>m.method==='body.arrived'&&m.params.body===f.body);feed(event('body.arrived',arrived.params.data),target,arrived.params.seq);
   const appeared=await next.next(m=>m.method==='body.appeared'&&m.params.body===f.body);
   for(const k of ['kind','name','capabilities'])assert.deepEqual(appeared.params.data[k],f.identity[k]);assert.equal(appeared.params.data.owner.player,f.identity.owner.player);
   const staleRead=await old.act('mc.query',f.body,{what:'inventory'});assert.equal(staleRead.result.code,'not_here');
   const staleWrite=await old.act('mc.dig',f.body,{x:0,y:73,z:0,expectedBlock:'minecraft:stone'});assert.equal(staleWrite.result.code,'not_here');
   const duplicate=await old.act(a.action.kind,f.body,a.action.payload,{id:a.action.correlation_id,deadline_s:30});assert.deepEqual(duplicate.result,r);
   await transferOwner(f,target==='demo-a'?'a':'b');
   const online=await next.next(m=>m.method==='mc.state'&&m.params.body===f.body&&m.params.data.owner.online===true);feed(event('mc.state',online.params.data),target,online.params.seq);
   feed(event('mesh.ready',{context,policy}),target);assert.equal(memory.phase,'reconciling');
   crossings.push({source,target,cleared:memory.inner.core.job.cleared,cargo:cp(memory.transit.cargo),oldId:a.action.correlation_id});
   assert.ok(memory.transit.cargo.reduce((s,v)=>s+v.count,0)>0,'underground crossings carry real mined dirt');
   continue;
  }
  assert.equal(r.status,'done',JSON.stringify({a,r,phase:memory.phase,failure:memory.failure}));states();
 }
 assert.equal(memory.phase,'active');assert.equal(memory.inner.status,'idle-follow');assert.equal(memory.inner.core.job.cleared,138);assert.equal(memory.inner.core.haul.job.moved,138);assert.equal(digs,138);assert.equal(peak,3);assert.equal(modelRequests,1);assert.equal(status,true);
 assert.ok(crossings.length>=2);assert.ok(crossings.some(c=>c.source==='demo-a')&&crossings.some(c=>c.source==='demo-b'));assert.equal(f.side,'b');
 const realDigs=results.filter(r=>r.action.kind==='mc.dig'&&r.result.code==='broken');assert.ok(realDigs.some(r=>r.server==='demo-a')&&realDigs.some(r=>r.server==='demo-b'));assert.equal(new Set(realDigs.map(r=>xyz(r.action.payload))).size,138);
 const journal=JSON.parse(readFileSync(f.terrainFile,'utf8'));assert.equal(journal.poison,false);assert.equal(journal.rows.length,138);assert.deepEqual(journal.ack,{'demo-a':138,'demo-b':138});
 assert.deepEqual(journal.rows.map(r=>r.id).sort(),realDigs.map(r=>r.action.correlation_id).sort());assert.deepEqual(journal.rows.map(r=>r.cell.join(' ')).sort(),cells.map(xyz).sort());
 for(const [side,r] of Object.entries(f.rcons)){
  assert.match(await r.run('execute if blocks -6 73 -8 9 85 7 -6 110 -8 all'),/Test passed/);
  assert.match(await r.run('execute if entity @e[type=item]'),/Test failed/);
  assert.match(await r.run('execute if entity @e[type=iron_golem]'),side==='b'?/Test passed/:/Test failed/);
  const rows=readFileSync(join(f.cfg[side].state,'paper/plugins/CraftmaxAdapter/actions.jsonl'),'utf8').trim().split('\n').slice(baselines[side]).map(JSON.parse).filter(r=>r.result&&actions.some(a=>a.action.correlation_id===r.id));
  assert.equal(rows.filter(r=>r.op==='mc.dig'&&r.result.code==='broken').length,realDigs.filter(r=>r.server===`demo-${side}`).length);
 }
 assert.deepEqual((await f.c.act('mc.query',f.body,{what:'inventory'})).result.evidence.inventory,[]);
 const ownerWalked=f.o.bot.entity.position.x-ownerStart.x;
 assert.ok(ownerWalked>2,'real moving owner during bounded follow');assert.notEqual(await f.r.run('data get entity @e[type=iron_golem,limit=1] Pos'),helperStart,'actual helper followed');
 const replies=actions.filter(a=>a.action.kind==='mc.reply');assert.deepEqual(replies.map(a=>a.action.payload.text),[lines.ack,'Basement blocks cleared: 39/138; dirt delivered: 0/138.',lines.done]);for(const a of replies){assert.equal(ownerLines.filter(s=>s.includes(a.action.payload.text)).length,1);assert.equal(guestLines.filter(s=>s.includes(a.action.payload.text)).length,0);}
 await ownerChest(f,staging,[]);await ownerChest(f,drops_to,[{slot:0,item:'minecraft:dirt',count:64},{slot:1,item:'minecraft:dirt',count:64},{slot:2,item:'minecraft:dirt',count:10}]);
 let replay=initial;for(const {input,out} of tape){assert.deepEqual(step(input,replay),out);replay=out.memory;}assert.deepEqual(replay,memory);
 for(const c of f.connections.values())assert.deepEqual(c.violations,[]);
 const summary={scope:'candidate integrated reference golem exam; final landing gates pending',modelRequests,digs,delivered:138,peakStacks:peak,crossings,nativeRows:journal.rows.length,shadowApplications:138,checkedCellsPerWorld:3328,replaySteps:tape.length,actions:actions.length,privateReplies:3,ownerWalked};
 mkdirSync(new URL('../out/',import.meta.url),{recursive:true});writeFileSync(new URL('../out/golem-candidate.json',import.meta.url),JSON.stringify(summary,null,2)+'\n');t.diagnostic(JSON.stringify(summary));
});
test('native terrain mismatch invalidates actual dig proof, stops the fixture and cannot create a shadow item',{skip:!enabled,timeout:180000},async t=>{
 const p={x:7,y:77,z:0},f=await ownedMesh(t,{start:'b',terrainCells:[p]});
 // Deliberately unequal PREPARED replicas. No runtime repair/RCON excavation.
 assert.match(await f.rcons.b.run(`setblock ${xyz(p)} dirt`),/Changed the block/);
 assert.match(await f.rcons.a.run(`execute if block ${xyz(p)} stone`),/Test passed/);
 const result=(await f.c.act('mc.dig',f.body,{...p,expectedBlock:'minecraft:dirt'},{id:'native-mismatch-once',deadline_s:30})).result;
 assert.equal(result.code,'broken');assert.equal(result.evidence.held.count,1);
 await until(()=>JSON.parse(readFileSync(f.terrainFile,'utf8')).poison===true);
 const journal=JSON.parse(readFileSync(f.terrainFile,'utf8'));assert.equal(journal.rows.length,1);assert.deepEqual(journal.ack,{'demo-a':0,'demo-b':1});
 await until(async()=> (await f.c.act('mc.query',f.body,{what:'inventory'})).result.code==='killed');
 const again=(await f.c.act('mc.dig',f.body,{...p,expectedBlock:'minecraft:dirt'},{id:'new-mismatch-id',deadline_s:30})).result;assert.equal(again.code,'killed');
 for(const [side,r] of Object.entries(f.rcons)){
  assert.match(await r.run(`execute if block ${xyz(p)} ${side==='a'?'stone':'air'}`),/Test passed/);
  assert.match(await r.run('execute if entity @e[type=item]'),/Test failed/);
 }
 assert.match(await f.rcons.b.run('data get entity @e[type=iron_golem,limit=1] equipment.mainhand.count'),/: 1$/);
 assert.equal(f.connections.get('demo-a').inbox.some(m=>m.method==='body.arrived'),false);
 t.diagnostic(JSON.stringify({scope:'native mismatch invalidates whole disposable proof',realDigs:1,shadowApplications:0,retainedDirt:1,poison:true,newDig:'killed',destinationArrivals:0}));
});
