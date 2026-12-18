import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {HelperRuntime, CAPS, failureLessons} from '../memory/index.js';
import {projectPlaces, projectNotes, memoryForReader} from '../memory/privacy.js';
import {projectReflections, reflectFailure} from '../memory/reflections.js';
import {auditEpisodicMemory as audit, AUDIT_INPUT_BYTES} from '../memory/episodic-audit.js';
const reader = {readerId:'p_owner'}, tags = {authorId:'p_owner',visibility:'owner_private'};
const pos = {x:10,y:64,z:20};
const raw = 'PRIVATE transcript: first walk, then dig, then place each block';
const bytes = value => Buffer.byteLength(JSON.stringify(value) + '\n');
const fixture = () => ({places:{stash:{...pos,...tags}},notes:[{key:'reply-style',value:'brief',...tags}],
  reflections:[{pos,code:'no_path',occurrences:2,...tags}]});
const temporary = t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'episodic-audit-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true})); return dir;
};

test('measures canonical projections exactly without returning facts or mutating input', () => {
  const input = fixture(), before = structuredClone(input), report = audit(input,{reader});
  const visible = memoryForReader(input,reader);
  for (const [name,value] of Object.entries({places:projectPlaces(input.places),notes:projectNotes(input.notes),reflections:projectReflections(input.reflections)}))
    assert.equal(report.persisted.categories[name].bytes,bytes(value));
  for (const [name,value] of Object.entries({...visible,reflections:failureLessons(input,reader)}))
    assert.equal(report.reader.categories[name].bytes,bytes(value));
  assert.deepEqual(input,before);
  assert.equal(report.passed,true);
  assert.equal(report.persisted.categories.places.count,1);
  assert.equal(report.reader.categories.reflections.count,1);
  assert.ok(!JSON.stringify(report).includes('stash'));
  assert.ok(!JSON.stringify(report).includes('p_owner'));
});

test('real HelperRuntime repeated episodes save/reopen/readMemory preserve facts, not boilerplate', t => {
  const root = temporary(t), helper = 'h_audit';
  let runtime = new HelperRuntime(root,helper,{authorId:tags.authorId});
  runtime.rememberPlace('stash',pos);
  runtime.rememberPreference('material','minecraft:stone');
  runtime.rememberPreference('reply-style','brief');
  let s = runtime.snapshot();
  const event = {kind:'mc.result',correlation_id:'a',payload:{status:'failed',code:'no_path'}};
  const action = {kind:'mc.goto',correlation_id:'a',payload:pos};
  s.reflections = reflectFailure(reflectFailure([],event,action,tags),event,action,tags);
  runtime.store.save(s);
  const baseline = runtime.snapshot(), expected = runtime.readMemory(reader);
  assert.deepEqual(expected,{places:{stash:pos},notes:[{key:'material',value:'minecraft:stone'},{key:'reply-style',value:'brief'}]});
  let finalReport;
  for (let episode = 0; episode < 20; episode++) {
    s = runtime.snapshot();
    s.places.stash.transcript = raw.repeat(episode + 1);
    s.notes.push({key:'procedure',value:raw},{key:'transcript',value:raw});
    s.notes[0].procedure = raw;
    s.reflections[0].raw = raw;
    s.reflections[0].constraint = raw;
    // These fields belong to recovery, not episodic facts. Do not delete them
    // to manufacture a flat total checkpoint size or call them prompt memory.
    s.recovery = {plan:[raw.repeat(episode + 1)]};
    s.outbox = [{kind:'llm.complete',payload:{prompt:raw}}];
    s.core.history = [raw]; s.core.observation = {text:raw};
    runtime.store.save(s);
    runtime = new HelperRuntime(root,helper,{authorId:tags.authorId});
    const reopened = runtime.snapshot();
    assert.deepEqual(runtime.readMemory(reader),expected);
    assert.deepEqual(runtime.readMemory({readerId:'p_other'}),{places:{},notes:[]});
    assert.equal(failureLessons(reopened,reader)[0].constraint,'route_requires_clearance');
    assert.deepEqual(reopened.recovery,s.recovery);
    assert.deepEqual(reopened.outbox,s.outbox);
    assert.deepEqual(reopened.core.history,[]);
    assert.equal(reopened.core.observation,undefined);
    for (const value of [reopened.places,reopened.notes,reopened.reflections,runtime.readMemory(reader)])
      assert.ok(!JSON.stringify(value).includes(raw));
    finalReport = audit(reopened,{reader,baseline});
    assert.equal(finalReport.passed,true);
    assert.equal(finalReport.growth.persistedBytes,0);
    assert.equal(finalReport.growth.readerBytes,0);
  }
  assert.ok(finalReport.inputBytes > audit(baseline,{reader}).inputBytes);
});

test('positive fact growth fails zero budget and passes explicit measured allowance', () => {
  const baseline = fixture(), input = fixture();
  input.places.mine = {...pos,x:11,...tags};
  const report = audit(input,{reader,baseline});
  assert.equal(report.passed,false);
  assert.deepEqual(report.violations,['persisted.growth','reader.growth']);
  const allowance = Math.max(report.growth.persistedBytes,report.growth.readerBytes);
  assert.equal(audit(input,{reader,baseline,maxGrowthBytes:allowance}).passed,true);
  assert.equal(audit(input,{reader,baseline,maxGrowthBytes:allowance-1}).passed,false);
});

