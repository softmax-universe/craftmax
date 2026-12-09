import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { initialMemory } from '../core/index.js';
import { canonicalJSON, createModelPort, scriptedBackend } from '../model-port/index.js';
import { body, start, done, twice, atPlacement, blocked } from '../test-support/core-harness.js';

const reply = (out, plan) => ({ kind: 'llm.reply', body, correlation_id: out.memory.model.correlation_id, payload: { reply: { plan } } });
const alternate = [{ kind: 'mc.place', payload: { x: 4, y: 64, z: 1, block: 'minecraft:stone', face: 'east' } }];
const digest = value => createHash('sha256').update(canonicalJSON(value)).digest('hex');

test('T-MIND-pure: 1,000 recorded steps match golden actions/memory and two byte-identical replays', async () => {
  const rows = (await readFile(new URL('./fixtures/pure-1000.jsonl', import.meta.url), 'utf8')).trim().split('\n').map(JSON.parse);
  assert.equal(rows.length, 1000);
  function replay() {
    let memory = initialMemory(body);
    const output = [];
    for (const row of rows) {
      const out = twice(row.event, memory);
      assert.deepEqual(out.actions, row.actions);
      assert.equal(digest(out.memory), row.memory_sha256);
      output.push(canonicalJSON(out));
      memory = out.memory;
    }
    assert.equal(memory.job.status, 'done');
    assert.equal(memory.seenJobs.length, 200);
    return output.join('\n');
  }
  assert.equal(replay(), replay());
});

// Static local module edges are allowed only inside the recursively scanned core.
// Host ports, recordings and tests remain outside this boundary.
const forbidden = /\b(?:Date|fetch|Promise|async|await|import|require|process|globalThis|setTimeout|setInterval|setImmediate|queueMicrotask|eval|Function|WebAssembly|Atomics|SharedArrayBuffer)\b|Math\s*(?:\.\s*random|\[)|\b(?:fs|crypto|performance)\b|\.\s*then\s*\(/;
function pureSource(source, url, root) {
  // Static JSON is inert data. Keep it confined just like pure JS module edges;
  // dynamic imports, host modules and untyped imports remain forbidden.
  source=source.replace(/^import\s+\w+\s+from\s+'([^']+)'\s+with\s+\{type:\s*'json'\};$/gm,(line,target)=>{
    assert.match(target,/^\.\/[\w./-]+\.json$/);
    assert.ok(new URL(target,url).href.startsWith(root.href),'JSON edge escapes pure core');
    return '';
  });
  return source.replace(/^(?:import|export)\s+\{[\w\s,]+\}\s+from\s+'([^']+)';$/gm, (line, target) => {
    const resolved=new URL(target,url);
    assert.match(target,/^\.\/[\w./-]+\.js$/);
    assert.ok(resolved.href.startsWith(root.href),'module edge escapes pure core');
    return '';
  });
}
test('T-MIND-pure: all core modules pass purity lint; prohibited examples fail', async () => {
  const root=new URL('../core/',import.meta.url);
  async function scan(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const url = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dir);
      if (entry.isDirectory()) await scan(url);
      else if (/\.[cm]?js$/.test(entry.name)) assert.doesNotMatch(pureSource(await readFile(url, 'utf8'),url,root), forbidden, url.pathname);
    }
  }
  await scan(root);
  for(const source of ["import { x } from 'node:fs';", "import { x } from './../model-port/index.js';", "export { x } from './../../../outside.js';"]) assert.throws(()=>pureSource(source,new URL('index.js',root),root));
  assert.doesNotMatch(pureSource("import { haulStep } from './haul.js';",new URL('index.js',root),root),forbidden);
  assert.doesNotMatch(pureSource("import data from './build-palette.json' with {type: 'json'};",new URL('index.js',root),root),forbidden);
  for(const target of ['../outside.json','./../../outside.json','node:fs','./build-palette.js'])
    assert.throws(()=>pureSource(`import data from '${target}' with {type: 'json'};`,new URL('index.js',root),root));
  assert.match(pureSource("import data from './build-palette.json';",new URL('index.js',root),root),forbidden);
  assert.match(pureSource("import('./build-palette.json', {with:{type:'json'}})",new URL('index.js',root),root),forbidden);
  for (const example of ['Date.now()', 'Math.random()', 'fetch(url)', "require('fs')", 'setTimeout(f)', 'async function f() {}', 'new Promise(f)', 'p.then(f)', 'import x from "x"']) assert.match(example, forbidden);
});

