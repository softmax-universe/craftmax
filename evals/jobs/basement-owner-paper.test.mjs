// Owned reference fixture only. All helper effects use the endpoint, never RCON.
import test from 'node:test';
import assert from 'node:assert/strict';
import {isAbsolute,join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtempSync,rmSync} from 'node:fs';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {fixture,until,sleep,serverPos} from '../../driver/conformance/fixture.mjs';
import {joinOwner} from '../../driver/src/owner.mjs';
import {ownerChest} from '../../driver/conformance/haul-owner-fixture.mjs';
import {awaitMineAction} from '../../driver/conformance/mine-fixture.mjs';
import {initialMemory,step,heard,lines,dispatchable} from '../../minds/basement-owner/index.js';
import {createModelPort,recordedBackend} from '../../minds/model-port/index.js';
import {OwnerReplyGate} from '../../minds/reply-filter/owner.js';
const cp=v=>JSON.parse(JSON.stringify(v)),xyz=p=>`${p.x} ${p.y} ${p.z}`;
const origin={x:0,y:78,z:0},staging={x:-5,y:78,z:5},drops_to={x:1,y:78,z:5};
const enabled=process.env.CRAFTMAX_BASEMENT_OWNER_PAPER==='1';
async function setup(t){
 assert.ok(['127.0.0.1','localhost','::1'].includes(process.env.MC_HOST??'127.0.0.1'));assert.ok(isAbsolute(process.env.CRAFTMAX_STATE??''));
 const f=await fixture(t,{kind:'golem'});
 await f.r.run('gamerule doMobSpawning false');await f.r.run('kill @e[type=item,x=-24,y=70,z=-24,dx=48,dy=24,dz=48]');
 await f.r.run('fill -6 73 -3 7 77 3 dirt');for(const p of [staging,drops_to])await f.r.run(`setblock ${xyz(p)} chest`);
 await f.r.run('tp Owner -6 78 -6');
 const guest=await joinOwner({host:process.env.MC_HOST??'127.0.0.1',port:Number(process.env.MC_PORT??25665),username:'Stranger'});t.after(()=>guest.quit());
 await f.r.run('gamemode creative Stranger');await f.r.run('tp Stranger 10 78 -6');
 const ownerLines=[],guestLines=[];f.o.bot.on('messagestr',s=>ownerLines.push(s));guest.bot.on('messagestr',s=>guestLines.push(s));
 const context={session:'owned-paper-session',helper_name:f.data.name,ops:f.data.capabilities.ops,params:{origin,staging,drops_to},basement:{claim:{min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7}},pos:f.initialState.pos,capabilities:{moves:f.data.capabilities.moves,inventory_stacks:f.data.capabilities.inventory_stacks,reach:4}}};
 const policy={data_class:'minor',owner_online:true,reply_allowed:true,reply_chars:f.c.hello.limits.reply_chars};
 await f.r.run('helper class Owner minor');
 const ledger=mkdtempSync(join(tmpdir(),'basement-owner-'));t.after(()=>rmSync(ledger,{recursive:true,force:true}));
 const gate=new OwnerReplyGate(ledger,f.data.owner.player),port=createModelPort({backend:recordedBackend({directory:new URL('../recordings/basement-owner/',import.meta.url)})});
 let memory=initialMemory(f.body,f.data.owner.player,context,policy),serial=0;
 const initial=cp(memory),queue=[],actions=[],results=[],tape=[],requests=[],seenHeard=[];
 const feed=event=>{
  const before=cp(memory),out=step(cp(event),memory);assert.deepEqual(memory,before);assert.deepEqual(out,step(cp(event),before));tape.push({event:cp(event),out:cp(out)});memory=out.memory;queue.push(...out.actions);
  queue.splice(0,queue.length,...queue.filter(a=>dispatchable(a,memory)));
 };
 const states=()=>{
  const pending=f.c.inbox.filter(m=>['mc.state','mc.heard'].includes(m.method)&&m.params.body===f.body);f.c.inbox=f.c.inbox.filter(m=>!pending.includes(m));
  for(const s of pending){
   if(s.method==='mc.heard'){seenHeard.push(cp(s));feed(heard(s,`paper:${s.params.seq}`));}
   else feed({kind:'mc.state',body:f.body,payload:s.params.data});
  }
 };
 const chat=async line=>{f.o.bot.chat(line);await until(()=>{states();return seenHeard.some(s=>s.params.data.text===line);});};
 const result=(a,r)=>{results.push(cp(r));feed({kind:'mc.result',body:f.body,correlation_id:a.correlation_id,payload:r});};
 const drive=async({before=async()=>{},after=async()=>{},allowFailure=false}={})=>{
  for(let n=0;queue.length;n++){
   assert.ok(n<800);states();if(!queue.length)break;const a=queue.shift();await before(a);if(!dispatchable(a,memory))continue;actions.push(cp(a));
   if(a.kind==='llm.complete'){
    requests.push(cp(a));feed({...await port.dispatch(a),body:f.body});continue;
   }
   let response;
   if(a.kind==='mc.reply'){
    const checked=await gate.send(a,()=>({owner:f.data.owner.player,available:memory.available,policy:memory.policy}),async wire=>{
     const r=(await f.c.act(wire.kind,wire.body,wire.payload,{id:wire.correlation_id})).result;
     return {kind:'mc.result',body:f.body,correlation_id:a.correlation_id,payload:r};
    },{purpose:'template'});
    assert.equal(checked.sent,true,JSON.stringify(checked));assert.equal(checked.text,a.payload.text);response={result:checked.receipt.payload};
    assert.equal(response.result.code,'shown');assert.equal(response.result.evidence.shown,a.payload.text);
    await until(()=>ownerLines.some(s=>s.includes(a.payload.text)));
   }else response=await awaitMineAction(f.c,a,{states,queue,onStop:(stop,r)=>{actions.push(cp(stop));result(stop,r.result);}});
   assert.ok(response.result);if(!allowFailure)assert.equal(response.result.status,'done',JSON.stringify({a,r:response.result}));
   await after(a,response.result);states();result(a,response.result);
  }
 };
 const replay=()=>{let m=cp(initial);for(const {event,out} of tape){const got=step(event,m);assert.deepEqual(got,out);m=got.memory;}assert.deepEqual(m,memory);};
 return {f,guest,ownerLines,guestLines,context,queue,actions,results,requests,seenHeard,tape,feed,states,chat,drive,replay,get memory(){return memory;}};
}
async function slots(f,p){const out=[];for(let i=0;i<27;i++){
 const text=await f.r.run(`data get block ${xyz(p)} Items[{Slot:${i}b}]`);if(/Found no elements|No elements/.test(text))continue;
 const item=text.match(/id: "([^"]+)"/)?.[1],count=Number(text.match(/count: (\d+)/)?.[1]);assert.ok(item&&count,text);out.push({slot:i,item,count});
 }await until(()=>f.o.blockAt(p.x,p.y,p.z)==='chest');await ownerChest(f,p,out);return out;}
