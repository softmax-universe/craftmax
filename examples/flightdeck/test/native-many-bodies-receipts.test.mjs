import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { NativeManyBodies } from '../native-many-bodies.mjs';

const surface = body => 'surface:' + createHash('sha256').update(body).digest('hex');
for (const status of ['done', 'failed', 'rejected', 'cancelled', 'timed_out']) {
  test(`native parcels settle ${status} only with a terminal adapter receipt`, async () => {
    const workers = ['Pip', 'Dot'].map(body => ({ body, epoch: 0, current: () => true,
      advertisedOps: ['mc.fill_area'] }));
    const receipts = [], commands = [];
    const brain = { env: { CRAFTMAX_WORLD: 'world' }, async many(op, args) {
      if (op === 'submit') commands.push(...args.parcels.map((parcel, i) => ({ worker: workers[i].body,
        attempted: false, action: { id: parcel.id, capability: 'body.work', args: {
          assignment: { body: surface(workers[i].body), parcel },
        } } })));
      if (op === 'commands') return commands;
      if (op === 'receipt') receipts.push(args);
      if (op === 'memory') return receipts.map(receipt => ({ receipt: receipt.receipt }));
      if (op === 'step') return { stepped: false };
    } };
    const host = new NativeManyBodies({ brain, workers: () => workers });
    host.installation = { workers, byCog: new Map(workers.map(w => [w.body, w])),
      config: { brain: { fast: 'fast' } } };
    host.execute = async worker => ({ id: `adapter-${worker.body}`, source: 'adapter', result: { status } });
    const outcome = await host.run(workers[0], {}, 'mc.fill_area',
      { x: 1, x2: 2, y: 64, y2: 64, z: 1, z2: 1 }, [], 0);
    const terminal = status !== 'timed_out';
    assert.equal(receipts.length, terminal ? 2 : 0);
    assert.equal(host.inFlight.size, terminal ? 0 : 2);
    assert.equal(host.reservations.length, terminal ? 0 : 2);
    assert.equal(workers.some(w => w.needsRecovery), !terminal);
    assert.equal(outcome.result.status, status);
    assert.deepEqual(outcome.result.evidence.parcels.map(p => p.receipt_id), ['adapter-Pip', 'adapter-Dot']);
  });
}
