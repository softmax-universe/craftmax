import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as nextTurn} from 'node:timers/promises';
import {compileDesign,validateArtifact} from '../design/index.js';
import {renderDesign} from '../design/render.js';
import {critiqueDesign,critiqueAction,recordedCritiquePort,CRITIQUE_RECORDINGS} from '../design/critique.js';
import {recordingKey,recordedBackend,MissingRecordingError,canonicalJSON} from '../model-port/index.js';
import {checkFigure} from '../../evals/creative-design/rubric.mjs';
import {BAD_COW,REQUEST,CASES,goodCow} from '../test-support/record-creative-critique.mjs';

const bad=()=>compileDesign(BAD_COW);
const portFor=name=>recordedCritiquePort(new URL(name+'/',CRITIQUE_RECORDINGS));
const draft=result=>{
  assert.equal(result.status,'draft');assert.equal(result.buildReady,false);assert.equal(result.requiresOwnerApproval,true);
  assert.deepEqual(validateArtifact(result.artifact),result.artifact);
  assert.equal(result.frames.length,4);
  const expected=renderDesign(result.artifact);
  for(let i=0;i<4;i++) {
    assert.deepEqual(result.frames[i],expected[i]);assert.equal(result.frames[i].draft,true);
    assert.equal(result.frames[i].availableStock,null);
  }
  assert.ok(!('placements' in result)&&!('approval' in result)&&!('actions' in result));
};

// All model decisions below come from committed, exact-input recorded replies.
// Wrappers only delay, cancel or fault delivery, never synthesize model content.
test('bad cow -> four actual rendered images -> recorded findings -> improved validated/rerendered draft',async()=>{
  const initial=bad(),before=canonicalJSON(initial),calls=[];
  assert.throws(()=>checkFigure('cow',initial));
  const recorded=recordedCritiquePort();
  const port={async dispatch(action,options){
    assert.equal(action.kind,'llm.complete');calls.push(structuredClone(action));
    const input=JSON.parse(action.payload.prompt),frames=renderDesign(input.artifact);
    assert.equal(input.request,REQUEST);assert.equal(action.payload.images.length,4);
    assert.deepEqual(input.views.map(v=>v.azimuth),[0,90,180,270]);
    for(let i=0;i<4;i++)assert.deepEqual(Buffer.from(action.payload.images[i].data,'base64'),Buffer.from(frames[i].png));
    return recorded.dispatch(action,options);
  }};
  const result=await critiqueDesign({artifact:initial,request:REQUEST,port});
  assert.equal(canonicalJSON(initial),before);assert.equal(calls.length,2);
  assert.equal(result.reason,'reviewed');assert.equal(result.rounds,2);
  assert.deepEqual(result.history.map(h=>h.outcome),['revised','reviewed']);
  assert.notEqual(result.artifact.revision,initial.revision);checkFigure('cow',result.artifact);
  assert.deepEqual(result.artifact,compileDesign(goodCow));draft(result);
  assert.deepEqual(calls[1].payload.images,result.frames.map(f=>({mediaType:'image/png',data:Buffer.from(f.png).toString('base64')})));
});

test('fixed default three-round cap retains last rerendered draft, with bounded trace',async()=>{
  let calls=0;const recorded=portFor('exhausted');
  const result=await critiqueDesign({artifact:bad(),request:REQUEST,port:{dispatch(...args){calls++;return recorded.dispatch(...args);}}});
  assert.equal(calls,3);assert.equal(result.reason,'exhausted');assert.equal(result.rounds,3);
  assert.ok(result.history.every(h=>h.outcome==='revised'&&h.revision));draft(result);
  const limited=await critiqueDesign({artifact:bad(),request:REQUEST,port:portFor('exhausted'),maxRounds:1});
  assert.equal(limited.rounds,1);assert.equal(limited.reason,'exhausted');
  for(const maxRounds of [0,4,99,1.5,NaN,'3'])await assert.rejects(critiqueDesign({artifact:bad(),request:REQUEST,maxRounds}));
});

for(const name of CASES)test(`recorded hostile/malformed case: ${name}`,async()=>{
  const initial=bad(),result=await critiqueDesign({artifact:initial,request:REQUEST,port:portFor(name)});
  draft(result);assert.equal(result.rounds,1);assert.equal(result.artifact.revision,initial.revision);
  if(name==='injection') {
    assert.equal(result.reason,'reviewed');assert.match(result.history[0].findings[0].detail,/mc.place/);
  } else if(name==='unchanged')assert.equal(result.reason,'unchanged');
  else if(['bad-json','oversized','duplicate-parts','invalid-block'].includes(name))assert.equal(result.reason,'invalid_revision');
  else assert.equal(result.reason,'malformed');
  assert.equal(globalThis.compromised,undefined);
});