test('move-block: exactly one task at a time, expected results and four primitive actions', () => {
  let out = twice(start(), initialMemory(body));
  const kinds = [];
  for (let i = 0; i < 4; i++) {
    kinds.push(out.memory.inFlight.action.kind);
    assert.equal(out.actions.length, 1);
    assert.deepEqual(out.memory.job.expected, out.memory.inFlight.expected);
    assert.deepEqual(twice(start('ignored-while-busy'), out.memory).actions, []);
    out = twice(done(out.memory.inFlight), out.memory);
  }
  assert.deepEqual(kinds, ['mc.goto', 'mc.dig', 'mc.goto', 'mc.place']);
  assert.equal(out.memory.job.status, 'done');
  assert.equal(out.actions[0].kind, 'mc.reply');
  assert.ok(out.memory.history.every(h => h.expected));
  assert.deepEqual(twice(start(), out.memory).actions, []);
});

test('T-MIND-escalate: blocked placement -> one recorded model call, stop barrier, valid new plan', async () => {
  let out = blocked();
  assert.deepEqual(out.actions.map(a => a.kind), ['mc.stop', 'llm.complete']);
  const stopped = done(out.memory.stop);
  const failureId = out.memory.inFlight.action.correlation_id;
  const request = out.actions[1];
  let calls = 0;
  const port = createModelPort();
  const modelReply = { ...await (async () => { calls++; return port.dispatch(request); })(), body };
  out = twice(modelReply, out.memory);
  assert.deepEqual(out.actions, [], 'must not dispatch while old task may still run');
  assert.deepEqual(twice({ kind: 'mc.stuck', body, correlation_id: failureId }, out.memory).actions, [], 'late stuck cannot replace the stop barrier');
  out = twice(stopped, out.memory);
  assert.equal(out.actions[0].kind, 'mc.place');
  assert.equal(out.actions[0].payload.face, 'east');
  assert.equal(out.memory.banned.length, 1);
  assert.equal(calls, 1);
  assert.deepEqual(twice(modelReply, out.memory).actions, []);
  assert.deepEqual(twice({ kind: 'mc.result', body, correlation_id: failureId, payload: { status: 'done' } }, out.memory).actions, []);
  out = twice(done(out.memory.inFlight), out.memory);
  assert.equal(out.memory.job.status, 'done');
  assert.equal(out.memory.history.filter(h => h.action.kind === 'llm.complete').length, 1);
  const places = out.memory.history.filter(h => h.action.kind === 'mc.place');
  assert.equal(places.length, 2);
  assert.notDeepEqual(places[0].action.payload, places[1].action.payload);
});

test('T-MIND-escalate: empty/banned/invalid/changed-job plans and backend failures -> owner help, no retry', async () => {
  for (const plan of [[], [atPlacement().memory.inFlight.action].map(({ kind, payload }) => ({ kind, payload })),
    [{ kind: 'mc.dig', payload: {} }], [{ kind: 'mc.place', payload: { ...alternate[0].payload, x: 99 } }],
    [{ kind: 'mc.goto', payload: { x: 3, y: 64, z: 1, r: 1 } }],
    [...alternate, ...alternate]]) {
    const b = blocked();
    const out = twice(reply(b, plan), b.memory);
    assert.equal(out.memory.job.status, 'needs-help');
    assert.deepEqual(out.actions.map(a => a.kind), ['mc.reply']);
    assert.deepEqual(twice(reply(b, plan), out.memory).actions, []);
  }
  for (const backend of [scriptedBackend(() => { throw Error('backend failed'); }), scriptedBackend(() => ({ plan: 'invalid' }))]) {
    const b = blocked();
    const event = await createModelPort({ backend }).dispatch(b.actions[1]);
    const out = twice({ ...event, body }, b.memory);
    assert.equal(out.memory.job.status, 'needs-help');
  }
});

