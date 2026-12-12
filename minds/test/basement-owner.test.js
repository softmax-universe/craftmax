import test from 'node:test';
import assert from 'node:assert/strict';
import {initialMemory,step,heard,lines,dispatchable} from '../basement-owner/index.js';
import {createModelPort,recordedBackend} from '../model-port/index.js';
const cp=v=>JSON.parse(JSON.stringify(v));
const body='body',owner='owner',origin={x:0,y:78,z:0};
const context={session:'session-1',helper_name:'Pip',ops:['mc.goto','mc.follow','mc.reply'],basement:{claim:{min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7}},pos:{x:1,y:78,z:0},capabilities:{moves:'walk',inventory_stacks:9,reach:4}},params:{origin,staging:{x:-5,y:78,z:5},drops_to:{x:1,y:78,z:5}}};
const policy={data_class:'minor',owner_online:true,reply_allowed:true,reply_chars:{minor:160,adult:320}};
const ev=(kind,payload,correlation_id)=>({kind,body,payload,...(correlation_id?{correlation_id}:{})});
const instruction=(line='Pip, dig out a 5 x 5 basement under the house.',id='instruction',player=owner)=>ev('owner.instruction',{id,player,line});
const init=()=>initialMemory(body,owner,context,policy);
const answer=a=>ev('llm.reply',{reply:{type:'job',kind:'mine',profile:'basement'}},a.correlation_id);
const start=()=>{const o=step(instruction(),init());return step(answer(o.actions[0]),o.memory);};
test('actual heard normalizer retains owner/body and host receipt identity',()=>{
 assert.deepEqual(heard({method:'mc.heard',params:{body,data:{player:owner,text:'Pip, status',owner_pos:origin,looking_at:null}}},'s:1'),ev('owner.instruction',{id:'s:1',player:owner,line:'Pip, status',owner_pos:origin,looking_at:null,region:null}));
});
test('one exact recorded model-port grounding, no direct action/coordinate authority; status bypasses model',async()=>{
 const o=step(instruction(),init());assert.equal(o.actions.length,1);assert.equal(o.actions[0].kind,'llm.complete');
 const port=createModelPort({backend:recordedBackend({directory:new URL('../../evals/recordings/basement-owner/',import.meta.url)})});
 const result=await port.dispatch(o.actions[0]);assert.ok(result.payload.reply);
 const next=step({...result,body},o.memory);assert.equal(next.memory.core.job.status,'running');assert.equal(next.actions.find(a=>a.kind==='mc.reply').payload.text,lines.ack);
 assert.equal(step(instruction('Pip, dig again','again'),next.memory).actions.length,0);
 assert.equal(step(instruction(),next.memory).actions.length,0);
 const s=step(instruction("Pip, how's it going?",'status'),next.memory);assert.deepEqual(s.actions.map(a=>a.kind),['mc.reply']);assert.equal(s.actions[0].payload.text,'Basement blocks cleared: 0/138; dirt delivered: 0/138.');
});
test('nonowner, wrong body, wrong address, untrusted job start and stale model receipt cannot start work',()=>{
 for(const e of [instruction(undefined,'x','stranger'),{...instruction(),body:'other'},instruction('Other, dig','x'),ev('job.start',{kind:'basement',params:context.params}),answer({correlation_id:'stale'})])assert.deepEqual(step(e,init()),{actions:[],memory:init()});
 const o=step(instruction(),init());for(const r of [{type:'job',kind:'mine',profile:'basement',params:context.params},{type:'job',kind:'basement',profile:'basement'},{type:'decline'},null]){
  const n=step(ev('llm.reply',{reply:r},o.actions[0].correlation_id),o.memory);assert.equal(n.actions.length,0);assert.equal(n.memory.core.job,null);
 }
});
test('epoch namespace is unambiguous and rejects oversized wire ID bindings',()=>{
 assert.throws(()=>initialMemory(body,owner,{...context,session:'x'.repeat(128)},policy),/wire ID budget/);
 const b=step({...instruction(),body:'a'},initialMemory('a',owner,{...context,session:'b:c'},policy)).actions[0];
 const aa=step({...instruction(),body:'a:b'},initialMemory('a:b',owner,{...context,session:'c'},policy)).actions[0];
 assert.notEqual(aa.correlation_id,b.correlation_id);
});
test('fresh authenticated epochs reject old real recorded grounding, executor and reply receipts',async()=>{
 const old=step(instruction(),init());
 const port=createModelPort({backend:recordedBackend({directory:new URL('../../evals/recordings/basement-owner/',import.meta.url)})});
 const oldReply={...await port.dispatch(old.actions[0]),body};
 const closed=step(ev('session.closed',{}),old.memory);assert.equal(closed.memory.available,false);
 const fresh=step(instruction('Pip, dig out a 5 x 5 basement under the house.','new'),initialMemory(body,owner,{...context,session:'session-2'},policy));
 assert.notEqual(fresh.actions[0].correlation_id,old.actions[0].correlation_id);
 assert.deepEqual(step(oldReply,fresh.memory),{actions:[],memory:fresh.memory});
 assert.equal(dispatchable(old.actions[0],fresh.memory),false);
 const oldRunning=step(oldReply,old.memory),running=step(answer(fresh.actions[0]),fresh.memory);
 for(const a of oldRunning.actions){
  assert.equal(dispatchable(a,running.memory),false);
  const stale=ev('mc.result',{status:'done',code:a.kind==='mc.reply'?'shown':'queried',evidence:{what:'inventory',inventory:[]}},a.correlation_id);
  assert.deepEqual(step(stale,running.memory),{actions:[],memory:running.memory});
 }
 const oldStop=step(instruction('Pip, stop','stop'),oldRunning.memory);
 const newStop=step(instruction('Pip, stop','stop'),running.memory);
 for(const a of oldStop.actions){assert.equal(dispatchable(a,newStop.memory),false);assert.deepEqual(step(ev('mc.result',{status:'done',code:'stopped'},a.correlation_id),newStop.memory),{actions:[],memory:newStop.memory});}
 for(const a of newStop.actions)assert.equal(dispatchable(a,newStop.memory),true);
});
test('owner stop invalidates pending model even with saturated ledger; late replies cannot revive',()=>{
 const o=step(instruction(),init());o.memory.seen=Array.from({length:128},(_,i)=>String(i));
 const n=step(instruction('Pip, stop','stop'),o.memory);assert.equal(n.memory.pending,null);assert.equal(n.memory.cancelled,true);
 assert.equal(step(answer(o.actions[0]),n.memory).actions.length,0);
});
test('running owner stop has exactly one physical barrier; stale action and model results never credit',()=>{
 const o=start(),query=o.actions.find(a=>a.kind==='mc.query');
 const n=step(instruction('Pip, stop','stop'),o.memory);assert.equal(n.actions.filter(a=>a.kind==='mc.stop').length,1);
 const again=step(instruction('Pip, stop','stop2'),n.memory);assert.equal(again.actions.filter(a=>a.kind==='mc.stop').length,0);
 const late=step(ev('mc.result',{status:'done',code:'queried',evidence:{what:'inventory',inventory:[]}},query.correlation_id),again.memory);assert.equal(late.actions.length,0);assert.equal(late.memory.core.job.cleared,0);
 const stop=n.actions.find(a=>a.kind==='mc.stop');const cleared=step(ev('mc.result',{status:'done',code:'stopped'},stop.correlation_id),late.memory);assert.equal(cleared.memory.core.stop,null);assert.equal(cleared.actions.length,0);
});
test('departure, session/context change and offline state fence pending and running routes',()=>{
 for(const e of [ev('body.departed',{}),ev('body.gone',{}),ev('session.closed',{}),ev('owner.context',{...context,session:'other'}),ev('reply.context',{...policy,owner_online:false}),ev('mc.state',{owner:{online:false}})]){
  const pending=step(instruction(),init()),n=step(e,pending.memory);assert.equal(step(answer(pending.actions[0]),n.memory).actions.length,0);
  const running=start(),r=step(e,running.memory);assert.equal(r.memory.cancelled,true);assert.equal(step(instruction('Pip, dig again','again'),r.memory).actions.filter(a=>a.kind==='llm.complete').length,0);
 }
});
test('reply receipts cannot advance excavation and moderation drops ban repeats',()=>{
 const o=start(),ack=o.actions.find(a=>a.kind==='mc.reply');
 const n=step(ev('mc.result',{status:'rejected',code:'moderation_dropped'},ack.correlation_id),o.memory);assert.deepEqual(n.memory.core,o.memory.core);assert.equal(n.actions.length,0);assert.deepEqual(n.memory.banned,[lines.ack]);
});
test('private unsent retirement binds exact body, reply ID and text without a receipt or work credit',()=>{
 const o=start(),ack=o.actions.find(a=>a.kind==='mc.reply'),query=o.actions.find(a=>a.kind==='mc.query');
 const e=ev('reply.unsent',{text:ack.payload.text},ack.correlation_id),saved=cp(o.memory);
 for(const invalid of [
  {...e,body:'other'}, {...e,correlation_id:'unknown'}, {...e,correlation_id:query.correlation_id},
  {...e,correlation_id:ack.correlation_id.replace('session-1','session-2')},
  {...e,payload:null}, {...e,payload:{}}, {...e,payload:{text:'changed'}},
  {...e,payload:{text:ack.payload.text,code:'moderation_dropped'}},
 ])assert.deepEqual(step(invalid,o.memory),{actions:[],memory:saved});
 const n=step(e,o.memory),expected=cp(saved);delete expected.replies[ack.correlation_id];
 assert.deepEqual(n,{actions:[],memory:expected});assert.deepEqual(o.memory,saved);
 assert.deepEqual(step(cp(e),cp(saved)),n);assert.deepEqual(step(e,n.memory),n);
 assert.deepEqual(n.memory.core,saved.core);assert.deepEqual(n.memory.banned,[]);
 assert.equal(dispatchable(ack,n.memory),false);assert.equal(dispatchable(query,n.memory),true);
});
test('private unsent retirement frees the bounded reply ledger for fresh status',()=>{
 let m=init();const replies=[];
 for(let i=0;i<32;i++){const o=step(instruction('Pip, status',`status:${i}`),m);replies.push(o.actions[0]);m=o.memory;}
 assert.equal(Object.keys(m.replies).length,32);
 const full=step(instruction('Pip, status','full'),m);assert.deepEqual(full.actions,[]);
 const a=replies[0],retired=step(ev('reply.unsent',{text:a.payload.text},a.correlation_id),full.memory);
 assert.equal(Object.keys(retired.memory.replies).length,31);
 const fresh=step(instruction('Pip, status','fresh'),retired.memory);assert.equal(fresh.actions.length,1);
 assert.notEqual(fresh.actions[0].correlation_id,a.correlation_id);assert.equal(Object.keys(fresh.memory.replies).length,32);
 assert.deepEqual(fresh.memory.banned,[]);
});
test('last-hop fence discards pending model, physical query and old ack after stop',()=>{
 const pending=step(instruction(),init());assert.equal(dispatchable(pending.actions[0],pending.memory),true);
 const stopped=step(instruction('Pip, stop','stop'),pending.memory);assert.equal(dispatchable(pending.actions[0],stopped.memory),false);
 const o=start(),n=step(instruction('Pip, stop','stop'),o.memory);
 for(const a of o.actions)assert.equal(dispatchable(a,n.memory),false);
 for(const a of n.actions)assert.equal(dispatchable(a,n.memory),true);
});
test('observed offline presence suppresses delayed owner chat and stale queued replies',()=>{
 const o=start(),n=step(ev('mc.state',{owner:{online:false}}),o.memory);
 assert.equal(n.memory.policy.owner_online,false);
 const status=step(instruction('Pip, status','late-status'),n.memory);assert.equal(status.actions.length,0);
 for(const a of o.actions)assert.equal(dispatchable(a,status.memory),false);
 assert.equal(step(instruction('Pip, stop','late-stop'),status.memory).actions.length,0);
});
test('last-hop admission rejects missing IDs and mutated queued effects',()=>{
 const o=start();assert.equal(dispatchable({body,kind:'mc.dig',payload:{}},o.memory),false);
 const ack=o.actions.find(a=>a.kind==='mc.reply');assert.equal(dispatchable(ack,o.memory),true);
 for(const payload of [{...ack.payload,player:'stranger'},{...ack.payload,text:'changed'},{}])assert.equal(dispatchable({...ack,payload},o.memory),false);
 const query=o.actions.find(a=>a.kind==='mc.query');assert.equal(dispatchable(query,o.memory),true);
 assert.equal(dispatchable({...query,payload:{what:'nearest_blocks'}},o.memory),false);
 const p=step(instruction(),init()),model=p.actions[0];assert.equal(dispatchable({...model,payload:{...model.payload,prompt:'changed'}},p.memory),false);
});
test('executor fail-stop invalidates queued ack and progress, retaining only stop and help',()=>{
 const o=start(),query=o.actions.find(a=>a.kind==='mc.query');
 const s=step(instruction('Pip, status','before-failure'),o.memory);
 const failed=step(ev('mc.result',{status:'rejected',code:'not_in_claim'},query.correlation_id),s.memory);
 assert.equal(failed.memory.status,'needs-help');assert.equal(failed.memory.cancelled,true);
 for(const a of [...o.actions,...s.actions])assert.equal(dispatchable(a,failed.memory),false);
 assert.deepEqual(failed.actions.map(a=>a.kind),['mc.stop','mc.reply']);
 assert.equal(failed.actions[1].payload.text,lines.help);
 for(const a of failed.actions)assert.equal(dispatchable(a,failed.memory),true);
 const stop=failed.actions[0],help=failed.actions[1];
 const rejected=step(ev('mc.result',{status:'rejected',code:'killed'},stop.correlation_id),failed.memory);
 assert.equal(dispatchable(stop,rejected.memory),true);assert.equal(dispatchable(help,rejected.memory),true);
 const late=step(ev('mc.result',{status:'done',code:'shown'},o.actions.find(a=>a.kind==='mc.reply').correlation_id),rejected.memory);
 assert.deepEqual(late,{actions:[],memory:rejected.memory});
});
test('stop during return and follow retains failed stop barrier and never renews',()=>{
 for(const phase of ['return','follow']){
  const m=init();m.started=true;m.status=phase==='return'?'returning':'following';m.motion={correlation_id:'motion',phase};
  const n=step(instruction('Pip, stop','stop'),m),a=n.actions.find(a=>a.kind==='mc.stop');assert.ok(a);
  const late=step(ev('mc.result',{status:'done',code:phase==='return'?'arrived':'deadline_reached',evidence:{pos:origin}},'motion'),n.memory);assert.equal(late.actions.length,0);
  const failed=step(ev('mc.result',{status:'rejected',code:'killed'},a.correlation_id),late.memory);assert.equal(failed.memory.stop,a.correlation_id);
  assert.equal(step(ev('mc.state',{owner:{online:true}}),failed.memory).actions.length,0);
 }
});
test('trusted heard class controls policy; invalid presence or length suppresses, never truncates',()=>{
 const o=start();for(const change of [{owner_online:false},{reply_allowed:false},{reply_chars:{minor:10,adult:10}}]){
  const m=step(ev('reply.context',{...policy,...change}),o.memory).memory;
  const out=step(instruction('Pip, status','status'),m);assert.equal(out.actions.length,0);
 }
 const m=init();m.policy.reply_chars={minor:10,adult:320};
 const out=step({...instruction('Pip, status'),payload:{...instruction('Pip, status').payload,data_class:'adult'}},m);assert.equal(out.actions[0].payload.text,'No game job is running.');
});
test('complete 138-cell lifecycle reconciles full inventory, returns then follows only owner; exact replay',()=>{
 let m=init(),queue=[],cargo=0,source=0,dest=0;const tape=[],actions=[];
 const feed=e=>{const saved=cp(m),o=step(e,m);assert.deepEqual(m,saved);assert.deepEqual(o,step(cp(e),saved));tape.push({e:cp(e),o:cp(o)});m=o.memory;queue.push(...o.actions);};
 feed(instruction());
 for(let n=0;queue.length;n++){
  assert.ok(n<760);const a=queue.shift();actions.push(a);assert.ok(a.correlation_id.length<=128);assert.equal(dispatchable(a,m),true);let evidence={},code;
  const stacks=()=>Array.from({length:Math.ceil(cargo/64)},(_,i)=>({item:'minecraft:dirt',count:Math.min(64,cargo-i*64)}));
  if(a.kind==='llm.complete'){feed(answer(a));continue;}
  if(a.kind==='mc.reply'){code='shown';}
  else if(a.kind==='mc.query'&&a.payload.what==='inventory'){code='queried';evidence={what:'inventory',inventory:stacks()};}
  else if(a.kind==='mc.query'){code='queried';evidence={what:'nearest_blocks',blocks:m.core.job.plan[m.core.job.cursor].cells.map(pos=>({pos,block:'minecraft:dirt'}))};}
  else if(a.kind==='mc.goto'){code='arrived';evidence={pos:a.payload.player?origin:{x:a.payload.x,y:a.payload.y,z:a.payload.z}};}
  else if(a.kind==='mc.follow'){assert.equal(a.payload.player,owner);code='deadline_reached';evidence={pos:origin};}
  else if(a.kind==='mc.dig'){cargo++;code='broken';evidence={changed:[{pos:{x:a.payload.x,y:a.payload.y,z:a.payload.z},from:'minecraft:dirt',to:'minecraft:air'}]};}
  else if(a.kind==='mc.store'){cargo-=a.payload.count;if(a.payload.x===context.params.staging.x)source+=a.payload.count;else dest+=a.payload.count;code='stored';evidence={item:'minecraft:dirt',count:a.payload.count};}
  else if(a.kind==='mc.take'){cargo+=a.payload.count;source-=a.payload.count;code='taken';evidence={item:'minecraft:dirt',count:a.payload.count};}
  else if(a.kind==='mc.view_container'){code='container_viewed';evidence={items:Array.from({length:Math.ceil(source/64)},(_,i)=>({slot:i,item:'minecraft:dirt',count:Math.min(64,source-i*64)}))};}
  else assert.fail(a.kind);
  feed(ev('mc.result',{status:'done',code,evidence},a.correlation_id));
 }
 assert.equal(m.status,'idle-follow');assert.equal(m.core.job.cleared,138);assert.equal(dest,138);assert.equal(cargo,0);assert.equal(source,0);assert.equal(actions.filter(a=>a.kind==='llm.complete').length,1);assert.equal(actions.filter(a=>a.kind==='mc.follow').length,1);
 assert.equal(actions.filter(a=>a.kind==='mc.reply').at(-1).payload.text,lines.done);
 let replay=init();for(const {e,o} of tape){const got=step(e,replay);assert.deepEqual(got,o);replay=got.memory;}
});
