import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,statSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {AwayBuildRuntime} from '../../minds/away/runtime.js';
import {body,configuration,endpoint} from '../../minds/test-support/recovery-endpoint.js';
import {StoryCapture} from '../replay/story-capture.mjs';
import {readTape,replayMind,canonical} from '../replay/mind.mjs';
import {awayOutput,referenceAwayStep} from '../replay/away.mjs';
import {storyBinding} from '../replay/story-census.mjs';
const c=configuration('build');
function rig(t,{setting='on',observe}={}) {
 const root=mkdtempSync(join(tmpdir(),"away-replay ' -"));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const file=join(root,'tape.jsonl');let capture;const inputs=[];
 const rt=new AwayBuildRuntime(join(root,'memory'),body,{authorize:()=>true,observeStep:(event,before,actual)=>{
  inputs.push(structuredClone(event));
  capture??=new StoryCapture(file,{body,mind:'reference-away',initialMemory:{body,state:before,control:null}});
  assert.deepEqual(capture.advance({kind:'away.input',body,payload:{input:event,checkpoint:before}}),awayOutput(body,actual));
  observe?.(event,before,actual,rt);
 }});
 rt.connect(c.admission,{online:true,away_work:setting});rt.accept({...c.context,body});rt.accept({...c.event,body});
 const ep=endpoint('build');
 return {rt,ep,file,inputs,get capture(){return capture;},state:online=>rt.observe({owner:{online,away_work:setting}}),drain:()=>rt.drain(a=>ep.apply(a))};
}
test('away binding is explicit reference mind, not helper core, product or script',()=>{
 assert.throws(()=>storyBinding({id:'US-OWN-17',fixture:'paper-away'}),/not inventoried/);
 assert.deepEqual(storyBinding({id:'US-OWN-17',fixture:'paper-product-instruction'}),{fixture:'paper-product-instruction',mode:'mind',mind:'product-away'});
 assert.throws(()=>storyBinding({id:'US-OWN-17',fixture:'paper-product-job'}));
});
test('actual persistent runtime transitions capture normalized inputs, exact parity and guarded replay',async t=>{
 const r=rig(t,{observe:(e,before,out)=>{e.kind='mutated';before.core.body='foreign';out.actions.length=0;}});
 r.state(false);await r.drain();r.state(true);await r.drain();
 assert.equal(r.rt.snapshot().awayPolicy.summary.status,'shown');
 assert.equal(r.ep.sent.filter(a=>a.kind==='mc.reply').length,1);
 r.capture.finish();const tape=readTape(r.file);
 assert.equal(tape.header.mind,'reference-away');assert.equal(statSync(r.file).mode&0o777,0o600);
 assert.deepEqual(replayMind(tape,{body}),{status:'passed',steps:r.inputs.length});
 assert(r.inputs.some(e=>e.kind==='mc.state'&&!e.payload.owner?.online));
 assert(r.inputs.some(e=>e.kind==='mc.result'&&e.payload.code==='shown'));
 assert.equal(r.inputs.some(e=>e.kind.startsWith('llm.')),false);
 const run=spawnSync('/bin/sh',['-c',r.capture.info().command],{cwd:'/',encoding:'utf8',env:{...process.env,NODE_OPTIONS:`--require=${new URL('../../minds/test-support/no-network.cjs',import.meta.url).pathname}`}});
 assert.equal(run.status,0,run.stderr);assert.deepEqual(JSON.parse(run.stdout),{status:'passed',steps:r.inputs.length});
});
test('off departure and late receipt never append post-discard reducer events',async t=>{
 const r=rig(t,{setting:'off'});let entered,resolve,pending;
 const started=new Promise(r=>entered=r),late=new Promise(r=>resolve=r);
 const draining=r.rt.drain(a=>{pending=a;entered();return late;});
 await started;r.state(false);await draining;r.state(true);await r.drain();
 r.capture.finish();const count=r.inputs.length;
 resolve(r.ep.apply(pending));await new Promise(r=>setImmediate(r));
 assert.equal(r.inputs.length,count);assert.deepEqual(replayMind(readTape(r.file),{body}),{status:'passed',steps:count});
});
test('observer failure before receipt commit poisons host, fences further dispatch, keeps incomplete tape',async t=>{
 let fail=false;const r=rig(t,{observe:e=>{if(fail&&e.kind==='mc.result')throw Error('disk failure');}});
 const before=r.rt.snapshot();fail=true;
 await assert.rejects(r.drain(),/disk failure/);
 assert.equal(r.ep.sent.length,1);assert.deepEqual(r.rt.snapshot(),before);
 assert.equal(r.rt.poisoned,true);assert.equal(r.rt.connected,false);
 assert.throws(()=>r.state(true),/fresh authenticated/);assert.throws(()=>readTape(r.file),/incomplete/);
 r.capture.invalidate();r.capture.finish();assert.equal(r.capture.info().command,undefined);
});
test('action, policy control and foreign nested body mutations are detected',async t=>{
 const r=rig(t);r.state(false);await r.drain();r.capture.finish();const tape=readTape(r.file);
 const mutated=(event,memory)=>{const out=referenceAwayStep(event,memory);out.memory.control.dropText=!out.memory.control.dropText;return out;};
 assert.deepEqual(replayMind(tape,{body,step:mutated}),{status:'diverged',step:1,field:'memory'});
 assert.deepEqual(replayMind(tape,{body,step:(e,m)=>{const out=referenceAwayStep(e,m);out.actions.push({kind:'mc.stop',body,payload:{}});return out;}}),{status:'diverged',step:1,field:'actions'});
 assert.throws(()=>referenceAwayStep({kind:'away.input',body,payload:{input:{body:'foreign'},checkpoint:tape.header.initial_memory.state}},tape.header.initial_memory),/foreign/);
 const changed=structuredClone(tape.steps[1].event);changed.payload.checkpoint.policy.sequence+=10;
 const first=referenceAwayStep(tape.steps[0].event,tape.header.initial_memory);
 assert.throws(()=>referenceAwayStep(changed,first.memory),/checkpoint discontinuity/);
 const raw=readFileSync(r.file,'utf8');writeFileSync(r.file,raw.slice(0,-1));assert.throws(()=>readTape(r.file),/incomplete/);
 // The tape is a runtime unit control, not a fabricated Paper story proof.
 assert.equal(typeof canonical(tape.header.initial_memory),'string');
});
