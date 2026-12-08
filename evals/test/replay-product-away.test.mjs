// Synthetic transports prove host/capture contracts, not real Paper evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,statSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {AwayBuildHost} from '../../driver/src/away-build-host.mjs';
import {initialAwayMemory} from '../../minds/away/index.js';
import {body,configuration,endpoint} from '../../minds/test-support/recovery-endpoint.js';
import {productAwayCapture,productAwayStep} from '../replay/product-away.mjs';
import {readTape,replayMind} from '../replay/mind.mjs';
import {storyBinding,replayCensus} from '../replay/story-census.mjs';

const tick=()=>new Promise(resolve=>setImmediate(resolve));
const job=()=>structuredClone(configuration('build').event.payload);
const context=()=>({custody:'current',online:true,away_work:'on',data_class:'minor',ops:['mc.query','mc.goto','mc.take','mc.view_container','mc.place','mc.store','mc.reply','mc.stop']});
const state=online=>({method:'mc.state',params:{body,data:{pos:{x:0,y:78,z:0},owner:{online,away_work:'on'}}}});
function pathFor(t){
 const dir=mkdtempSync(join(tmpdir(),"product away ' capture-"));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 return join(dir,'tape.jsonl');
}
function rig(t,{observe,deliver,dataClass='minor'}={}){
 const file=pathFor(t),capture=productAwayCapture(file),c={...context(),data_class:dataClass},ep=endpoint('build'),transitions=[];
 const host=new AwayBuildHost({body,context:()=>c,
  observeTransition(event,before,actual){
   assert.deepEqual(productAwayStep(event,before),actual);
   capture.observeTransition(event,before,actual);
   transitions.push(structuredClone({event,before,actual}));
   observe?.(event,before,actual);
  },deliver:deliver??(async a=>ep.apply(a))});
 t.after(()=>host.close());
 return {host,file,capture,c,ep,transitions,finish(){host.close();capture.finish();return readTape(file);}};
}

test('OWN17 current product instruction binding and census use product-away, not a reference or script',()=>{
 const story={id:'US-OWN-17',fixture:'paper-product-instruction'};
 assert.deepEqual(storyBinding(story),{fixture:story.fixture,mode:'mind',mind:'product-away'});
 assert.deepEqual(replayCensus([story]),[{id:story.id,fixture:story.fixture,mode:'mind',mind:'product-away'}]);
 assert.throws(()=>storyBinding({...story,fixture:'paper-product-job'}),/not inventoried/);
});
for(const dataClass of ['minor','adult'])test(`actual product away checkpoint, normalized inputs, controls and exact output replay (${dataClass})`,async t=>{
 let settle,first;
 const ep=endpoint('build');
 const f=rig(t,{dataClass,deliver(a){
  if(!first){first=a;return new Promise(resolve=>{settle=()=>resolve(ep.apply(a));});}
  return Promise.resolve(ep.apply(a));
 }});
 const work=f.host.start(job());await tick();
 assert.equal(first.kind,'mc.query');
 f.c.online=false;f.host.receive(state(false));settle();await work;await f.host.flush();
 assert.equal(f.host.snapshot().core.job.status,'done');
 assert.equal(ep.sent.filter(a=>a.kind==='mc.reply').length,0);
 f.c.online=true;f.host.receive(state(true));await f.host.flush();
 assert.equal(f.host.snapshot().policy.summary.status,'shown');
 assert.equal(ep.sent.filter(a=>a.kind==='mc.reply').length,1);
 assert.equal(ep.sent.at(-1).payload.text,'Build complete: 8 / 8 cells verified.');
 const tape=f.finish();
 assert.equal(tape.header.mind,'product-away');
 assert.deepEqual(tape.header.initial_memory,{body,state:initialAwayMemory(body),control:null});
 assert.deepEqual(tape.steps.map(s=>s.event),f.transitions.map(s=>s.event));
 assert.equal(tape.steps[0].event.kind,'away.context');
 assert.equal(tape.steps[1].event.kind,'job.start');
 assert.match(tape.steps[1].event.payload.id,/^[0-9a-f-]{36}$/);
 assert.ok(tape.steps.some(s=>s.event.kind==='mc.result'&&s.event.payload.code==='shown'));
 assert.ok(f.transitions.some(s=>s.actual.memory.control.dropText));
 for(let i=1;i<f.transitions.length;i++)assert.deepEqual(f.transitions[i].before,f.transitions[i-1].actual.memory);
 assert.ok(tape.steps.every(s=>['away.context','job.start','mc.state','mc.result'].includes(s.event.kind)));
 assert.deepEqual(replayMind(tape,{body}),{status:'passed',steps:f.transitions.length});
 for(const field of ['actions','memory'])assert.deepEqual(replayMind(tape,{body,step(event,memory){
  const out=productAwayStep(event,memory);
  if(field==='actions')out.actions.push({kind:'mc.stop',body,payload:{}});
  else out.memory.control.discard=!out.memory.control.discard;
  return out;
 }}),{status:'diverged',step:1,field});
 assert.equal(statSync(f.file).mode&0o777,0o600);
 assert.equal(statSync(join(f.file,'..')).mode&0o777,0o700);
 const replay=spawnSync('/bin/sh',['-c',f.capture.info().command],{cwd:'/',encoding:'utf8',env:{...process.env,NODE_OPTIONS:`--require=${new URL('../../minds/test-support/no-network.cjs',import.meta.url).pathname}`}});
 assert.equal(replay.status,0,replay.stderr);
 assert.deepEqual(JSON.parse(replay.stdout),{status:'passed',steps:f.transitions.length});
});

