// Synthetic transport negatives below are not Paper walking evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {SmallJobsHost} from '../../driver/src/small-jobs-host.mjs';
import {smallJobsTransition} from '../../driver/src/small-jobs-transition.mjs';
import {StoryCapture} from '../replay/story-capture.mjs';
import {readTape,replayMind} from '../replay/mind.mjs';
import {storyBinding} from '../replay/story-census.mjs';
const body='h_follow';
const context=()=>({custody:'current',owner:'p_owner',ops:['mc.follow','mc.reply','mc.stop'],deadline_s_max:4,pos:{x:0,y:78,z:0},policy:{data_class:'minor',owner_online:true,reply_allowed:true}});
const receipt=(a,code='deadline_reached')=>({kind:'mc.result',body,correlation_id:a.correlation_id,payload:{status:'done',code,evidence:code==='shown'?{shown:a.payload.text}:{pos:{x:2,y:78,z:0}}}});
const tick=()=>new Promise(r=>setImmediate(r));
function capture(t){
 const dir=mkdtempSync(join(tmpdir(),"follow ' capture-"));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const file=join(dir,'tape.jsonl');let c;const inputs=[];
 return {file,inputs,observe(e,b,a){c??=new StoryCapture(file,{body,mind:'small-jobs-product',initialMemory:b});assert.deepEqual(c.advance(e),a);inputs.push(e);},finish(){c.finish();return readTape(file);},info:()=>c.info()};
}
test('OWN14 binds actual small-job product reducer, never helper-core or script',()=>{
 assert.deepEqual(storyBinding({id:'US-OWN-14',fixture:'paper-product-follow'}),{fixture:'paper-product-follow',mode:'mind',mind:'small-jobs-product'});
 assert.throws(()=>storyBinding({id:'US-OWN-14',fixture:'paper-away'}),/not inventoried/);
});
test('exact checkpoint, random acknowledgement, states and repeated deadline receipts replay offline',async t=>{
 const c=capture(t),sent=[];let pending;
 const host=new SmallJobsHost({body,context,observeTransition:c.observe,deliver(a){sent.push(a);if(a.kind==='mc.reply')return Promise.resolve(receipt(a,'shown'));return new Promise(r=>{pending=()=>r(receipt(a));});}});
 assert.equal(host.start({kind:'follow',params:{}}).disposition,'admitted');await tick();
 for(let i=0;i<3;i++){host.receive({method:'mc.state',params:{body,data:{pos:{x:i,y:78,z:0},owner:{online:true}}}},'current');pending();await tick();}
 host.close();const tape=c.finish();
 assert.equal(tape.header.initial_memory.idle,false);assert.equal(tape.header.initial_memory.job,null);
 assert.equal(sent.filter(a=>a.kind==='mc.reply').length,1);assert.equal(sent.filter(a=>a.kind==='mc.follow').length,4);
 assert(sent.filter(a=>a.kind==='mc.follow').every(a=>a.deadline_s===4&&a.payload.seconds===4));
 assert.equal(tape.steps[0].actions[0].correlation_id,c.inputs[0].payload.ack);
 assert.equal(c.inputs.filter(e=>e.payload.event.kind==='mc.result').length,4);
 assert.deepEqual(replayMind(tape,{body}),{status:'passed',steps:c.inputs.length});
 assert.equal(statSync(c.file).mode&0o777,0o600);
 const r=spawnSync('/bin/sh',['-c',c.info().command],{cwd:'/',encoding:'utf8',env:{...process.env,NODE_OPTIONS:`--require=${new URL('../../minds/test-support/no-network.cjs',import.meta.url).pathname}`}});
 assert.equal(r.status,0,r.stderr);assert.deepEqual(JSON.parse(r.stdout),{status:'passed',steps:c.inputs.length});
 for(const field of ['actions','memory'])assert.deepEqual(replayMind(tape,{body,step(e,m){const o=smallJobsTransition(e,m);if(field==='actions')o.actions=[];else o.memory.sequence++;return o;}}),{status:'diverged',step:1,field});
});
test('detached observer cannot rewrite dispatch or memory',()=>{
 const sent=[];const host=new SmallJobsHost({body,context,observeTransition(e,b,o){e.payload.event.payload.kind='wait';b.body='foreign';o.actions.length=0;o.memory.body='foreign';},deliver(a){sent.push(a);return new Promise(()=>{});}});
 host.start({kind:'follow',params:{}});assert.equal(sent[0].kind,'mc.reply');assert.equal(host.snapshot().body,body);host.close();
});
for(const mode of ['throw','close','revoke'])test(`observer ${mode} fences pre-effect dispatch`,()=>{
 let h,current=context(),sent=0;
 h=new SmallJobsHost({body,context:()=>current,observeTransition(){if(mode==='throw')throw Error('disk full');if(mode==='close')h.close();else current={...current,custody:'new'};},deliver(){sent++;return new Promise(()=>{});}});
 if(mode==='throw')assert.throws(()=>h.start({kind:'follow',params:{}}),/disk full/);else h.start({kind:'follow',params:{}});
 assert.equal(sent,0);h.close();
});
for(const reject of [false,true])test(`late receipt ${reject?'rejection':'success'} cannot mutate sealed capture`,async t=>{
 const c=capture(t);let settle;
 const h=new SmallJobsHost({body,context,observeTransition:c.observe,deliver(a){return new Promise((res,rej)=>{settle=()=>reject?rej(Error('late')):res(receipt(a,'shown'));});}});
 h.start({kind:'follow',params:{}});h.close();c.finish();const before=c.info();settle();await tick();
 h.receive({method:'mc.state',params:{body,data:{}}},'current');assert.deepEqual(c.info(),before);assert.equal(c.inputs.length,1);
});
test('receipt capture failure latches fault and fences follow effect',async()=>{
 let calls=0,sent=0;const h=new SmallJobsHost({body,context,observeTransition(){if(++calls===2)throw Error('disk full');},deliver(a){sent++;return Promise.resolve(receipt(a,'shown'));}});
 h.start({kind:'follow',params:{}});await tick();assert.equal(sent,1);assert.throws(()=>h.snapshot(),/disk full/);
});
test('capture refuses unbound small-job admission before effects',()=>{
 const h=new SmallJobsHost({body,context,observeTransition(){},deliver(){assert.fail('dispatch');}});
 assert.throws(()=>h.start({kind:'wait',params:{}}),/supports follow, collect and give only/);h.close();
});
for(const reject of [false,true])test(`async observer ${reject?'reject':'resolve'} cannot dispatch`,async()=>{
 let settle,sent=0;const h=new SmallJobsHost({body,context,observeTransition(){return new Promise((res,rej)=>{settle=()=>reject?rej(Error('late')):res();});},deliver(){sent++;return new Promise(()=>{});}});
 assert.throws(()=>h.start({kind:'follow',params:{}}),/must be synchronous/);settle();await tick();assert.equal(sent,0);
});
for(const receive of [false,true])test(`observer reentrant ${receive?'receive':'start'} latches fault even if caught`,()=>{
 let h,sent=0;h=new SmallJobsHost({body,context,observeTransition(){try{if(receive)h.receive({method:'mc.state',params:{body,data:{}}},'current');else h.start({kind:'follow',params:{}});}catch{}},deliver(){sent++;return new Promise(()=>{});}});
 assert.throws(()=>h.start({kind:'follow',params:{}}),/reentrant/);assert.equal(sent,0);
});
for(const mode of ['timeout','bad-position','offline','stop-failed'])test(`${mode} keeps exact renewal/stop semantics in capture`,async t=>{
 const c=capture(t),sent=[];let resolve;
 const h=new SmallJobsHost({body,context,observeTransition:c.observe,deliver(a){sent.push(a);if(a.kind==='mc.reply')return Promise.resolve(receipt(a,'shown'));return new Promise(r=>{resolve=r;});}});
 h.start({kind:'follow',params:{}});await tick();
 if(mode==='offline'||mode==='stop-failed'){
  h.receive({method:'mc.state',params:{body,data:{pos:{x:0,y:78,z:0},owner:{online:false}}}},'current');
  assert.equal(sent.at(-1).kind,'mc.stop');
  if(mode==='stop-failed'){resolve({kind:'mc.result',body,correlation_id:sent.at(-1).correlation_id,payload:{status:'refused',code:'no',evidence:{}}});await tick();assert(h.snapshot().stop);}
 }else{
  resolve({kind:'mc.result',body,correlation_id:sent.at(-1).correlation_id,payload:{status:'timed_out',code:'deadline',evidence:{pos:mode==='timeout'?{x:2,y:78,z:0}:{x:2.2,y:78,z:0}}}});await tick();
  assert.equal(sent.at(-1).kind,mode==='timeout'?'mc.follow':'mc.stop');
 }
 if(mode!=='timeout')assert.equal(sent.filter(a=>a.kind==='mc.follow').length,1);
 h.close();const tape=c.finish();assert.deepEqual(replayMind(tape,{body}),{status:'passed',steps:c.inputs.length});
});
test('fixed binding rejects nested foreign bodies and invalid acknowledgement',()=>{
 const h=new SmallJobsHost({body,context,deliver(){return new Promise(()=>{});}}),m=h.snapshot();h.close();
 assert.throws(()=>smallJobsTransition({kind:'small-jobs.input',body,payload:{event:{kind:'mc.state',body:'foreign'},ack:null}},m),/invalid/);
 assert.throws(()=>smallJobsTransition({kind:'small-jobs.input',body,payload:{event:{kind:'mc.state',body},ack:'forged'}},m),/invalid/);
});
