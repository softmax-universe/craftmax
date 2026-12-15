import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {step} from '../core/index.js';
import {blocked,body,done} from '../test-support/core-harness.js';
import {createModelPort,scriptedBackend} from '../model-port/index.js';

const canonical = JSON.parse(readFileSync(new URL('../../spec/v0.1/ops/mc.place.json',import.meta.url)));
const faces = canonical.properties.args.properties.face.enum;
const plan = face => [{kind:'mc.place',payload:{x:4,y:64,z:1,block:'minecraft:stone',face}}];

test('move-block repair grounds placement faces in the canonical operation vocabulary',()=>{
  const out=blocked();
  const request=out.actions.find(a=>a.kind==='llm.complete');
  const placement=request.payload.schema.properties.plan.items.oneOf.find(v=>v.properties.kind.const==='mc.place');
  assert.deepEqual(placement.properties.payload.properties.face.enum,faces);
});

for(const face of faces) test(`canonical ${face} repair waits for Stop then dispatches unchanged`,async()=>{
  let out=blocked();
  const stop=out.memory.stop;
  const request=out.actions.find(a=>a.kind==='llm.complete');
  const port=createModelPort({backend:scriptedBackend(()=>({plan:plan(face)}))});
  const reply=await port.dispatch(request);
  assert.ok(reply.payload.reply,'canonical face must pass the actual model schema');
  out=step({...reply,body},out.memory);
  assert.deepEqual(out.actions,[],'no mutation before Stop acknowledgement');
  assert.equal(out.memory.job.status,'running');
  out=step(done(stop),out.memory);
  assert.deepEqual(out.actions.map(a=>({kind:a.kind,payload:a.payload})),plan(face));
});

for(const face of ['up','down']) test(`noncanonical ${face} repair cannot cross model or reducer admission`,async()=>{
  const out=blocked(),request=out.actions.find(a=>a.kind==='llm.complete');
  const port=createModelPort({backend:scriptedBackend(()=>({plan:plan(face)}))});
  assert.equal((await port.dispatch(request)).payload.error.code,'SCHEMA_VIOLATION');
  const rejected=step({kind:'llm.reply',body,correlation_id:out.memory.model.correlation_id,
    payload:{reply:{plan:plan(face)}}},out.memory);
  assert.equal(rejected.memory.job.status,'needs-help');
  assert.ok(rejected.actions.every(a=>a.kind==='mc.reply'));
});