test('recorded owner basement: actual addressed heard, one model request, private ack/progress, underground conservation, return-follow and replay (Part of #63)',{skip:!enabled,timeout:600000},async t=>{
 const h=await setup(t),{f}=h;
 // Actual stranger chat must not be delivered as this helper owner's instruction.
 h.guest.bot.chat('Pip, dig out a 5 x 5 basement under the house.');await sleep(500);h.states();assert.equal(h.seenHeard.length,0);assert.equal(h.queue.length,0);
 assert.match(await f.r.run('clone -8 73 -8 7 85 7 -8 110 -8 replace force'),/cloned/);
 const cells=[];for(let x=-5;x<=-1;x++)for(let y=74;y<=76;y++)for(let z=-2;z<=2;z++)cells.push({x,y,z});
 for(let x=0;x<=7;x++)for(let y=74+Math.floor(x/2);y<=77;y++)for(let z=-1;z<=1;z++)cells.push({x,y,z});
 for(let z=-1;z<=1;z++)cells.push({x:-1,y:77,z});assert.equal(cells.length,138);
 for(const p of cells)await f.r.run(`setblock ${p.x} ${p.y+37} ${p.z} air`);
 const expected=[{slot:0,item:'minecraft:dirt',count:64},{slot:1,item:'minecraft:dirt',count:64},{slot:2,item:'minecraft:dirt',count:10}];
 await f.r.run(`data merge block 1 115 5 {Items:[${expected.map(s=>`{Slot:${s.slot}b,id:"${s.item}",count:${s.count}}`).join(',')}]}`);
 const audit=`${process.env.CRAFTMAX_STATE}/paper/plugins/CraftmaxAdapter/actions.jsonl`,baseline=(await readFile(audit,'utf8')).trim().split('\n').length;
 await h.chat('Pip, dig out a 5 x 5 basement under the house.');
 assert.equal(h.seenHeard[0].params.data.player,f.data.owner.player);assert.equal(h.queue.filter(a=>a.kind==='llm.complete').length,1);
 // Duplicate/stale receipt cannot open a second request.
 h.feed(heard(h.seenHeard[0],`paper:${h.seenHeard[0].params.seq}`));
 let status=false,peak=0,digs=0,ownerStart,helperStart,walking;
 await h.drive({before:async a=>{
  if(a.kind==='mc.follow'){
   ownerStart=cp(f.o.bot.entity.position);helperStart=await serverPos(f);
   // Genuine player movement while the bounded follow task is active.
   await f.o.bot.look(-Math.PI/2,0,true);
   walking=setTimeout(()=>f.o.bot.setControlState('forward',true),150);
   const stopWalking=setTimeout(()=>f.o.bot.clearControlStates(),950);t.after(()=>{clearTimeout(walking);clearTimeout(stopWalking);f.o.bot.clearControlStates();});
  }
 },after:async(a,r)=>{
  if(a.kind==='mc.query'&&a.payload.what==='inventory')peak=Math.max(peak,r.evidence.inventory.length);
  if(a.kind==='mc.dig'){
   digs++;await until(()=>f.o.blockAt(a.payload.x,a.payload.y,a.payload.z)==='air');
   // Ask after the 40th mutation but before its receipt is released. Only 39
   // reconciled blocks may be reported. No inference for the status turn.
   if(digs===40){await h.chat("Pip, how's it going?");status=true;assert.equal(h.queue.find(a=>a.kind==='mc.reply').payload.text,'Basement blocks cleared: 39/138; dirt delivered: 0/138.');}
  }
 }});
 assert.equal(status,true);assert.equal(h.requests.length,1);assert.equal(h.memory.status,'idle-follow');assert.equal(h.memory.core.job.cleared,138);assert.equal(h.memory.core.haul.job.moved,138);assert.equal(peak,3);
 assert.equal(h.actions.filter(a=>a.kind==='mc.follow').length,1);assert.equal(h.actions.find(a=>a.kind==='mc.follow').payload.player,f.data.owner.player);
 const p=await serverPos(f),op=f.o.bot.entity.position;
 assert.ok(op.x-ownerStart.x>2,'owner actually walked during follow');assert.ok(p.x-helperStart.x>0.2,'golem followed the moving owner');
 assert.ok(Math.hypot(p.x-op.x,p.z-op.z)<4);await until(()=>Math.hypot(f.o.entityByUuid(f.e.uuid).position.x-op.x,f.o.entityByUuid(f.e.uuid).position.z-op.z)<4);
 assert.deepEqual(await slots(f,staging),[]);assert.deepEqual(await slots(f,drops_to),expected);
 assert.deepEqual((await f.c.act('mc.query',f.body,{what:'inventory'})).result.evidence.inventory,[]);
 assert.match(await f.r.run('execute if blocks -8 73 -8 7 85 7 -8 110 -8 all'),/Test passed/);
 assert.match(await f.r.run('execute if entity @e[type=item,x=-24,y=70,z=-24,dx=48,dy=24,dz=48]'),/Test failed/);
 const replies=h.actions.filter(a=>a.kind==='mc.reply');assert.equal(replies.length,3);assert.equal(replies[0].payload.text,lines.ack);assert.equal(replies.at(-1).payload.text,lines.done);
 for(const a of replies){assert.equal(h.ownerLines.filter(s=>s.includes(a.payload.text)).length,1);assert.equal(h.guestLines.filter(s=>s.includes(a.payload.text)).length,0);}
 const rows=(await readFile(audit,'utf8')).trim().split('\n').slice(baseline).map(JSON.parse).filter(r=>r.result&&h.actions.some(a=>a.correlation_id===r.id));
 assert.equal(rows.filter(r=>r.op==='mc.dig').length,138);assert.equal(rows.filter(r=>r.op==='mc.reply').length,3);assert.equal(rows.filter(r=>r.op==='mc.follow').length,1);assert.ok(rows.every(r=>r.result.status==='done'));
 assert.deepEqual(f.c.violations,[]);h.replay();
 const summary={scope:'recorded owner basement lifecycle; Part of #63 only; mesh not claimed',modelRequests:1,privateReplies:3,strangerReplies:0,confirmedCleared:138,delivered:138,peakStacks:peak,checkedCells:3328,returnFollow:true,ownerWalked:op.x-ownerStart.x,helperFollowed:p.x-helperStart.x,actions:h.actions.length,replaySteps:h.tape.length,recordedEvents:h.seenHeard.length};
 await mkdir(new URL('../out/',import.meta.url),{recursive:true});await writeFile(new URL('../out/basement-owner.json',import.meta.url),JSON.stringify(summary,null,2)+'\n');t.diagnostic(JSON.stringify(summary));
});
test('actual owner stop chat cancels second dig; stale model and physical receipts cannot restart or follow',{skip:!enabled,timeout:90000},async t=>{
 const h=await setup(t),{f}=h;await h.chat('Pip, dig out a 5 x 5 basement under the house.');let digs=0,target,timer;
 await h.drive({allowFailure:true,before:async a=>{if(a.kind==='mc.dig'&&++digs===2){target=a.payload;timer=setTimeout(()=>f.o.bot.chat('Pip, stop'),100);}}});clearTimeout(timer);
 assert.ok(h.seenHeard.some(s=>s.params.data.text==='Pip, stop'));assert.equal(h.memory.status,'stopped');assert.equal(h.memory.core.job.cleared,1);assert.equal(h.memory.core.stop,null);
 assert.equal(h.actions.filter(a=>a.kind==='mc.stop').length,1);assert.equal(h.actions.filter(a=>a.kind==='mc.follow').length,0);assert.equal(h.requests.length,1);
 const model=h.requests[0];h.feed({kind:'llm.reply',body:f.body,correlation_id:model.correlation_id,payload:{reply:{type:'job',kind:'mine',profile:'basement'}}});assert.equal(h.queue.length,0);
 assert.deepEqual((await f.c.act('mc.query',f.body,{what:'inventory'})).result.evidence.inventory,[{item:'minecraft:dirt',count:1}]);
 await sleep(1000);assert.match(await f.r.run(`execute if block ${target.x} ${target.y} ${target.z} dirt`),/Test passed/);h.replay();assert.deepEqual(f.c.violations,[]);
 t.diagnostic(JSON.stringify({confirmedDigs:1,stops:1,modelRequests:1,lateReplyActions:0}));
});
test('owner stop before recorded reply invalidates the queued request and rejects a late model job',{skip:!enabled,timeout:90000},async t=>{
 const h=await setup(t),{f}=h;await h.chat('Pip, dig out a 5 x 5 basement under the house.');
 const queued=h.queue.find(a=>a.kind==='llm.complete');assert.ok(queued);
 await h.chat('Pip, stop');assert.equal(h.queue.some(a=>a.kind==='llm.complete'),false);
 h.feed({kind:'llm.reply',body:f.body,correlation_id:queued.correlation_id,payload:{reply:{type:'job',kind:'mine',profile:'basement'}}});
 await h.drive();assert.equal(h.requests.length,0);assert.equal(h.memory.core.job,null);assert.equal(h.actions.filter(a=>a.kind!=='mc.reply').length,0);
 assert.deepEqual((await f.c.act('mc.query',f.body,{what:'inventory'})).result.evidence.inventory,[]);h.replay();assert.deepEqual(f.c.violations,[]);
 t.diagnostic(JSON.stringify({modelRequests:0,lateReplyActions:0,physicalActions:0}));
});
