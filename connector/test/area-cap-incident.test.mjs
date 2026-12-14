import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Connector } from '../index.mjs';
import { decodeFrame, parseFrame } from '../security.mjs';
import { validateMessage } from '../../driver/src/schema.mjs';
import { endpoint, until, bodyId } from './endpoint.mjs';

const incident = JSON.parse(readFileSync(new URL('../../docs/evidence/reconnect-area-cap/incident.json', import.meta.url)));
const clears = incident.actions.filter(a => a.op === 'mc.clear_area');

// Preserve original incident bytes: these exceeded the old 96-cell wire cap,
// but are valid under the configured-area contract (absolute maximum 2000).
test('original close-adjacent receipts fit the configured-area wire cap, not just frame limits', () => {
  assert.equal(clears.length, 6);
  for (const a of incident.actions) {
    const frame = Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: a.id, result: a.result }));
    assert.doesNotThrow(() => parseFrame(frame));
    assert.equal(validateMessage('to_runtime', JSON.parse(frame), { op: a.op }).ok, true);
    assert.doesNotThrow(() => decodeFrame(frame, false, a.op));
    if (a.op === 'mc.clear_area') assert.ok(a.result.evidence.skipped.length > 96);
  }
});

for (const overCap of [false, true]) {
  test(`real socket receipt ${overCap ? 'over 2000 fails closed without replay' : 'within 2000 is delivered without disconnect'}`, async t => {
    const e = await endpoint(t);
    e.announce = (ws, body) => {
      const m = JSON.parse(readFileSync(new URL('../../spec/v0.1/examples/valid/event.body.appeared.json', import.meta.url))).message;
      Object.assign(m.params, { body, seq: ++ws.seq, at: Date.now() });
      m.params.data.capabilities.ops.push('mc.clear_area');
      ws.send(JSON.stringify(m));
    };
    const recorded = clears[1], receipt = structuredClone(recorded.result);
    if (overCap) receipt.evidence.skipped = Array.from({length:2001}, () => receipt.evidence.skipped[0]);
    e.respond = (ws, m) => ws.send(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: receipt }));
    const statuses = [], c = new Connector({ servers: [e.config], random: () => 0 });
    t.after(() => c.stop()); c.on('status', s => statuses.push(s)); c.start();
    await until(() => c.routes.has(bodyId(1)));
    const result = await c.act(recorded.op, bodyId(1), recorded.args);
    if (overCap) {
      assert.equal(result.source, 'local'); assert.equal(result.result.code, 'disconnected');
      assert.equal(statuses.find(s => s.state === 'backoff').cause, 'protocol-failure');
    } else {
      assert.equal(result.source, 'adapter'); assert.deepEqual(result.result, receipt);
      assert.ok(!statuses.some(s => s.state === 'backoff'));
    }
    assert.equal(e.applications.length, 1); // no uncertain replay
  });
}