test('observer arguments are detached through constructor, dispatch, memory and policy controls',async t=>{
 const f=rig(t,{observe(event,before,actual){
  event.kind='foreign';event.body='foreign';before.body='foreign';before.state.core.body='foreign';
  actual.actions.length=0;actual.memory.body='foreign';actual.memory.state.core.body='foreign';actual.memory.control.discard=true;
 }});
 await f.host.start(job());
 assert.equal(f.host.snapshot().core.body,body);
 assert.equal(f.host.snapshot().core.job.status,'done');
 assert.ok(f.ep.sent.some(a=>a.kind==='mc.place'));
 assert.equal(replayMind(f.finish(),{body}).status,'passed');
});

test('constructor observer failure throws without dispatch',()=>{
 let sent=0;
 assert.throws(()=>new AwayBuildHost({body,context,observeTransition(){throw Error('disk full');},deliver(){sent++;}}),/disk full/);
 assert.equal(sent,0);
});
test('start observer failure poisons before any effects',async()=>{
 let sent=0;
 const h=new AwayBuildHost({body,context,observeTransition(e){if(e.kind==='job.start')throw Error('disk full');},deliver(){sent++;}});
 assert.throws(()=>h.start(job()),/disk full/);
 await assert.rejects(h.flush(),/disk full/);assert.equal(sent,0);h.close();
});
for(const stage of ['mc.state','mc.result'])test(`${stage} capture failure latches for flush and fences subsequent effects`,async()=>{
 let sent=0,settle,observed=0;
 const h=new AwayBuildHost({body,context,observeTransition(e){observed++;if(e.kind===stage)throw Error('disk full');},deliver(a){sent++;return new Promise(resolve=>{settle=()=>resolve({kind:'mc.result',body,correlation_id:a.correlation_id,payload:{status:'done',code:'queried',evidence:{what:'inventory',inventory:[]}}});});}});
 const work=h.start(job());const rejected=assert.rejects(work,/disk full/);await tick();
 if(stage==='mc.state')h.receive(state(false));
 settle();await rejected;await assert.rejects(h.flush(),/disk full/);
 const n=observed;h.receive(state(true));assert.equal(observed,n);assert.equal(sent,1);h.close();
});
for(const reject of [false,true])test(`promise observer ${reject?'rejection':'resolution'} cannot commit or dispatch`,async()=>{
 let sent=0,settle;
 const h=new AwayBuildHost({body,context,observeTransition(e){if(e.kind==='job.start')return new Promise((resolve,rejectFn)=>{settle=()=>reject?rejectFn(Error('late rejection')):resolve();});},deliver(){sent++;}});
 assert.throws(()=>h.start(job()),/synchronous/);settle();await tick();
 await assert.rejects(h.flush(),/synchronous/);assert.equal(sent,0);h.close();
});
for(const method of ['start','receive'])test(`caught reentrant observer ${method} still poisons pre-effect commit`,async()=>{
 let h,sent=0;
 h=new AwayBuildHost({body,context,observeTransition(e){if(e.kind==='job.start')try{if(method==='start')h.start(job());else h.receive(state(false));}catch{}},deliver(){sent++;}});
 assert.throws(()=>h.start(job()),/reentrant/);await assert.rejects(h.flush(),/reentrant/);assert.equal(sent,0);h.close();
});
for(const mode of ['close','revoke'])test(`observer ${mode} fences pre-effect delivery`,async()=>{
 let h,sent=0;const c=context();
 h=new AwayBuildHost({body,context:()=>c,observeTransition(e){if(e.kind==='job.start'){if(mode==='close')h.close();else c.custody='revoked';}},deliver(){sent++;}});
 assert.throws(()=>h.start(job()),/closed|custody/);await assert.rejects(h.flush(),/closed|custody/);assert.equal(sent,0);h.close();
});
for(const reject of [false,true])test(`late receipt ${reject?'rejection':'success'} after close leaves sealed capture unchanged`,async t=>{
 let settle;const f=rig(t,{deliver(a){return new Promise((resolve,rejectFn)=>{settle=()=>reject?rejectFn(Error('late receipt')):resolve({kind:'mc.result',body,correlation_id:a.correlation_id,payload:{status:'done',code:'queried',evidence:{what:'inventory',inventory:[]}}});});}});
 const work=f.host.start(job());await tick();
 // A rejection may be reported by flush, but must never append another input.
 const completed=work.catch(()=>{});
 const tape=f.finish(),info=f.capture.info(),raw=readFileSync(f.file,'utf8'),n=f.transitions.length;
 settle();await completed;await tick();f.host.receive(state(false));
 assert.deepEqual(f.capture.info(),info);assert.equal(f.transitions.length,n);assert.equal(readFileSync(f.file,'utf8'),raw);
 assert.deepEqual(replayMind(tape,{body}),{status:'passed',steps:n});
});

