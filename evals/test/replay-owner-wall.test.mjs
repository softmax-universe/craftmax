// Offline transports test reducer/host parity, not physical Paper acceptance.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {OwnerJobsHost,wallQuestion} from '../../driver/src/owner-jobs-host.mjs';
import {ownerWallTransition} from '../../driver/src/owner-wall-transition.mjs';
import {ownerWallCapture} from '../replay/owner-wall-capture.mjs';
import {readTape,replayMind} from '../replay/mind.mjs';
import {storyBinding} from '../replay/story-census.mjs';
const body='h_wall',answer='Pip, source (-3,78,0), wall at (0,78,3), width 2 height 2 minecraft:stone';
const immediate=()=>new Promise(r=>setImmediate(r));
async function until(fn){for(let i=0;i<500;i++){if(fn())return;await immediate();}throw Error('did not converge');}
function fixture(t,dataClass='minor',custom={}){
 const dir=mkdtempSync(join(tmpdir(),'owner-wall-replay-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const file=join(dir,'private.jsonl'),capture=ownerWallCapture(file),sent=[],events=[],outputs=[];
 const c={owner:'p_owner',name:'[AI] Pip',custody:'epoch1',ops:['mc.query','mc.goto','mc.view_container','mc.take','mc.place','mc.store','mc.reply','mc.stop'],policy:{data_class:dataClass,owner_online:true,reply_allowed:true,reply_chars:{minor:512,adult:512}}};
 let seq=0,held=null,stock=4;
 const world=new Map(),key=p=>`${p.x},${p.y},${p.z}`;
 const result=(a,code,evidence={})=>({kind:'mc.result',body,correlation_id:a.correlation_id,payload:{status:'done',code,evidence}});
 const deliver=async a=>{
  sent.push(structuredClone(a));
  if(a.kind==='mc.reply')return result(a,'shown',{shown:a.payload.text});
  if(a.kind==='mc.query')return a.payload.what==='inventory'?result(a,'queried',{what:'inventory',inventory:held?[held]:[]}):result(a,'queried',{what:'nearest_blocks',blocks:[...world].map(([k,block])=>{const[x,y,z]=k.split(',').map(Number);return {pos:{x,y,z},block};}).concat(Array.from({length:49},(_,i)=>({pos:{x:i%7-2,y:77,z:Math.floor(i/7)-1},block:'minecraft:stone'})))});
  if(a.kind==='mc.goto')return result(a,'arrived',{pos:{x:a.payload.x,y:a.payload.y,z:a.payload.z}});
  if(a.kind==='mc.view_container')return result(a,'container_viewed',{items:stock?[{slot:0,item:'minecraft:stone',count:stock}]:[]});
  if(a.kind==='mc.take'){held={item:a.payload.item,count:a.payload.count};stock-=held.count;return result(a,'taken',{item:held.item,count:held.count,held:structuredClone(held)});}
  if(a.kind==='mc.place'){world.set(key(a.payload),a.payload.block);held.count--;if(!held.count)held=null;return result(a,'placed',{changed:[{pos:{x:a.payload.x,y:a.payload.y,z:a.payload.z},from:'minecraft:air',to:a.payload.block}],held:structuredClone(held)});}
  if(a.kind==='mc.stop')return result(a,'stopped');
  assert.fail(a.kind);
 };
 const options={body,root:dir,mode:'wall',claim:{min:{x:-8,y:60,z:-8},max:{x:7,y:100,z:7}},context:()=>c,
  observeTransition(e,b,out){events.push(e);outputs.push(out);capture.observeTransition(e,b,out);},deliver,
  ...custom};
 const host=new OwnerJobsHost(options);t.after(()=>host.close());
 const message=(text,extra={})=>({method:'mc.heard',params:{body,seq:++seq,data:{player:c.owner,data_class:dataClass,text,looking_at:null,...extra}}});
 return {host,c,events,outputs,capture,file,sent,world,result,deliver,options,message,
  heard(text='Pip, build a wall',extra={}){host.receive(message(text,extra),c.custody);},
  finish(){host.close();capture.finish();return readTape(file);}};
}
test('US-OWN-11 fixed wall binding preserves sibling storage binding',()=>{
 assert.equal(storyBinding({id:'US-OWN-11',fixture:'paper-product-instruction'}).mind,'product-owner-wall');
 assert.equal(storyBinding({id:'US-OWN-22',fixture:'paper-product-instruction'}).mind,'product-owner-storage');
 assert.throws(()=>storyBinding({id:'US-OWN-11',fixture:'paper-away'}),/not inventoried/);
});
for(const dataClass of ['minor','adult'])test(`actual wall + nested DirectMindHost full checkpoint/action parity ${dataClass}`,async t=>{
 const f=fixture(t,dataClass);f.heard();await f.host.flush();
 assert.deepEqual(f.sent.map(a=>a.payload.text),[wallQuestion]);assert.equal(f.host.snapshot().jobs,0);
 f.heard(answer);await f.host.flush();assert.equal(f.host.snapshot().status,'done');assert.equal(f.world.size,4);
 const tape=f.finish();assert.equal(replayMind(tape,{body}).status,'passed');
 assert.deepEqual(tape.steps.map(s=>s.actions),f.outputs.map(o=>o.actions));
 assert.deepEqual(tape.steps.flatMap(s=>s.actions).filter(a=>a.kind!=='owner-wall.build'),f.sent);
 let m=tape.header.initial_memory;
 for(const [i,row] of tape.steps.entries()){const out=ownerWallTransition(row.event,m);assert.deepEqual(out,f.outputs[i]);m=out.memory;}
 assert.equal(m.core.job.status,'done');assert.equal(m.state.questions,1);assert.equal(m.state.jobs,1);assert.equal(m.seen.length,2);
 const line=tape.steps.find(s=>s.event.kind==='owner-wall.line'&&s.actions.some(a=>a.kind==='owner-wall.build'));
 const start=tape.steps.find(s=>s.event.kind==='owner-wall.core'&&s.event.payload.kind==='job.start');
 assert.equal(line.event.payload.job_id,start.event.payload.payload.id);
 assert.equal(line.event.payload.heard.data.text,answer);
 assert.deepEqual(Object.keys(line.event.payload.heard).sort(),['data','seq']);
 assert.deepEqual(Object.keys(line.event.payload.heard.data),['text']);
 assert.equal(tape.steps.filter(s=>s.event.kind==='owner-wall.receipt').length,1);
 assert.ok(tape.steps.some(s=>s.event.kind==='owner-wall.core'&&s.event.payload.kind==='mc.result'&&s.event.payload.payload.evidence.shown?.startsWith('Build complete:')));
 assert.equal(replayMind(tape,{body,step:(e,m)=>{const o=ownerWallTransition(e,m);o.memory.state.questions++;return o;}}).field,'memory');
 assert.equal(replayMind(tape,{body,step:(e,m)=>{const o=ownerWallTransition(e,m);o.actions.push({kind:'wrong'});return o;}}).field,'actions');
});
test('invalid wall answer is real controller output with captured owner receipt',async t=>{
 const f=fixture(t);f.heard();await f.host.flush();f.heard(answer.replace('stone','lava'));await f.host.flush();
 assert.equal(f.host.snapshot().status,'invalid-answer');assert.equal(f.host.snapshot().jobs,0);
 assert.deepEqual(f.sent.map(a=>a.kind),['mc.reply','mc.reply']);assert.equal(replayMind(f.finish(),{body}).status,'passed');
});
test('observer mutation of input, checkpoint and output is detached',async t=>{
 const f=fixture(t,'minor',{observeTransition(e,b,o){e.kind='forged';b.state.questions=999;o.actions.length=0;o.memory.state.status='forged';}});
 f.heard();await f.host.flush();f.heard(answer);await f.host.flush();assert.equal(f.host.snapshot().status,'done');assert.equal(f.world.size,4);
});
for(const stage of ['owner-wall.admit','owner-wall.line','owner-wall.receipt','job.start','mc.result'])test(`observer failure at ${stage} permanently fences later effects`,async t=>{
 let hit=false;const f=fixture(t,'minor',{observeTransition(e){if(e.kind===stage||e.kind==='owner-wall.core'&&e.payload.kind===stage){hit=true;throw Error('disk full');}}});
 assert.doesNotThrow(()=>f.heard());
 if(stage.startsWith('owner-wall.'))await assert.rejects(f.host.flush(),/disk full/);
 else{await f.host.flush();assert.doesNotThrow(()=>f.heard(answer));await assert.rejects(f.host.flush(),/disk full/);}
 assert.ok(hit);const n=f.sent.length;f.heard(answer);await immediate();assert.equal(f.sent.length,n);assert.throws(()=>f.host.snapshot(),/disk full/);
 if(stage==='owner-wall.admit'||stage==='owner-wall.line')assert.equal(n,0);
 if(stage==='job.start')assert.equal(n,1);
});
for(const mode of ['async','reentrant','flush-reentrant','caught-reentrant','close','revoke'])test(`observer ${mode} rejects/fences before effects`,async t=>{
 let h;const f=fixture(t,'minor',{observeTransition(){
  if(mode==='async')return Promise.resolve();
  if(mode==='reentrant')h.receive({method:'ignored'});
  if(mode==='flush-reentrant')void h.flush();
  if(mode==='caught-reentrant')try{h.receive({method:'ignored'});}catch{}
  if(mode==='close')h.close();
  if(mode==='revoke')f.c.custody='revoked';
 }});h=f.host;
 assert.doesNotThrow(()=>f.heard());assert.equal(f.sent.length,0);
 await assert.rejects(f.host.flush(),/synchronous|reentrant|authority/);
});
for(const stage of ['question','physical'])for(const reject of [false,true])test(`sealed capture fences late ${stage} ${reject?'rejection':'receipt'}`,async t=>{
 let settle,action;const f=fixture(t);f.host.close();
 const h=new OwnerJobsHost({...f.options,deliver(a){
  if(stage==='question'&&a.kind==='mc.reply'||stage==='physical'&&a.kind==='mc.query'){
   action=a;return new Promise((resolve,rejectFn)=>{settle=reject?rejectFn:resolve;});
  }return f.deliver(a);
 }});t.after(()=>h.close());
 h.receive(f.message('Pip, build a wall'),f.c.custody);
 if(stage==='physical'){await h.flush();h.receive(f.message(answer),f.c.custody);}
 await until(()=>settle);h.close();f.capture.finish();const n=f.events.length,sends=f.sent.length;
 settle(reject?Error('late rejection'):f.result(action,stage==='question'?'shown':'queried',{}));
 try{await h.flush();}catch(e){assert.match(e.message,/late rejection/);}
 assert.equal(f.events.length,n);assert.equal(f.sent.length,sends);assert.equal(replayMind(readTape(f.file),{body}).status,'passed');
});
test('capture parity mismatch invalidates tape and poisons host before physical dispatch',async t=>{
 let f;f=fixture(t,'minor',{observeTransition(e,b,out){out.memory.state.jobs++;f.capture.observeTransition(e,b,out);}});
 assert.doesNotThrow(()=>f.heard());await assert.rejects(f.host.flush(),/capture failed/);assert.throws(()=>f.host.snapshot(),/capture failed/);assert.equal(f.sent.length,0);assert.equal(f.capture.info().status,'invalid');
});
test('storage cannot acquire the wall observer binding',t=>{
 const f=fixture(t);assert.throws(()=>new OwnerJobsHost({...f.options,mode:'storage'}),/capture failed/);
});
test('actual mc.state while core receipt is pending is captured in order',async t=>{
 let release,held;const f=fixture(t);f.host.close();
 const h=new OwnerJobsHost({...f.options,deliver(a){if(a.kind==='mc.take'){held=a;return new Promise(r=>{release=()=>f.deliver(a).then(r);});}return f.deliver(a);}});t.after(()=>h.close());
 h.receive(f.message('Pip, build a wall'),f.c.custody);await h.flush();h.receive(f.message(answer),f.c.custody);await until(()=>release);
 const payload={pos:{x:0,y:79,z:0},owner:{online:true},inventory:[]};
 h.receive({method:'mc.state',params:{body,data:payload}},f.c.custody);await release();await h.flush();h.close();f.capture.finish();
 const tape=readTape(f.file),state=tape.steps.findIndex(s=>s.event.kind==='owner-wall.core'&&s.event.payload.kind==='mc.state');
 const receipt=tape.steps.findIndex(s=>s.event.kind==='owner-wall.core'&&s.event.payload.correlation_id===held.correlation_id);
 assert.ok(state>=0&&receipt>state);assert.deepEqual(tape.steps[state].event.payload.payload,payload);assert.equal(replayMind(tape,{body}).status,'passed');
});
test('Stop uses its actual generated ID, closes core, and captures the owner receipt',async t=>{
 const f=fixture(t);f.heard();await f.host.flush();f.heard('Pip, stop');await f.host.flush();
 const tape=f.finish(),row=tape.steps.find(s=>s.event.kind==='owner-wall.stop');
 assert.equal(row.actions[0].correlation_id,f.sent.at(-1).correlation_id);
 assert.ok(tape.steps.some(s=>s.event.kind==='owner-wall.receipt'&&s.event.payload.correlation_id===row.actions[0].correlation_id));
 assert.equal(replayMind(tape,{body}).status,'passed');
});
test('duplicate/foreign owner speech cannot admit another controller transition',async t=>{
 const f=fixture(t);f.heard('Pip, build a wall',{player:'foreign'});assert.equal(f.events.length,0);
 const msg=f.message('Pip, build a wall');f.host.receive(msg,f.c.custody);await f.host.flush();const n=f.events.length;
 f.host.receive(msg,f.c.custody);await f.host.flush();assert.equal(f.events.length,n);assert.equal(f.host.snapshot().questions,1);
 assert.equal(replayMind(f.finish(),{body}).status,'passed');
});

test('unaddressed owner speech retains only its deduplication sequence',async t=>{
 const f=fixture(t);f.heard('private unrelated owner speech');await f.host.flush();
 assert.equal(f.events.length,1);assert.deepEqual(f.events[0].payload,{seq:1});
 assert.ok(!JSON.stringify(f.events).includes('private unrelated'));
 assert.equal(f.sent.length,0);assert.equal(replayMind(f.finish(),{body}).status,'passed');
});
test('late build settlement cannot undo Stop while its actual receipt is pending',async t=>{
 const f=fixture(t);f.host.close();let physical,stop,physicalAction,stopAction;
 const h=new OwnerJobsHost({...f.options,deliver(a){
  if(a.kind==='mc.query'){physicalAction=a;return new Promise(r=>{physical=r;});}
  if(a.kind==='mc.stop'){stopAction=a;return new Promise(r=>{stop=r;});}
  return f.deliver(a);
 }});t.after(()=>h.close());
 h.receive(f.message('Pip, build a wall'),f.c.custody);await h.flush();
 h.receive(f.message(answer),f.c.custody);await until(()=>physical);
 h.receive(f.message('Pip, stop'),f.c.custody);await until(()=>stop);
 physical(f.result(physicalAction,'queried',{what:'inventory',inventory:[]}));
 await until(()=>f.events.some(e=>e.kind==='owner-wall.settled'));
 assert.equal(h.snapshot().status,'stopping');
 stop(f.result(stopAction,'stopped'));await h.flush();h.close();f.capture.finish();
 assert.equal(replayMind(readTape(f.file),{body}).status,'passed');
});
test('closing a material-waiting wall wakes its owner and fences restock effects',async t=>{
 const f=fixture(t);f.host.close();
 const h=new OwnerJobsHost({...f.options,deliver(a){
  if(a.kind==='mc.view_container')return Promise.resolve(f.result(a,'container_viewed',{items:[]}));
  return f.deliver(a);
 }});t.after(()=>h.close());
 h.receive(f.message('Pip, build a wall'),f.c.custody);await h.flush();
 h.receive(f.message(answer),f.c.custody);
 await until(()=>f.outputs.some(o=>o.memory.core.job?.status==='waiting-material'));
 h.close();const n=f.events.length,sends=f.sent.length;await h.flush();
 assert.equal(f.events.length,n);assert.equal(f.sent.length,sends);
 f.capture.finish();assert.equal(replayMind(readTape(f.file),{body}).status,'passed');
});
test('superseded action rejection does not revoke queued Stop final admission',async t=>{
 const f=fixture(t);f.host.close();let rejectPhysical,finishStop,admitStop,stopAction;
 const h=new OwnerJobsHost({...f.options,deliver(a,custody,admit){
  if(a.kind==='mc.query')return new Promise((resolve,reject)=>{rejectPhysical=reject;});
  if(a.kind==='mc.stop'){admitStop=admit;stopAction=a;return new Promise(r=>{finishStop=r;});}
  return f.deliver(a);
 }});t.after(()=>h.close());
 h.receive(f.message('Pip, build a wall'),f.c.custody);await h.flush();
 h.receive(f.message(answer),f.c.custody);await until(()=>rejectPhysical);
 h.receive(f.message('Pip, stop'),f.c.custody);await until(()=>finishStop);
 rejectPhysical(Error('superseded work failed'));await immediate();await immediate();
 assert.equal(admitStop(),true);
 finishStop(f.result(stopAction,'stopped'));await assert.rejects(h.flush(),/superseded work failed/);
});
