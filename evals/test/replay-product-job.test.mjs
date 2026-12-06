// Unit transports below are synthetic negatives, NOT real Paper/story evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DirectMindHost} from '../../driver/src/mind-hosts.mjs';
import {StoryCapture} from '../replay/story-capture.mjs';
import {readTape,replayMind} from '../replay/mind.mjs';
import {step} from '../../minds/core/index.js';
import {storyBinding} from '../replay/story-census.mjs';
const body='h_product_job';
const context=()=>({owner:'p_owner',custody:'current',available:true,ops:['mc.reply'],policy:{data_class:'minor',owner_online:true,reply_allowed:true}});
const job=()=>({id:'job-1',kind:'move-block',params:{from:{x:1,y:64,z:1},to:{x:2,y:64,z:1},block:'minecraft:dirt'}});
function setup(t){
 const dir=mkdtempSync(join(tmpdir(),"product-job ' replay-"));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const path=join(dir,'tape.jsonl');let capture;const inputs=[];
 return {path,inputs,observe(event,before,actual){
  capture??=new StoryCapture(path,{body,mind:'helper-core',initialMemory:before});
  inputs.push(event.kind);assert.deepEqual(capture.advance(event),actual);
 },finish(){capture.finish();return readTape(path);},info:()=>capture.info()};
}
const result=(a,code,evidence={})=>({kind:'mc.result',body,correlation_id:a.correlation_id,payload:{status:'done',code,evidence}});
for(const id of ['US-OWN-03','US-OWN-04','US-OWN-06','US-OWN-13'])test(`${id} fixed core binding, never a script surrogate`,()=>{
 assert.deepEqual(storyBinding({id,fixture:'paper-product-job'}),{fixture:'paper-product-job',mode:'mind',mind:'helper-core'});
 assert.throws(()=>storyBinding({id,fixture:'paper-away'}),/not inventoried/);
});
test('direct product transitions preserve normalized state and actual private receipts in order',async t=>{
 const f=setup(t),sent=[];
 const host=new DirectMindHost({body,context,observeTransition:f.observe,async deliver(a){
  sent.push(a);if(a.kind==='mc.goto')return result(a,'arrived',{pos:{x:a.payload.x,y:a.payload.y,z:a.payload.z}});
  if(a.kind==='mc.dig')return result(a,'broken',{changed:[{pos:{x:1,y:64,z:1},from:'minecraft:dirt',to:'minecraft:air'}]});
  if(a.kind==='mc.place')return result(a,'placed',{changed:[{pos:{x:2,y:64,z:1},from:'minecraft:air',to:'minecraft:dirt'}]});
  assert.equal(a.kind,'mc.reply');return result(a,'shown',{shown:a.payload.text});
 }});
 host.receive({method:'mc.state',params:{body,seq:7,data:{pos:{x:0,y:64,z:0}}}});
 const out=await host.start(job());assert.equal(out.status,'done');host.close();const tape=f.finish();
 assert.deepEqual(sent.map(a=>a.kind),['mc.goto','mc.dig','mc.goto','mc.place','mc.reply']);
 assert.deepEqual(f.inputs,['mc.state','job.start',...Array(5).fill('mc.result')]);
 assert.deepEqual(replayMind(tape,{body}),{status:'passed',steps:7});
 assert.deepEqual(replayMind(tape,{body,step:(e,m)=>{const out=step(e,m);if(e.kind==='job.start')out.actions=[];return out;}}),{status:'diverged',step:2,field:'actions'});
 assert.deepEqual(replayMind(tape,{body,step:(e,m)=>{const out=step(e,m);out.memory.extra=true;return out;}}),{status:'diverged',step:1,field:'memory'});
});
test('observer receives detached values and cannot supply actions',async()=>{
 const sent=[];const host=new DirectMindHost({body,context,observeTransition(e,m,out){
  e.payload={};m.body='foreign';out.actions.length=0;out.memory.body='foreign';return {actions:[{kind:'llm.complete'}]};
 },async deliver(a){sent.push(a);return {kind:'host.suppressed'};}});
 await host.start(job());host.close();assert.equal(sent.length,1);assert.equal(sent[0].kind,'mc.goto');
});
for(const mode of ['throw','close','revoke'])test(`pre-effect observer ${mode} fences product dispatch`,async()=>{
 let host,current=context(),sent=0;
 host=new DirectMindHost({body,context:()=>current,observeTransition(){
  if(mode==='throw')throw Error('capture failed');
  if(mode==='close')host.close();else current={...current,custody:'revoked'};
 },async deliver(){sent++;return {kind:'host.suppressed'};}});
 if(mode==='throw')await assert.rejects(host.start(job()),/capture failed/);else await host.start(job());
 assert.equal(sent,0);host.close();
});
for(const reject of [false,true])test(`close fences pending receipt ${reject?'rejection':'success'} before observer and sealed tape`,async t=>{
 const f=setup(t);let settle;
 const host=new DirectMindHost({body,context,observeTransition:f.observe,deliver:()=>new Promise((resolve,rejectFn)=>{settle=reject?rejectFn:resolve;})});
 const pending=host.start(job());const owned= pending.catch(e=>e);
 host.close();const tape=f.finish();
 host.receive({method:'mc.state',params:{body,data:{}}});
 settle(reject?Error('late failure'):result(tape.steps[0].actions[0],'arrived'));
 await owned;assert.deepEqual(f.inputs,['job.start']);assert.equal(f.info().status,'recorded');
 assert.deepEqual(replayMind(readTape(f.path),{body}),{status:'passed',steps:1});
});
test('write failure on a receipt stops every subsequent action',async()=>{
 let calls=0,sent=0;const host=new DirectMindHost({body,context,observeTransition(){if(++calls===2)throw Error('disk full');},async deliver(a){sent++;return result(a,'arrived');}});
 await assert.rejects(host.start(job()),/disk full/);assert.equal(sent,1);
 assert.doesNotThrow(()=>host.receive({method:'mc.state',params:{body,data:{}}})); // closed: no observation or dispatch
 assert.equal(calls,2);host.close();
});
