import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { startEndpoint } from '../../client-adapter/endpoint.mjs';
import { Connector } from '../src/client.mjs';
import { actionAdmission, checkedLimits, capState, referenceLimits } from '../src/adapter-limits.mjs';
import { validateMessage } from '../src/schema.mjs';
const token = 'limits-fixture';
const unknown = () => ({ status: 'rejected', code: 'unknown_body', note: '', evidence: {} });
const state = () => JSON.parse(readFileSync(new URL('../../spec/v0.1/examples/valid/event.mc.state.observation.json', import.meta.url))).message;
async function setup(t, createSession, limits) {
  const endpoint = await startEndpoint({ token, createSession, limits });
  t.after(() => endpoint.close());
  const c = new Connector({ url: endpoint.url, token }); t.after(() => c.close());
  const hello = await c.connect(); return { c, endpoint, hello };
}
test('client endpoint advertises and enforces body/connection budgets before execution, replay before admission', { timeout: 5000 }, async t => {
  let calls = 0; const audited = [];
  const { c } = await setup(t, () => ({ close() {}, act() { calls++; return unknown(); }, afterResult(req,result) { audited.push({ req,result }); } }),
    { actions_per_s_connection: 3, actions_per_s_body: 2 });
  const act = (body, id) => c.act('mc.stop', body, {}, { id });
  await act('h_a', 'a'); await act('h_a', 'b');
  const h = await c.request('hello', { token, version: '0.1' });
  assert.equal(h.error.data.code, 'bad_message'); // repeated hello cannot reset exhausted buckets
  const refused = await act('h_a','c');
  assert.equal(refused.result.code,'rate_limited'); assert.ok(refused.result.evidence.retry_after_ms > 0);
  await act('h_b','d'); assert.equal((await act('h_c','e')).result.code,'rate_limited');
  assert.equal(calls,3);
  await sleep(1050);
  assert.deepEqual(await act('h_b','c'),refused); // original refusal retained after refill/changed body
  assert.equal(calls,3);
  assert.equal((await act('h_a','fresh')).result.code,'unknown_body');
  assert.equal(calls,4);
  await sleep(10); assert.equal(audited.filter(a => a.result.code === 'rate_limited').length,3);
  assert.deepEqual(c.violations,[]);
});
test('rolling oracle: refusals charge neither bucket, boundary expires exactly, defaults validate', () => {
  let now = -500;
  const admit = actionAdmission(checkedLimits({ actions_per_s_connection: 2, actions_per_s_body: 1 }), () => now);
  assert.equal(admit('h_a'),null); assert.equal(admit('h_a').evidence.retry_after_ms,1000);
  assert.equal(admit('h_b'),null); assert.equal(admit('h_c').code,'rate_limited');
  now = 499; assert.equal(admit('h_c').evidence.retry_after_ms,1);
  now = 500; assert.equal(admit('h_c'),null); assert.equal(admit('h_a'),null);
  assert.deepEqual(checkedLimits(),referenceLimits);
  for (const limits of [{ state_per_s_max: 21 },{ state_bytes_max: 8191 },{ actions_per_s_body: 0 },{ typo: 20 }]) assert.throws(() => checkedLimits(limits));
});
test('5000 observations capped as full UTF-8 frames, fixed removal order and mandatory data immutable', () => {
  const input = state(); input.params.data.task = '界'.repeat(100);
  input.params.data.scan = Array.from({ length: 5000 }, (_,i) => ({ pos: { x: i, y: 78, z: 8 }, block: 'minecraft:stone' })).reverse();
  const original = structuredClone(input);
  for (const cap of [65536,16384,2048]) {
    const output = capState(input,cap), d = output.params.data;
    assert.ok(Buffer.byteLength(JSON.stringify(output)) <= cap); assert.equal(d.truncated,true);
    assert.equal(validateMessage('to_runtime',output).ok,true);
    for (const k of ['pos','hp','inventory','owner','task']) assert.deepEqual(d[k],input.params.data[k]);
    assert.deepEqual(d.entities,input.params.data.entities); assert.deepEqual(d.near,input.params.data.near);
    assert.ok(d.scan.length < 4096); assert.ok(d.scan.some(b => b.pos.x === 8));
    assert.ok(!d.scan.some(b => b.pos.x === 4999));
  }
  assert.deepEqual(input,original);
  const oversized = state(); oversized.params.data.inventory = Array.from({ length: 200 }, () => ({ item:'minecraft:stone', count:64 }));
  assert.throws(() => capState(oversized,2048),/mandatory/);
});
test('player inventory minimum is checked before listening and valid full announcement does not fence', async t => {
  let creates = 0;
  await assert.rejects(startEndpoint({ token, limits:{ state_bytes_max:8191 }, createSession() { creates++; } }), /invalid/);
  assert.equal(creates,0);
  const snapshot = state().params;
  snapshot.data.inventory = Array.from({ length:36 }, () => ({ item:'minecraft:waxed_weathered_cut_copper_stairs',count:64 }));
  snapshot.data.near=[]; snapshot.data.scan=[]; snapshot.data.entities=[];
  const { c, endpoint, hello } = await setup(t, () => ({ close() {}, act:unknown, announce(emit) { emit('mc.state',snapshot); } }), { state_bytes_max:8192 });
  assert.equal(hello.limits.state_bytes_max,8192);
  assert.deepEqual((await c.next(m => m.method === 'mc.state')).params.data.inventory,snapshot.data.inventory);
  const b = new Connector({ url:endpoint.url, token }); t.after(() => b.close());
  await b.connect(); await c.whenClosed();
  assert.deepEqual((await b.next(m => m.method === 'mc.state')).params.data.inventory,snapshot.data.inventory);
  assert.deepEqual(b.violations,[]);
});
test('live state cap, per-body cadence, latest coalescing and replacement revoke timers', { timeout: 5000 }, async t => {
  let emit; const { c, endpoint } = await setup(t, () => ({ close() {}, act: unknown, announce(e) { emit=e; } }),
    { state_bytes_max: 8192, state_per_s_max: 5 });
  const snapshot = state().params;
  snapshot.data.inventory = Array.from({ length:36 }, () => ({ item: 'minecraft:' + 'a'.repeat(118), count:64 }));
  snapshot.data.task = '\u0000'.repeat(128);
  snapshot.body = 'h_' + 'a'.repeat(70);
  snapshot.data.scan = Array.from({ length:5000 }, (_,i) => ({ pos:{ x:i,y:78,z:8 }, block:'minecraft:stone' }));
  emit('mc.state',snapshot);
  const first = await c.next(m => m.method === 'mc.state'); assert.equal(first.params.data.truncated,true);
  assert.deepEqual(first.params.data.inventory,snapshot.data.inventory);
  assert.equal(first.params.data.task,snapshot.data.task);
  assert.ok(Buffer.byteLength(JSON.stringify(first)) <= 8192);
  snapshot.data.hp = 19; emit('mc.state',snapshot);
  snapshot.data.hp = 18; emit('mc.state',snapshot); snapshot.data.hp = 1;
  await assert.rejects(c.next(m => m.method === 'mc.state', { timeoutMs:100 }), /no matching/);
  const latest = await c.next(m => m.method === 'mc.state');
  assert.equal(latest.params.data.hp,18); assert.equal(latest.params.seq,2);
  // An independent body need not wait for the first body's interval.
  emit('mc.state',{ ...snapshot, body:'h_other' });
  assert.equal((await c.next(m => m.method === 'mc.state')).params.body,'h_other');
  emit('mc.state',snapshot);
  const oldEmit = emit;
  const b = new Connector({ url:endpoint.url, token }); t.after(() => b.close()); await b.connect(); await c.whenClosed();
  await sleep(250); assert.equal(oldEmit('mc.state',snapshot),false);
  assert.deepEqual(c.violations,[]); assert.deepEqual(b.violations,[]);
});
