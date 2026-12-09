import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Connector } from '../index.mjs';
import { decodeFrame, parseFrame } from '../security.mjs';
import { validateMessage } from '../../driver/src/schema.mjs';
import { endpoint, until, bodyId } from './endpoint.mjs';

const incident = JSON.parse(readFileSync(new URL('../../docs/evidence/reconnect-area-cap/incident.json', import.meta.url)));
const clears = incident.actions.filter(a => a.op === 'mc.clear_area');

test('all six original close-adjacent receipts violate the 96-cell contract, not frame limits', () => {
  assert.equal(clears.length, 6);
  for (const a of incident.actions) {
    const frame = Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: a.id, result: a.result }));
    assert.doesNotThrow(() => parseFrame(frame));
    const v = validateMessage('to_runtime', JSON.parse(frame), { op: a.op });
    assert.equal(v.ok, a.op !== 'mc.clear_area');
    if (a.op === 'mc.clear_area') {
      assert.ok(v.errors.some(e => e.includes('/result/evidence/skipped must NOT have more than 96 items')));
      assert.throws(() => decodeFrame(frame, false, a.op), /invalid wire message/);
    }
  }
});

test('real socket replay of the recorded receipt reproduces protocol-failure; validation must stay strict', async t => {
  const e = await endpoint(t);
  e.announce = (ws, body) => {
    const m = JSON.parse(readFileSync(new URL('../../spec/v0.1/examples/valid/event.body.appeared.json', import.meta.url))).message;
    Object.assign(m.params, { body, seq: ++ws.seq, at: Date.now() });
    m.params.data.capabilities.ops.push('mc.clear_area');
    ws.send(JSON.stringify(m));
  };
  const recorded = clears[1];
  e.respond = (ws, m) => ws.send(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: recorded.result }));
  const statuses = [], c = new Connector({ servers: [e.config], random: () => 0 });
  t.after(() => c.stop()); c.on('status', s => statuses.push(s)); c.start();
  await until(() => c.routes.has(bodyId(1)));
  const result = await c.act(recorded.op, bodyId(1), recorded.args);
  assert.equal(result.source, 'local'); assert.equal(result.result.code, 'disconnected');
  assert.equal(statuses.find(s => s.state === 'backoff').cause, 'protocol-failure');
  assert.equal(e.applications.length, 1); // no uncertain replay
});
