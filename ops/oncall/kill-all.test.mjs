// Destructive, opt-in rehearsal on an owned disposable reference Paper only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { fixture, command, until, serverPos, distance, agree, sleep } from '../../driver/conformance/fixture.mjs';

test('reference kill-all under two-helper movement load; explicit release without replay', {
  skip: process.env.CRAFTMAX_ONCALL_PAPER !== '1', timeout: 60000
}, async t => {
  assert.equal(process.env.MC_HOST, '127.0.0.1', 'owned loopback fixture required');
  assert.ok(process.env.CRAFTMAX_STATE, 'explicit disposable state required');
  let f;
  // Registered first: release/dismiss before the shared fixture closes sockets.
  t.after(async () => {
    if (f?.r && f.o && !f.o.bot._client.ended) {
      await f.r.run('helper release all');
      await command(f.o, '/helper dismiss', 'dismissed');
    }
  });
  f = await fixture(t);
  await command(f.o, '/helper spawn-team Pip', 'spawned');
  const second = await f.c.next(m => m.method === 'body.appeared' && m.params.body !== f.body);
  await until(() => f.o.entities('allay').filter(e => f.o.customName(e) === second.params.data.name).length === 2);
  const extra = f.o.entities('allay').find(e => f.o.customName(e) === second.params.data.name && e.uuid !== f.e.uuid);
  const helpers = [f, { ...f, body: second.params.body, e: extra }];
  const initial = await Promise.all(helpers.map(serverPos));
  const ids = ['oncall-moving-1', 'oncall-moving-2'];
  const tasks = helpers.map((h, i) => h.c.act('mc.goto', h.body,
    { x: 22, y: 100, z: 22 }, { id: ids[i], deadline_s: 15 }));
  for (const [i, h] of helpers.entries()) {
    await until(async () => distance(await serverPos(h), initial[i]) > 0.5);
    await until(() => distance(h.o.entityByUuid(h.e.uuid).position, initial[i]) > 0.5);
  }
  const started = performance.now();
  const cancellations = tasks.map(p => p.then(result => ({ result, ms: performance.now() - started })));
  assert.match(await f.r.run('helper kill all'), /killed all/);
  const cancelled = await Promise.all(cancellations);
  for (const { result, ms } of cancelled) {
    assert.equal(result.result.status, 'cancelled');
    assert.equal(result.result.code, 'killed');
    assert.ok(ms < 1000, `cancellation ${ms}ms exceeds 1000ms`);
  }
  for (const h of helpers) {
    const gone = await h.c.next(m => m.method === 'body.gone' && m.params.body === h.body);
    assert.equal(gone.params.data.reason, 'killed');
  }
  const stopped = await Promise.all(helpers.map(serverPos));
  await sleep(600);
  for (const [i, h] of helpers.entries()) await agree(h, stopped[i], 0.15);
  let refusals = 0;
  for (const h of helpers) {
    // Deliberately hostile conformance probes, not a mind retry policy.
    for (const [op, args] of [['mc.goto', { x: 0, y: 82, z: 0 }], ['mc.reply', { text: 'Must stay suppressed' }], ['mc.stop', {}]]) {
      const response = await h.c.act(op, h.body, args);
      assert.equal(response.result.status, 'rejected');
      assert.equal(response.result.code, 'killed');
      refusals++;
    }
  }
  for (const [i, h] of helpers.entries()) await agree(h, stopped[i], 0.15);
  assert.match(await f.r.run('helper release all'), /released all/);
  for (const h of helpers) await h.c.next(m => m.method === 'body.appeared' && m.params.body === h.body);
  await sleep(600);
  for (const [i, h] of helpers.entries()) await agree(h, stopped[i], 0.15);
  // Fresh explicit actions, never replay the cancelled IDs.
  for (const [i, h] of helpers.entries()) {
    const response = await h.c.act('mc.goto', h.body, { x: 0, y: 82, z: i * 2, r: 1 }, { id: `oncall-fresh-${i}` });
    assert.equal(response.result.status, 'done');
    assert.equal(response.result.code, 'arrived');
    await agree(h, { x: 0, y: 82, z: i * 2 }, 1.05);
  }
  for (const id of ids) await assert.rejects(f.c.next(m => m.id === id, { timeoutMs: 250 }), /no matching message/);
  assert.deepEqual(f.c.violations, []);
  t.diagnostic(JSON.stringify({ scope: 'reference-only', helpers: 2, moving: 2, cancelled: 2,
    cancellation_ms: cancelled.map(r => Number(r.ms.toFixed(3))), killed_refusals: refusals,
    fresh_arrivals: 2, duplicate_results: 0, release_replays: 0, model_calls: 0 }));
});
