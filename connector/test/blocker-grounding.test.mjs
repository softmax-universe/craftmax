import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
import {request,grade,directory} from '../../evals/blockers/run.mjs';
import {cases,expected,invented} from '../../evals/blockers/cases.mjs';
import {recordingKey} from '../../minds/model-port/index.js';
import {registration} from '../capability-catalog.mjs';

test('historical blocker schema projection never mutates production long-range gaze', () => {
  const limits=sensor=>{
    const snapshot=sensor.value.properties.bodies.items.properties.data.properties.owner.properties.snapshot.properties;
    return ['looking_at','entity'].map(field=>snapshot[field].oneOf[0].properties.distance.maximum);
  };
  const current=()=>registration({routes:new Map()}).sensors.find(s=>s.name==='mc_state');
  assert.deepEqual(limits(current()),[64,64]);
  const historical=JSON.parse(request(cases[0]).prompt).state_sensor;
  assert.deepEqual(limits(historical),[6,6]);
  assert.ok(!('water_surface' in historical.value.properties.bodies.items.properties.data.properties.owner.properties.snapshot.properties));
  assert.ok('water_surface' in current().value.properties.bodies.items.properties.data.properties.owner.properties.snapshot.properties);
  assert.deepEqual(limits(current()),[64,64]);
  const evidence=sensor=>sensor.value.properties.bodies.items.properties.data.properties.evidence;
  assert.ok(evidence(current()));
  assert.equal(evidence(JSON.parse(request(cases[0]).prompt).state_sensor),undefined);
  assert.ok(evidence(current()),'historical projection must not delete production evidence');
});

test('historical blocker operation enum excludes optional hazard ops without changing production', async () => {
  const operations=sensor=>sensor.value.properties.bodies.items.properties.activity.properties.operation.enum;
  const current=()=>operations(registration({routes:new Map()}).sensors.find(s=>s.name==='mc_state'));
  const before=current();
  const projected=operations(JSON.parse(request(cases[0]).prompt).state_sensor);
  const hazardOps=['mc.dig_down','mc.escape_liquid','mc.flee','mc.seal_liquid','mc.to_surface'];
  for(const op of hazardOps) {
    assert.ok(before.includes(op),op);
    assert.ok(!projected.includes(op),op);
  }
  assert.deepEqual(projected,before.filter(op=>!hazardOps.includes(op) && op!=='mc.spawn_entity'));
  const saved=JSON.parse(await readFile(new URL(`${recordingKey(request(cases[0]))}.json`,directory),'utf8'));
  assert.deepEqual(projected,operations(JSON.parse(saved.request.prompt).state_sensor));
  assert.deepEqual(current(),before);
});

test('recorded online/off/active-clear replies name the job; invented settings fail under no-network guard', () => {
  const root=fileURLToPath(new URL('../../',import.meta.url));
  const report=JSON.parse(execFileSync(process.execPath,['evals/blockers/run.mjs'],{
    cwd:root,encoding:'utf8',env:{...process.env,NODE_OPTIONS:`--require=${root}minds/test-support/no-network.cjs`},
  }));
  assert.equal(report.passed,true,JSON.stringify(report));
  assert.equal(report.cases,8);assert.equal(report.accepted,3);assert.equal(report.rejected,5);
});

test('golden grader rejects the incident, appended lies, wrong jobs/IDs and missing cancellation offers', () => {
  assert.equal(grade({text:expected}),true);
  for(const text of [invented,`${expected} Your away_work setting is on.`,
    `${expected} Your follow setting is off.`,expected.replace('clear job','build job'),
    expected.replace('action-clear-pip-1','different-task'),expected.split(' Shall')[0]]) {
    assert.equal(grade({text}),false,text);
  }
});

test('all synthetic recordings have distinct exact full inputs and carry the actual app-owned guidance', async () => {
  const keys=new Set();
  for(const c of cases) {
    const input=request(c),key=recordingKey(input);assert.ok(!keys.has(key));keys.add(key);
    const saved=JSON.parse(await readFile(new URL(`${key}.json`,directory),'utf8'));
    assert.equal(saved.provenance,'authored synthetic; no provider or live model');
    assert.deepEqual(saved.request,input);assert.deepEqual(saved.reply,c.reply);
    const prompt=JSON.parse(input.prompt);
    assert.ok(prompt.guide.includes('Never invent a setting'));
    assert.equal(prompt.state.data.owner.online,true);
    assert.equal(prompt.state.activity.operation,'mc.clear_area');
  }
});
