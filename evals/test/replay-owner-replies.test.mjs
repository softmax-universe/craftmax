// Synthetic transports exercise negatives only; real Paper proof is separate.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {OwnerRepliesMindHost,LimitsMindHost} from '../../driver/src/instruction-host.mjs';
import {ownerRepliesCapture} from '../replay/owner-replies-capture.mjs';
import {ownerRepliesStep} from '../replay/owner-replies.mjs';
import {readTape,replayMind} from '../replay/mind.mjs';
import {storyBinding} from '../replay/story-census.mjs';
import {productInstructionSession} from '../stories/product-instruction.mjs';
const body='h_replies',from={x:1,y:78,z:1},to={x:2,y:78,z:1};
const grounded={type:'job',kind:'move-block',params:{from:{name:'source'},to:{name:'target'},block:'minecraft:dirt',count:1}};
async function until(fn){for(let i=0;i<500;i++){if(fn())return;await new Promise(r=>setImmediate(r));}throw Error('did not converge');}
function fixture(t,dataClass='minor',overrides={}){
 const dir=mkdtempSync(join(tmpdir(),"owner ' replay-"));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const path=join(dir,'tape.jsonl'),capture=ownerRepliesCapture(path),sent=[],events=[];
 const c={owner:'p_owner',name:'[AI] Pip',custody:'current',ops:['mc.goto','mc.dig','mc.place','mc.stop','mc.reply'],policy:{mode:'strict-allowlist',data_class:dataClass,owner_online:true,reply_allowed:true,reply_chars:{minor:120,adult:300}}};
 let seq=0,calls=0;
 const result=(a,code,evidence={})=>({kind:'mc.result',body,correlation_id:a.correlation_id,payload:{status:'done',code,evidence}});
 const options={body,claim:{min:{x:-8,y:60,z:-8},max:{x:7,y:100,z:7}},named_places:{source:from,target:to},allowed_blocks:['minecraft:dirt'],context:()=>c,
  port:{async dispatch(a){calls++;return {kind:'llm.reply',correlation_id:a.correlation_id,payload:{reply:grounded}};}},
  observeTransition(e,b,out){events.push(e);capture.observeTransition(e,b,out);},
  async deliver(a){sent.push(a);if(a.kind==='mc.reply')return result(a,'shown',{shown:a.payload.text});
   if(a.kind==='mc.goto')return result(a,'arrived',{pos:{x:a.payload.x,y:a.payload.y,z:a.payload.z}});
   if(a.kind==='mc.dig')return result(a,'broken',{changed:[{pos:from,from:'minecraft:dirt',to:'minecraft:air'}],held:{item:'minecraft:dirt',count:1}});
   if(a.kind==='mc.place')return result(a,'placed',{changed:[{pos:to,from:'minecraft:air',to:'minecraft:dirt'}],held:null});
   return result(a,'stopped');
  },...overrides};
 const host=new OwnerRepliesMindHost(options);t.after(()=>host.close());
 return {host,capture,path,c,sent,events,options,result,calls:()=>calls,
  heard(text='Pip, move source to target'){host.receive({method:'mc.heard',params:{body,seq:++seq,data:{player:c.owner,data_class:dataClass,text,owner_pos:from,looking_at:null}}},c.custody);},
  finish(){host.close();capture.finish();return readTape(path);}};
}
for(const id of ['US-OWN-02','US-OWN-09','US-OWN-23','US-NBR-04'])test(`${id} explicit product binding`,()=>{
 const fixture=id==='US-OWN-09'?'paper-product-progress':'paper-product-instruction';
 assert.equal(storyBinding({id,fixture}).mind,'product-owner-replies');
 assert.throws(()=>storyBinding({id,fixture:'paper-away'}),/not inventoried/);
});
test('limits have their own full runtime binding, not plain grounding replay',()=>{
 assert.equal(storyBinding({id:'US-OWN-12',fixture:'paper-product-instruction'}).mind,'product-limits');
});
test('US-NBR-04 admits private capture before Paper preparation; other instruction gaps stay refused',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'nbr04-admission-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const session=productInstructionSession({id:'US-NBR-04'},{replayPath:join(dir,'tape.jsonl')});
 assert.deepEqual(session.replay(),{status:'incomplete'});
 await session.close();
 assert.deepEqual(session.replay(),{status:'incomplete'});
 const storage=productInstructionSession({id:'US-OWN-22'},{replayPath:join(dir,'storage.jsonl')});
 assert.deepEqual(storage.replay(),{status:'incomplete'});
 await storage.close();
 assert.deepEqual(storage.replay(),{status:'incomplete'});
 const away=productInstructionSession({id:'US-OWN-17'},{replayPath:join(dir,'away.jsonl')});
 assert.deepEqual(away.replay(),{status:'incomplete'});
 await away.close();
 assert.deepEqual(away.replay(),{status:'incomplete'});
});
for(const dataClass of ['minor','adult'])test(`actual replies transitions/checkpoint/action parity ${dataClass}`,async t=>{
 const f=fixture(t,dataClass);f.heard();await until(()=>{f.host.snapshot(body);return f.events.some(e=>e.kind==='mc.result'&&e.payload.code==='shown'&&e.payload.evidence.shown==='I moved the block.');});
 const tape=f.finish();assert.equal(f.calls(),1);
 assert.deepEqual(f.sent.map(a=>a.kind),['mc.reply','mc.goto','mc.dig','mc.goto','mc.place','mc.reply']);
 assert.equal(tape.header.initial_memory.policy.data_class,dataClass);
 assert.equal(tape.steps.filter(s=>s.event.kind==='llm.reply').length,1);
 assert.deepEqual(replayMind(tape,{body}),{status:'passed',steps:tape.steps.length});
 assert.deepEqual(replayMind(tape,{body,step:(e,m)=>{const out=ownerRepliesStep(e,m);out.actions=[];return out;}}),{status:'diverged',step:1,field:'actions'});
 assert.deepEqual(replayMind(tape,{body,step:(e,m)=>{const out=ownerRepliesStep(e,m);out.memory.sequence++;return out;}}),{status:'diverged',step:1,field:'memory'});
 const m=structuredClone(tape.header.initial_memory);m.policy.mode='blocklist-moderation';assert.throws(()=>ownerRepliesStep(tape.steps[0].event,m),/policy/);
});
for(const kind of ['mc.dig','mc.place'])test(`status precedes held ${kind} receipt in lossless order`,async t=>{
 let release,held;const f=fixture(t);const deliver=f.options.deliver;
 // Construct a second host before the first has received anything.
 f.host.close();const h=new OwnerRepliesMindHost({...f.options,async deliver(a){if(a.kind===kind){held=a;return new Promise(r=>{release=()=>deliver(a).then(r);});}return deliver(a);}});
 t.after(()=>h.close());const heard=text=>h.receive({method:'mc.heard',params:{body,seq:Date.now(),data:{player:f.c.owner,data_class:'minor',text,owner_pos:from,looking_at:null}}},f.c.custody);
 heard('Pip, move source to target');await until(()=>release);
 heard('Pip, status');const text=kind==='mc.dig'?'Blocks placed: 0/1; source dug: 0/1.':'Blocks placed: 0/1; source dug: 1/1.';
 await until(()=>f.sent.some(a=>a.payload?.text===text));await release();
 await until(()=>f.events.some(e=>e.kind==='mc.result'&&e.payload.evidence?.shown==='I moved the block.'));
 h.close();f.capture.finish();const tape=readTape(f.path);
 const status=tape.steps.findIndex(s=>s.actions.some(a=>a.payload?.text===text));
 const receipt=tape.steps.findIndex(s=>s.event.correlation_id===held.correlation_id&&s.event.kind==='mc.result');
 assert.ok(status>=0&&receipt>status);assert.equal(f.calls(),1);assert.equal(replayMind(tape,{body}).status,'passed');
});
test('detached observer cannot rewrite actions or memory',async t=>{
 const f=fixture(t,'minor',{observeTransition(e,b,out){e.kind='foreign';b.body='foreign';out.actions.length=0;out.memory.body='foreign';}});
 f.heard();await until(()=>f.sent.some(a=>a.kind==='mc.place'));assert.equal(f.host.snapshot(body).body,body);
});
for(const stage of ['input','reply'])test(`observer write failure at ${stage} fences all later dispatch`,async t=>{
 let observed=0;const f=fixture(t,'minor',{observeTransition(e){observed++;if(stage==='input'||e.kind==='llm.reply')throw Error('disk full');}});
 if(stage==='input')assert.throws(()=>f.heard(),/disk full/);else{f.heard();await until(()=>{try{f.host.snapshot(body);return false;}catch{return true;}});}
 assert.equal(f.sent.length,0);const n=observed;f.heard();assert.equal(observed,n);
});
for(const reject of [false,true])test(`late model ${reject?'rejection':'success'} cannot touch sealed capture`,async t=>{
 let settle;const f=fixture(t,'minor',{port:{dispatch:()=>new Promise((resolve,rejectFn)=>{settle=reject?rejectFn:resolve;})}});
 f.heard();await until(()=>settle);const tape=f.finish(),n=f.events.length;
 settle(reject?Error('late failure'):{kind:'llm.reply',correlation_id:tape.steps[0].actions[0].correlation_id,payload:{reply:grounded}});
 await new Promise(r=>setImmediate(r));assert.equal(f.events.length,n);assert.equal(f.sent.length,0);assert.equal(replayMind(readTape(f.path),{body}).status,'passed');
});
test('unsent text retirement is a real checkpoint transition',async t=>{
 const f=fixture(t,'minor',{deliver:async()=>({kind:'host.suppressed'})});f.heard();
 await until(()=>f.events.some(e=>e.kind==='host.retire-text'));
 const tape=f.finish();assert.equal(replayMind(tape,{body}).status,'passed');
 assert.ok(tape.steps.some(s=>s.event.kind==='host.retire-text'&&s.actions.length===0));
});
for(const reject of [false,true])test(`late physical receipt ${reject?'rejection':'success'} cannot touch sealed capture`,async t=>{
 let settle,action;const f=fixture(t);f.host.close();
 const deliver=f.options.deliver;
 const h=new OwnerRepliesMindHost({...f.options,deliver(a){
  if(a.kind==='mc.goto'){action=a;return new Promise((resolve,rejectFn)=>{settle=reject?rejectFn:resolve;});}
  return deliver(a);
 }});t.after(()=>h.close());
 h.receive({method:'mc.heard',params:{body,seq:1,data:{player:f.c.owner,data_class:'minor',text:'Pip, move source to target',owner_pos:from,looking_at:null}}},f.c.custody);
 await until(()=>settle);h.close();f.capture.finish();const n=f.events.length;
 settle(reject?Error('late receipt'):f.result(action,'arrived',{pos:from}));
 await new Promise(r=>setImmediate(r));assert.equal(f.events.length,n);assert.equal(replayMind(readTape(f.path),{body}).status,'passed');
});
for(const mode of ['close','revoke'])test(`observer ${mode} fences effects after detached capture`,async t=>{
 let h;const f=fixture(t);f.host.close();
 h=new OwnerRepliesMindHost({...f.options,observeTransition(){if(mode==='close')h.close();else f.c.custody='revoked';}});t.after(()=>h.close());
 h.receive({method:'mc.heard',params:{body,seq:1,data:{player:f.c.owner,data_class:'minor',text:'Pip, move source to target',owner_pos:from,looking_at:null}}},f.c.custody);
 await new Promise(r=>setImmediate(r));assert.equal(f.sent.length,0);assert.equal(f.calls(),0);
});
