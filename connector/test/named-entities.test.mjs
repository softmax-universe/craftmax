import test from 'node:test';
import assert from 'node:assert/strict';
import { Connector } from '../index.mjs';
import { endpoint, until, bodyId } from './endpoint.mjs';

test('dense byte-bounded custom names deliver a terminal entities query without disconnect', async t => {
  const e = await endpoint(t, { hold: true, ops: ['mc.query'] });
  const c = new Connector({ servers: [e.config], minIntervalMs: 1 });
  t.after(() => c.stop()); c.start();
  await until(() => c.health()[0].ready && c.routes.size === 1);
  for (const name of ['😀'.repeat(16), '\\"'.repeat(32)]) {
    await new Promise(resolve => setTimeout(resolve, 250));
    const count = e.applications.length;
    const pending = c.act('mc.query', bodyId(1), { what: 'entities' });
    await until(() => e.applications.length > count);
    const id = e.applications.at(-1).id;
    const entities = Array.from({ length: 128 }, () => ({ kind: 'minecraft:allay',
      entity: 'e_00000000-0000-0000-0000-000000000001', pos: { x: 30000000, y: 320, z: 30000000 }, name }));
    const frame = JSON.stringify({ jsonrpc: '2.0', id, result: {
      status: 'done', code: 'queried', note: '', evidence: { what: 'entities', entities } } });
    assert.ok(Buffer.byteLength(frame) < 65536);
    e.latest.send(frame);
    const receipt = await pending;
    assert.equal(receipt.result.status, 'done');
    assert.equal(receipt.result.evidence.entities.length, 128);
    assert.equal(receipt.result.evidence.entities[0].name, name);
    assert.equal(c.health()[0].ready, true);
  }
});
