import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NativeManyBodies } from '../native-many-bodies.mjs';

const box = { x: 1, x2: 3, y: 64, y2: 64, z: 1, z2: 1 };
test('direct effects retain overlap admission until receipt release or confirmed recovery', () => {
  const host = new NativeManyBodies({ brain: {}, workers: () => [] });
  const held = host.admitEffect('Pip', 'mc.fill_area', box);
  assert.ok(held);
  assert.equal(host.admitEffect('Dot', 'mc.clear_area', box), undefined);
  held.release();
  assert.ok(host.admitEffect('Dot', 'mc.clear_area', box));
  host.recovered('Dot');
  assert.ok(host.admitEffect('Pip', 'mc.fill_area', box));
});

test('retired or capability-revoked native workers never submit new parcels', async () => {
  let calls = 0;
  const leader = { body: 'Pip', current: () => true, advertisedOps: ['mc.fill_area'] };
  const sibling = { body: 'Dot', current: () => true, advertisedOps: ['mc.fill_area'] };
  const host = new NativeManyBodies({ brain: { many: () => { calls++; } }, workers: () => [] });
  host.installation = { workers: [leader, sibling] };
  assert.equal(await host.run(leader, {}, 'mc.fill_area', box, [], 0), null);
  host.workers = () => [sibling];
  sibling.advertisedOps = [];
  assert.equal(await host.run(leader, {}, 'mc.fill_area', box, [], 0), null);
  assert.equal(calls, 0);
});

test('confirmed Stop drains with the native surface identity', async () => {
  const assignment = { body: 'surface:native', parcel: { id: 'parcel' } };
  const calls = [];
  const command = { worker: 'worker', attempted: false, action: { id: 'cancel', capability: 'body.cancel', args: { assignment } } };
  const host = new NativeManyBodies({ brain: { async many(op, args) {
    calls.push({ op, args });
    if (op === 'commands') return [command];
    if (op === 'memory') return [];
    if (op === 'step') return { stepped: false };
  } }, workers: () => [] });
  host.installation = { config: { brain: { fast: 'fast' } } };
  host.inFlight.set('Dot', { assignment, command });
  assert.equal(await host.cancelConfirmed('Dot'), true);
  assert.equal(calls.find(c => c.op === 'receipt').args.body, assignment.body);
  assert.equal(host.assigned('Dot'), false);
});
