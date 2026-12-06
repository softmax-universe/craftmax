// Offline verification of timestamped real-Paper evidence. Not a Paper substitute.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
export function verify(events, audits) {
  const identities = events.filter(e => e.kind === 'identity');
  assert.equal(identities.length, 100);
  assert.equal(new Set(identities.map(e => e.body)).size, 100);
  assert.equal(new Set(identities.map(e => e.uuid)).size, 100);
  const servers = [...new Set(identities.map(e => e.server))];
  assert.equal(servers.length, 2);
  for (const server of servers) assert.equal(identities.filter(e => e.server === server).length, 50);
  const returned = events.filter(e => e.kind === 'authoritative-return');
  assert.equal(returned.length, 1); assert.match(returned[0].status, /helpers=50/);
  const recovery = events.filter(e => e.kind === 'recovery');
  assert.equal(recovery.length, 1); assert.equal(recovery[0].routes.length, 100);
  assert.deepEqual(new Set(recovery[0].routes.map(r => r.body)), new Set(identities.map(r => r.body)));
  const boundary = events.find(e => e.kind === 'before-restart');
  assert.ok(boundary); assert.equal(boundary.routes.length, 100);
  let maxRecoveryMs = 0;
  let restartedRoutes = 0;
  for (const route of recovery[0].routes) {
    const identity = identities.find(i => i.body === route.body);
    assert.equal(route.server, identity.server);
    const initial = boundary.routes.find(([body]) => body === route.body)[1];
    assert.equal(initial.server, identity.server);
    if (route.generation !== initial.generation) {
      restartedRoutes++;
      assert.ok(route.generation > initial.generation);
      const appeared = events.filter(e => e.kind === 'wire' && e.direction === 'to_runtime' && e.server === route.server &&
        e.generation === route.generation && e.message.method === 'body.appeared' && e.message.params.body === route.body);
      assert.equal(appeared.length, 1);
      const elapsed = appeared[0].ms - returned[0].ms;
      assert.ok(Number.isFinite(elapsed) && elapsed <= 10000, `${route.body}: ${elapsed}`);
      // The wire hook runs after routes.set and before the notification callback;
      // their separately sampled timestamps must not be forced to exact equality.
      assert.ok(route.delayMs >= elapsed && route.delayMs <= 10000);
      maxRecoveryMs = Math.max(maxRecoveryMs, route.delayMs);
    } else assert.equal(route.delayMs, 0);
  }
  assert.equal(restartedRoutes, 50);
  const mutations = events.filter(e => e.kind === 'wire' && e.direction === 'to_adapter' && e.message.method === 'mc.place');
  assert.equal(mutations.length, 200);
  assert.equal(new Set(mutations.map(m => m.message.id)).size, 200, 'no replay');
  const terminal = audits.flat().filter(a => a.op === 'mc.place');
  assert.equal(terminal.length, 200);
  for (const identity of identities) {
    const sent = mutations.filter(m => m.message.params.body === identity.body);
    assert.equal(sent.length, 2);
    for (const mutation of sent) {
      assert.equal(mutation.server, identity.server);
      const rows = terminal.filter(a => a.id === mutation.message.id);
      assert.equal(rows.length, 1);
      assert.equal(rows[0].helper, identity.body);
      assert.deepEqual(rows[0].args, mutation.message.params.args);
      assert.equal(rows[0].result.code, 'placed'); assert.equal(rows[0].result.status, 'done');
      assert.equal(rows[0].result.evidence.changed.length, 1);
    }
    for (const phase of [1, 2]) {
      const views = events.filter(e => e.kind === 'three-view' && e.body === identity.body && e.phase === phase);
      assert.ok(views.length >= 1);
      for (const view of views) {
        const rawWorld = line => events.some(e => e.kind === 'world' && e.server === identity.server &&
          e.ms <= view.ms && e.line === line && /Test passed/.test(e.response));
        assert.ok(rawWorld(`execute if block ${identity.x + 3} 78 ${identity.z} minecraft:dirt`));
        assert.ok(rawWorld(`execute if block ${identity.x + 2} 78 ${identity.z + 2} minecraft:${phase === 1 ? 'air' : 'dirt'}`));
        assert.ok(rawWorld(phase === 1
          ? `execute if data entity ${identity.uuid} equipment.mainhand{id:"minecraft:dirt",count:1}`
          : `execute unless data entity ${identity.uuid} equipment.mainhand.id`));
        assert.equal(view.inventory.source, 'adapter'); assert.equal(view.inventory.result.code, 'queried');
        assert.equal(view.clientHandCount, 2 - phase);
        assert.deepEqual(view.inventory.result.evidence.inventory, phase === 1 ? [{ item: 'minecraft:dirt', count: 1 }] : []);
        assert.deepEqual(view.clientBlocks, phase === 1 ? ['dirt', 'air'] : ['dirt', 'dirt']);
      }
    }
  }
  const uncertain = events.filter(e => e.kind === 'uncertain-outcome');
  assert.equal(uncertain.length, 1); assert.equal(uncertain[0].outcome.source, 'local');
  assert.equal(uncertain[0].outcome.result.code, 'disconnected');
  assert.equal(terminal.filter(a => a.id === uncertain[0].outcome.id).length, 1);
  assert.equal(events.filter(e => e.kind === 'failure').length, 0);
  return { helpers: 100, servers: 2, recoveredRoutes: 100, mutations: 200, authoritativeMutationRows: 200, maxRecoveryMs, outboundReplayCount: 0 };
}
export function loadEvidence(dir) {
  const rows = name => {
    let bytes;
    try { bytes = readFileSync(`${dir}/${name}`); }
    catch (e) { if (e.code !== 'ENOENT') throw e; bytes = gunzipSync(readFileSync(`${dir}/${name}.gz`)); }
    return bytes.toString('utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
  };
  return { events: rows('events.jsonl'), audits: [rows('restart-0-actions.jsonl'), rows('restart-1-actions.jsonl')] };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { events, audits } = loadEvidence(resolve(process.argv[2]));
  console.log(JSON.stringify(verify(events, audits), null, 2));
}