test('T-MIND-escalate: duplicate stuck/results, stop-before-model ordering and a second surprise never ask twice', () => {
  let out = atPlacement();
  const stuck = { kind: 'mc.stuck', body, correlation_id: out.memory.inFlight.action.correlation_id, payload: {} };
  out = twice(stuck, out.memory);
  assert.deepEqual(twice(stuck, out.memory).actions, []);
  const model = reply(out, alternate);
  out = twice(done(out.memory.stop), out.memory);
  assert.deepEqual(out.actions, []);
  out = twice(model, out.memory);
  assert.equal(out.actions[0].kind, 'mc.place');
  out = twice({ ...stuck, correlation_id: out.memory.inFlight.action.correlation_id }, out.memory);
  assert.deepEqual(out.actions.map(a => a.kind), ['mc.stop', 'mc.reply']);
  assert.equal(out.memory.job.status, 'needs-help');
  assert.equal(out.memory.banned.length, 2);
  assert.equal(out.memory.history.filter(h => h.action.kind === 'llm.complete').length, 1);
});

test('contradicting done evidence, code, missing evidence and position trigger the guard', () => {
  for (const mutate of [e => { e.payload.evidence = {}; }, e => { e.payload.code = 'shown'; }, e => { e.payload.evidence.changed[0].to = 'minecraft:dirt'; }]) {
    const p = atPlacement();
    const event = done(p.memory.inFlight);
    mutate(event);
    assert.deepEqual(twice(event, p.memory).actions.map(a => a.kind), ['mc.stop', 'llm.complete']);
  }
  const p = twice(start(), initialMemory(body));
  const event = done(p.memory.inFlight);
  event.payload.evidence.pos.x += 2;
  assert.equal(twice(event, p.memory).memory.banned.length, 1);
});

test('misrouted/stale events do nothing; body disappearance fences late model replies and tasks', () => {
  const b = blocked();
  assert.deepEqual(twice({ ...reply(b, alternate), body: 'other' }, b.memory).memory, b.memory);
  assert.deepEqual(twice({ kind: 'mc.stuck', body, correlation_id: 'stale' }, b.memory).actions, []);
  const gone = twice({ kind: 'body.gone', body }, b.memory);
  assert.deepEqual(twice(reply(b, alternate), gone.memory).actions, []);
  assert.deepEqual(twice(start('new'), gone.memory).actions, []);
});

test('failed stop holds slot, emits help only once, never starts another job', () => {
  const b = blocked();
  let out = twice(reply(b, alternate), b.memory);
  const failedStop = { ...done(out.memory.stop), payload: { status: 'failed', code: 'interrupted' } };
  out = twice(failedStop, out.memory);
  assert.equal(out.memory.job.status, 'needs-help');
  assert.equal(out.actions[0].kind, 'mc.reply');
  assert.deepEqual(twice(failedStop, out.memory).actions, []);
  assert.deepEqual(twice(start('new'), out.memory).actions, []);
});

test('bans survive subsequent jobs and canonicalize object key ordering', () => {
  let b = blocked();
  b = twice(reply(b, []), b.memory);
  b = twice(done(b.memory.stop), b.memory);
  let out = twice(start('different-job'), b.memory);
  for (let i = 0; i < 3; i++) out = twice(done(out.memory.inFlight), out.memory);
  assert.equal(out.memory.job.status, 'needs-help');
  assert.equal(out.actions[0].kind, 'mc.reply');
  assert.equal(out.memory.history.filter(h => h.action.kind === 'mc.place').length, 1);
});

test('job input rejects unsupported skills, malformed coordinates/material and same source/target', () => {
  for (const overrides of [{ kind: 'haul' }, { params: {} }, { params: { ...start().payload.params, from: { x: 1.5, y: 64, z: 1 } } },
    { params: { ...start().payload.params, block: 'bad' } }, { params: { ...start().payload.params, to: start().payload.params.from } }]) {
    assert.deepEqual(twice(start('bad', overrides), initialMemory(body)).actions, []);
  }
});
