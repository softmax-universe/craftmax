import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Connector } from '../index.mjs';
import { decodeFrame, parseFrame } from '../security.mjs';
import { validateMessage } from '../../driver/src/schema.mjs';
import { endpoint, until, bodyId } from './endpoint.mjs';

const incident = JSON.parse(readFileSync(new URL('../../docs/evidence/reconnect-area-cap/incident.json', import.meta.url)));
const clears = incident.actions.filter(a => a.op === 'mc.clear_area');

test('recorded receipts formerly over 96 cells fit the configured 2000-cell contract', () => {
  assert.equal(clears.length, 6);
  for (const a of incident.actions) {
    const frame = Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: a.id, result: a.result }));
    assert.doesNotThrow(() => parseFrame(frame));
    assert.equal(validateMessage('to_runtime', JSON.parse(frame), { op: a.op }).ok, true);
    assert.deepEqual(decodeFrame(frame, false, a.op), JSON.parse(frame));
  }
  const oversized = structuredClone(clears[0].result);
  oversized.evidence.skipped = Array.from({length: 2001}, () => clears[0].result.evidence.skipped[0]);
  assert.equal(validateMessage('to_runtime', {jsonrpc:'2.0', id:'oversized', result:oversized}, {op:'mc.clear_area'}).ok, false);
});

test('maximum configured area receipt crosses Connector framing intact; over-budget data stays rejected', async t => {
  const e = await endpoint(t, {ops:['mc.fill_area']});
  const block = 'minecraft:' + 'a'.repeat(54);
  const expected = {status:'done', code:'area_filled', note:'', evidence:{
    changed:Array.from({length:2000}, (_, i) => ({pos:{x:-30000000+i,y:2047,z:-30000000},from:block,to:block})),
    skipped:[], completed:2000,
  }};
  const frame = Buffer.from(JSON.stringify({jsonrpc:'2.0',id:'maximum',result:expected}));
  assert.ok(frame.length > 65536);
  assert.doesNotThrow(() => decodeFrame(frame, false, 'mc.fill_area'));
  assert.throws(() => parseFrame(Buffer.alloc(1024*1024+1)), /wire frame limit/);
  e.respond = (ws,m) => ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:expected}));
  const c = new Connector({servers:[e.config]});t.after(() => c.stop());c.start();
  await until(() => c.routes.has(bodyId(1)));
  const result = await c.act('mc.fill_area',bodyId(1),{x:0,y:1,z:0,x2:1999,y2:1,z2:0,block:'minecraft:dirt'});
  assert.deepEqual(result.result,expected);
  assert.equal(e.applications.length,1);
});

test('real socket replay delivers the recorded receipt without reconnect or uncertain replay', async t => {
  const e = await endpoint(t, {ops:['mc.clear_area']});
  const recorded = clears[1];
  e.respond = (ws, m) => ws.send(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: recorded.result }));
  const statuses = [], c = new Connector({ servers: [e.config], random: () => 0 });
  t.after(() => c.stop()); c.on('status', s => statuses.push(s)); c.start();
  await until(() => c.routes.has(bodyId(1)));
  const result = await c.act(recorded.op, bodyId(1), recorded.args);
  assert.deepEqual(result.result, recorded.result);
  assert.equal(statuses.some(s => s.state === 'backoff'), false);
  assert.equal(e.applications.length, 1);
});