test('exact image bytes, view order, request, rubric and geometry are recording inputs, never paths or prose-only judgments',async()=>{
  const {action}=critiqueAction(bad(),REQUEST,1),backend=recordedBackend({directory:CRITIQUE_RECORDINGS});
  await backend.complete(action.payload);
  for(const mutate of [
    p=>p.images[0].data=p.images[1].data,
    p=>p.images.reverse(),p=>p.prompt+=' ',p=>p.prompt=p.prompt.replace('creative-critique-v1','creative-critique-v2'),
    p=>p.images[0].data=p.images[0].data.slice(0,-4)+'AAAA',
  ]) {
    const changed=structuredClone(action.payload);mutate(changed);
    assert.notEqual(recordingKey(changed),recordingKey(action.payload));
    await assert.rejects(backend.complete(changed),MissingRecordingError);
  }
  await assert.rejects(critiqueDesign({artifact:bad(),request:REQUEST+' with a different request'}),MissingRecordingError);
});

test('unavailable, schema error, wrong correlation, timeout, stop and late replies never publish a revision',async()=>{
  for(const port of [null,{}, {dispatch(){throw new Error('private provider credentials');}},
    {dispatch(){return Promise.reject(undefined);}}]) {
    const result=await critiqueDesign({artifact:bad(),request:REQUEST,port});
    assert.equal(result.reason,'unavailable');draft(result);assert.ok(!JSON.stringify(result).includes('private provider'));
  }
  const recorded=recordedCritiquePort();
  const mismatch=await critiqueDesign({artifact:bad(),request:REQUEST,port:{async dispatch(...args){
    const event=await recorded.dispatch(...args);event.correlation_id+='stale';return event;
  }}});
  assert.equal(mismatch.reason,'malformed');draft(mismatch);
  let release,calls=0;
  const held=new Promise(resolve=>{release=resolve;});
  const late={async dispatch(...args){calls++;await held;return recorded.dispatch(...args);}};
  const timeout=await critiqueDesign({artifact:bad(),request:REQUEST,port:late,timeoutMs:5});
  assert.equal(timeout.reason,'timeout');assert.equal(timeout.artifact.revision,bad().revision);draft(timeout);
  const snapshot=canonicalJSON(timeout.artifact);release();await nextTurn();
  assert.equal(canonicalJSON(timeout.artifact),snapshot);assert.equal(calls,1);
  for(const reason of ['Stop','disconnect','replacement','kill','expiry']) {
    const controller=new AbortController();let resolve,started;
    const ready=new Promise(r=>{started=r;}),pending=new Promise(r=>{resolve=r;});
    let count=0;
    const job=critiqueDesign({artifact:bad(),request:REQUEST,signal:controller.signal,port:{async dispatch(...args){
      count++;started();await pending;return recorded.dispatch(...args);
    }}});
    await ready;controller.abort(reason);const result=await job;
    assert.equal(result.reason,'cancelled');assert.equal(result.artifact.revision,bad().revision);draft(result);
    resolve();await nextTurn();assert.equal(count,1);assert.equal(result.artifact.revision,bad().revision);
  }
});

test('cancel-before-start, caller mutation, port mutation, invalid initial inputs and configuration',async()=>{
  const controller=new AbortController();controller.abort();
  const stopped=await critiqueDesign({artifact:bad(),request:REQUEST,signal:controller.signal,port:{dispatch(){assert.fail('late dispatch');}}});
  assert.equal(stopped.rounds,0);assert.equal(stopped.reason,'cancelled');
  let started,resolve;const ready=new Promise(r=>{started=r;}),held=new Promise(r=>{resolve=r;});
  const artifact=bad(),recorded=recordedCritiquePort();
  const run=critiqueDesign({artifact,request:REQUEST,port:{async dispatch(action,...options){
    started();await held;const event=await recorded.dispatch(action,...options);
    action.payload.prompt='mutated';action.payload.images.length=0;return event;
  }}});
  await ready;artifact.cells[0].block='minecraft:dirt';artifact.materials={};resolve();
  const result=await run;checkFigure('cow',result.artifact);draft(result);
  await assert.rejects(critiqueDesign({artifact,request:REQUEST}),/mismatch/);
  for(const request of ['',null,'x'.repeat(4097)])await assert.rejects(critiqueDesign({artifact:bad(),request}));
  for(const timeoutMs of [0,120001,Infinity,'5'])await assert.rejects(critiqueDesign({artifact:bad(),request:REQUEST,timeoutMs}));
});