test('fixed product reducer rejects foreign event, wrapper and nested core body',()=>{
 const memory={body,state:initialAwayMemory(body),control:null};
 const event={kind:'away.context',body,payload:{online:true,away_work:'on'}};
 assert.throws(()=>productAwayStep({...event,body:'foreign'},memory),/body|foreign|invalid/);
 assert.throws(()=>productAwayStep(event,{...memory,body:'foreign'}),/body|foreign|invalid/);
 const nested=structuredClone(memory);nested.state.core.body='foreign';
 assert.throws(()=>productAwayStep(event,nested),/body|foreign|invalid/);
});
test('capture disabled remains opt-in',()=>{
 const capture=productAwayCapture();assert.equal(capture.observeTransition,undefined);
 capture.finish();assert.equal(capture.info(),undefined);
});
for(const field of ['actions','memory'])test(`capture ${field} mismatch poisons tape and blocks effects`,async t=>{
 const file=pathFor(t),capture=productAwayCapture(file);let sent=0;
 const h=new AwayBuildHost({body,context,observeTransition(event,before,actual){
  if(event.kind==='job.start'){
   if(field==='actions')actual.actions=[];else actual.memory.control.discard=!actual.memory.control.discard;
  }
  capture.observeTransition(event,before,actual);
 },deliver(){sent++;}});
 assert.throws(()=>h.start(job()),/capture|mismatch|binding/);await assert.rejects(h.flush(),/capture|mismatch|binding/);
 capture.finish();assert.equal(capture.info().status,'invalid');assert.equal(capture.info().command,undefined);
 assert.throws(()=>readTape(file),/incomplete/);assert.equal(sent,0);h.close();
});
