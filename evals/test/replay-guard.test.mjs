// Synthetic unit controls only; not Paper qualification evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {GuardMindHost} from '../../driver/src/guard-host.mjs';
import {guardStep} from '../../minds/core/guard.js';
import {StoryCapture} from '../replay/story-capture.mjs';
import {readTape,replayMind} from '../replay/mind.mjs';
import {storyBinding} from '../replay/story-census.mjs';
const body='h_guard',custody='current';
const context=()=>({owner:'p_owner',custody,ops:['mc.reply'],policy:{data_class:'minor',owner_online:true,reply_allowed:true}});
const claim={min:{x:0,y:0,z:0},max:{x:7,y:100,z:7}};
const state=(seq,x=2)=>({method:'mc.state',params:{body,seq,data:{owner:{online:true},entities:[{kind:'minecraft:player',player:'p_guest',pos:{x,y:64,z:2}}]}}});
const receipt=a=>({kind:'mc.result',body,correlation_id:a.correlation_id,payload:{status:'done',code:'shown',evidence:{shown:a.payload.text}}});
test('guard has its real reducer binding, never a script surrogate',()=>{
 assert.deepEqual(storyBinding({id:'US-GOL-03',fixture:'paper-product-guard'}),{fixture:'paper-product-guard',mode:'mind',mind:'helper-guard'});
});
test('exact checkpoints, repeated visit latch and two recorded shown receipts replay',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'guard-replay-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const path=join(dir,'private.jsonl');let capture;const sent=[];
 const host=new GuardMindHost({body,context,claim,observeTransition(e,m,out){capture??=new StoryCapture(path,{body,initialMemory:m,mind:'helper-guard'});assert.deepEqual(capture.advance(e),out);},async deliver(a){sent.push(a);return receipt(a);}});
 for(const [i,x] of [10,2,3,4,10,2,4,10].entries()){host.receive(state(i,x),custody);await host.flush();}
 host.close();capture.finish();const tape=readTape(path);
 assert.equal(sent.length,2);assert.equal(tape.steps.filter(r=>r.event.kind==='mc.result').length,2);
 assert.deepEqual(replayMind(tape,{body}),{status:'passed',steps:10});
 assert.deepEqual(replayMind(tape,{body,step:(e,m)=>{const out=guardStep(e,m);out.memory.extra=true;return out;}}),{status:'diverged',step:1,field:'memory'});
 assert.deepEqual(replayMind(tape,{body,step:(e,m)=>{const out=guardStep(e,m);out.actions=[];return out;}}),{status:'diverged',step:2,field:'actions'});
});
for(const mode of ['throw','close','revoke','mutate'])test(`pre-effect ${mode} cannot inject dispatch`,async()=>{
 let host,c=context(),sent=0;
 host=new GuardMindHost({body,context:()=>c,claim,observeTransition(e,m,out){
  if(mode==='throw')throw Error('disk failed');if(mode==='close')host.close();if(mode==='revoke')c={...c,custody:'new'};
  if(mode==='mutate'){out.actions=[];out.memory.body='foreign';e.body='foreign';m.body='foreign';}
 },async deliver(a){sent++;return receipt(a);}});
 if(mode==='throw'){assert.doesNotThrow(()=>host.receive(state(1),custody));await assert.rejects(host.flush(),/disk failed/);}
 else{host.receive(state(1),custody);await host.flush();}
 assert.equal(sent,mode==='mutate'?1:0);host.close();
});
for(const reject of [false,true])test(`post-close late ${reject?'rejection':'receipt'} cannot write sealed capture`,async()=>{
 let settle,observed=0;
 const host=new GuardMindHost({body,context,claim,observeTransition(){observed++;},deliver:()=>new Promise((yes,no)=>{settle=reject?no:yes;})});
 host.receive(state(1),custody);await Promise.resolve();host.close();
 settle(reject?Error('late'):receipt({correlation_id:'late',payload:{text:'Someone entered your claim.'}}));
 if(reject)await assert.rejects(host.flush(),/late/);else await host.flush();
 host.receive(state(2),custody);assert.equal(observed,1);
});
test('suppressed delivery is recorded as a body-bound non-retry observation',async()=>{
 const events=[];let sent=0;
 const host=new GuardMindHost({body,context,claim,observeTransition(e){events.push(e);},async deliver(){sent++;return {kind:'host.suppressed',logical_id:'guard-1',reason:'text_suppressed'};}});
 host.receive(state(1),custody);await host.flush();host.receive(state(2),custody);await host.flush();host.close();
 assert.equal(sent,1);assert.deepEqual(events[1],{kind:'host.suppressed',logical_id:'guard-1',reason:'text_suppressed',body});
});
test('custody replacement while delivery is pending fences receipt observer',async()=>{
 let c=context(),settle,observed=0;
 const host=new GuardMindHost({body,context:()=>c,claim,observeTransition(){observed++;},deliver:()=>new Promise(resolve=>{settle=resolve;})});
 host.receive(state(1),custody);await Promise.resolve();c={...c,custody:'replacement'};
 settle(receipt({correlation_id:'old',payload:{text:'Someone entered your claim.'}}));
 await host.flush();assert.equal(observed,1);host.close();
});
test('receipt observer failure is retained and fences subsequent observations',async()=>{
 let n=0;const host=new GuardMindHost({body,context,claim,observeTransition(){if(++n===2)throw Error('receipt write failed');},async deliver(a){return receipt(a);}});
 host.receive(state(1),custody);await assert.rejects(host.flush(),/receipt write failed/);
 host.receive(state(2),custody);assert.equal(n,2);
});