test('scope, authorless quarantine and count-one lessons use canonical reader policy', () => {
  const input = fixture();
  input.places.shared = {...pos,...tags,visibility:'plot_shared',plotId:'plot'};
  input.places.legacy = {...pos};
  input.notes.push({key:'reply-style',value:'normal'});
  input.reflections.push({...input.reflections[0],occurrences:1});
  const owner = audit(input,{reader}), other = audit(input,{reader:{readerId:'p_other'}});
  assert.equal(owner.persisted.categories.places.count,3);
  assert.equal(owner.reader.categories.places.count,1);
  assert.equal(owner.reader.categories.notes.count,1);
  assert.equal(owner.reader.categories.reflections.count,1);
  assert.equal(other.reader.categories.places.count,0);
  assert.equal(audit(input,{reader:{readerId:'p_other',plotIds:['plot']}}).reader.categories.places.count,1);
  assert.equal(audit(input).reader.categories.places.count,0);
});

test('unknown fields and procedural boilerplate cannot inflate fact measurements', () => {
  const baseline = fixture(), input = fixture();
  input.transcript = raw; input.procedures = [raw]; input.core = {plan:[raw]}; input.outbox = [raw];
  input.places.stash.raw = raw;
  input.notes.push({key:'procedure',value:raw}); input.reflections[0].constraint = raw;
  const report = audit(input,{reader,baseline});
  assert.equal(report.passed,true);
  assert.equal(report.growth.persistedBytes,0);
  assert.equal(report.growth.readerBytes,0);
  assert.ok(!JSON.stringify(report).includes(raw));
});

test('per-category caps fail instead of truncating places or preferences into a pass', () => {
  const input = {places:{},notes:[]};
  for (let i=0;i<300;i++) input.places[`place_${i}`] = {...pos,...tags};
  input.notes = Array.from({length:100},()=>({key:'material',value:'minecraft:stone',...tags}));
  const report = audit(input,{reader});
  assert.ok(report.persisted.categories.places.bytes > CAPS.places);
  assert.ok(report.persisted.categories.notes.bytes > CAPS.notes);
  assert.ok(report.violations.includes('persisted.places.bytes'));
  assert.ok(report.violations.includes('persisted.notes.bytes'));
});

test('rejects malformed, cyclic, deep, non-JSON and oversized inputs without invoking getters', () => {
  const cyclic = {}; cyclic.self = cyclic;
  let deep = {}; for(let i=0;i<34;i++) deep = {deep};
  const getter = {}; Object.defineProperty(getter,'secret',{enumerable:true,get(){throw new Error('getter executed');}});
  for (const input of [null,[],1,{places:[]},{notes:{}},{reflections:null},cyclic,deep,{x:undefined},{x:NaN},getter,{x:new Date()}])
    assert.throws(()=>audit(input),/Invalid/);
  assert.throws(()=>audit({x:'x'.repeat(AUDIT_INPUT_BYTES)}),/Oversized/);
  assert.throws(()=>audit({x:Array(20001).fill(0)}),/Invalid/);
  assert.throws(()=>audit({x:new Array(1000000000)}),/Invalid/);
  for (const maxGrowthBytes of [-1,NaN,Infinity,1.5,'1',AUDIT_INPUT_BYTES+1])
    assert.throws(()=>audit({}, {maxGrowthBytes}),/Invalid/);
  assert.throws(()=>audit({}, {reader:null}),/Invalid/);
  assert.throws(()=>audit({}, {baseline:null}),/Invalid/);
  let getterCalls = 0;
  class HostArray extends Array {
    get toJSON() { getterCalls++; return () => []; }
  }
  assert.throws(()=>audit({notes:new HostArray()}),/Invalid/);
  assert.throws(()=>audit({}, {reader:{plotIds:new HostArray()}}),/Invalid/);
  assert.equal(getterCalls,0);
});

test('CLI integration: JSON reports, bounded growth, private error handling and no writes', t => {
  const dir = temporary(t), file = path.join(dir,'input.json'), base = path.join(dir,'base.json'), scope = path.join(dir,'reader.json');
  const cli = fileURLToPath(new URL('../memory/episodic-audit.js',import.meta.url));
  const run = (...args) => spawnSync(process.execPath,[cli,...args],{encoding:'utf8',timeout:5000});
  fs.writeFileSync(base,JSON.stringify(fixture())); fs.writeFileSync(scope,JSON.stringify(reader));
  const input = fixture(); input.places.mine = {...pos,...tags};
  const text = JSON.stringify(input); fs.writeFileSync(file,text);
  const args = [file,'--baseline',base,'--reader',scope];
  let result = run(...args);
  assert.equal(result.status,1,result.stderr);
  const report = JSON.parse(result.stdout);
  const limit = Math.max(report.growth.persistedBytes,report.growth.readerBytes);
  result = run(...args,'--max-growth-bytes',String(limit));
  assert.equal(result.status,0,result.stderr);
  assert.equal(JSON.parse(result.stdout).passed,true);
  assert.equal(fs.readFileSync(file,'utf8'),text);
  assert.ok(!result.stdout.includes('stash'));
  for (const extra of [['--bad','secret'],['--reader',scope,'--reader',scope],['--max-growth-bytes','-1'],['--baseline']]) {
    const bad = run(file,...extra); assert.equal(bad.status,2); assert.equal(bad.stdout,'');
  }
  for (const data of ['{"PRIVATE secret":',JSON.stringify({notes:{}}),'x'.repeat(AUDIT_INPUT_BYTES+1)]) {
    fs.writeFileSync(file,data); result = run(file);
    assert.equal(result.status,2); assert.equal(result.stdout,'');
    assert.equal(result.stderr,'Invalid or oversized episodic audit input/arguments\n');
  }
  assert.equal(run(path.join(dir,'missing')).status,2);
  assert.equal(run(dir).status,2);
  if (process.platform !== 'win32') {
    const fifo = path.join(dir,'pipe');
    assert.equal(spawnSync('mkfifo',[fifo]).status,0);
    assert.equal(run(fifo).status,2);
  }
  assert.equal(run().status,2);
});
