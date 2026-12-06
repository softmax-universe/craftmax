import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, until, sleep, serverPos, distance, agree } from '../../driver/conformance/fixture.mjs';
import { blockViews, setBlock, handViews } from '../../driver/conformance/blocks-fixture.mjs';
import { SmallJobsFixtureHost } from './small-jobs-host.mjs';

const selected = process.env.CRAFTMAX_SMALL_JOB;
const claim = [{ min: { x: -8, y: -64, z: -8 }, max: { x: 7, y: 319, z: 7 } }];
async function host(t, f) {
  const h = new SmallJobsFixtureHost(f, claim);
  // The main test's finally closes the host BEFORE fixture dismisses its body.
  await h.tail; h.check(); return h;
}
async function settled(h, predicate, timeout = 10000) {
  return until(() => { h.check(); return predicate(h.memory); }, timeout);
}
const failures = h => h.results.filter(r => !['done', 'cancelled', 'timed_out'].includes(r.result.status));

test('T-JOB-follow: real owner walks 100 blocks across at least three task deadlines, all three views within six',
  { skip: selected && selected !== 'follow', timeout: 90000 }, async t => {
    const f = await fixture(t), h = await host(t, f);
    let travelled = 0, maxServer = 0, maxClient = 0, samples = 0;
    h.start('follow');
    try {
      await settled(h, m => m.pending?.phase === 'follow');
      for (const [yaw, axis, sign, length] of [[Math.PI / 2, 'x', -1, 20], [0, 'z', -1, 20], [-Math.PI / 2, 'x', 1, 40], [Math.PI, 'z', 1, 20]]) {
        await f.o.bot.look(yaw, 0, true);
        const start = f.o.bot.entity.position.clone();
        f.o.bot.setControlState('forward', true);
        try {
          await until(async () => {
            h.check();
            const server = await serverPos(f), owner = f.o.bot.entity.position;
            const client = f.o.entityByUuid(f.e.uuid)?.position;
            assert.ok(client, 'owner sees the allay');
            const ds = distance(server, owner), dc = distance(client, owner);
            maxServer = Math.max(maxServer, ds); maxClient = Math.max(maxClient, dc); samples++;
            assert.ok(ds <= 6 && dc <= 6, JSON.stringify({ ds, dc, server, owner, axis, sign, job: h.memory.job, pending: h.memory.pending,
              recentResults: h.results.slice(-3) }));
            return sign * (owner[axis] - start[axis]) >= length;
          }, 20000);
        } finally { f.o.bot.clearControlStates(); }
        const end = f.o.bot.entity.position.clone();
        travelled += distance(start, end);
      }
      assert.ok(travelled >= 100, `walked ${travelled}`);
      const renewals = h.results.filter(r => r.action.kind === 'mc.follow' && ['done', 'timed_out'].includes(r.result.status));
      assert.ok(renewals.length >= 3, `completed ${renewals.length} deadlines`);
      for (const r of renewals) assert.ok(r.result.evidence.pos, 'every wire renewal carries actual position');
      assert.ok(h.states.length >= 3);
      const maxWire = Math.max(...h.states.map(s => { assert.ok(s.owner.pos); return distance(s.pos, s.owner.pos); }));
      assert.ok(maxWire <= 6, `wire owner/helper distance ${maxWire}`);
      h.start('wait');
      await settled(h, m => m.job?.kind === 'wait' && m.job.status === 'done' && !m.stop);
      const at = await serverPos(f); await sleep(350); await agree(f, at, 0.15);
      assert.deepEqual(failures(h), []); assert.deepEqual(f.c.violations, []);
      console.log(JSON.stringify({ test: 'T-JOB-follow', travelled, deadlines: renewals.length, samples, maxWire, maxServer, maxClient, result: 'pass' }));
    } finally { f.o.bot.clearControlStates(); await h.close(); }
  });

test('T-JOB-collect: sixteen requested, ten claim logs collected and brought back; foreign log unchanged, shortfall seen by owner',
  { skip: selected && selected !== 'collect', timeout: 120000 }, async t => {
    const f = await fixture(t);
    const logs = [-4, -2, 0, 2, 4].flatMap(x => [-3, 3].map(z => ({ x, y: 78, z })));
    const foreign = { x: 8, y: 78, z: 3 };
    for (const p of [...logs, foreign]) await setBlock(f, p, 'minecraft:oak_log');
    const lines = []; f.o.bot.on('messagestr', text => lines.push(text));
    const h = await host(t, f);
    try {
      h.start('collect', { block: 'minecraft:oak_log', count: 16 });
      await settled(h, m => {
        assert.notEqual(m.job?.status, 'needs-help', JSON.stringify(m));
        return m.job?.kind === 'collect' && m.job.status === 'done';
      }, 100000);
      assert.equal(h.memory.job.collected, 10);
      await handViews(f, { item: 'minecraft:oak_log', count: 10 });
      for (const p of logs) await blockViews(f, p, 'minecraft:air');
      await blockViews(f, foreign, 'minecraft:oak_log');
      await agree(f, f.o.bot.entity.position, 3.5);
      await until(() => lines.some(line => line.includes('10 of 16 oak_log') && line.includes('visible blocks in your claim')));
      const digs = h.results.filter(r => r.action.kind === 'mc.dig');
      assert.equal(digs.length, 10); assert.ok(digs.every(r => r.result.code === 'broken'));
      const inventory = h.results.filter(r => r.action.kind === 'mc.query' && r.action.payload.what === 'inventory');
      assert.deepEqual(inventory.map(r => r.result.evidence.inventory[0]?.count ?? 0), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      assert.deepEqual(failures(h), []); assert.deepEqual(f.c.violations, []);
      // Finish the fixture at wait, not with an infinite idle follow outstanding.
      h.start('wait'); await settled(h, m => m.job?.kind === 'wait' && m.job.status === 'done' && !m.stop);
      console.log(JSON.stringify({ test: 'T-JOB-collect', requested: 16, available: 10, collected: h.results.filter(r => r.action.kind === 'mc.dig').length,
        ownerSawShortfall: true, serverAndClientHeld: 10, outsideUnchanged: true, rejectedActions: failures(h).length, result: 'pass' }));
    } finally { await h.close(); }
  });
