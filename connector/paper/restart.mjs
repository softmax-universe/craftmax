// Real two-Paper acceptance. Owns isolated servers; no model/provider or fake endpoints.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, appendFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { Connector } from '../index.mjs';
import { holdRestartReceipt } from './restart-receipt.mjs';
import { Rcon } from '../../driver/src/rcon.mjs';
import { joinOwner } from '../../driver/src/owner.mjs';
import { command, until, sleep } from '../../driver/conformance/fixture.mjs';
import { FaultProxy } from '../../driver/src/faultproxy.mjs';

const exec = promisify(execFile);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const state = mkdtempSync(resolve(tmpdir(), 'connector-restart-'));
const out = resolve(process.env.CRAFTMAX_RESTART_OUT ?? `${state}/evidence`);
mkdirSync(out, { recursive: true });
const stamp = () => ({ at: new Date().toISOString(), ms: performance.timeOrigin + performance.now() });
const record = (kind, data) => appendFileSync(`${out}/events.jsonl`, JSON.stringify({ ...stamp(), kind, ...data }) + '\n');
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const servers = [0, 1].map(i => ({ id: `restart-${i}`, state: `${state}/s${i}`,
  env: { ...process.env, BIND: '127.0.0.1', CRAFTMAX_STATE: `${state}/s${i}`, SERVER_NAME: `restart-${i}`,
    // Each server also owns its native Paper port (MC_PORT + 1), so owner bridges are two apart.
    MC_PORT: String(28665 + 2 * i), RCON_PORT: String(28675 + i), ADAPTER_PORT: String(28685 + i),
    PAPER_XMX: '2G', JAVA_TOOL_OPTIONS: '-XX:ActiveProcessorCount=2' } }));
async function server(s, verb) {
  record('server-command', { server: s.id, verb });
  const r = await exec('bash', ['demo/server.sh', verb], { cwd: root, env: s.env, timeout: 300000 });
  record('server-command-result', { server: s.id, verb, stdout: r.stdout, stderr: r.stderr });
}
async function rcon(s) {
  const r = await Rcon.connect({ host: '127.0.0.1', port: Number(s.env.RCON_PORT),
    password: readFileSync(`${s.state}/rcon.secret`, 'utf8').trim() });
  const run = r.run.bind(r);
  r.run = async line => { const response = await run(line); record('rcon', { server: s.id, line, response }); return response; };
  return r;
}
const audit = s => {
  try { return readFileSync(`${s.state}/paper/plugins/CraftmaxAdapter/actions.jsonl`, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse); }
  catch (e) { if (e.code === 'ENOENT') return []; throw e; }
};
const bodies = [], wire = [], recovered = new Map();
let c, proxy, heldId, returnAt, probing = false;
// Deliberate harness pacing only; this is not negotiated-limits acceptance.
async function act(...args) { await sleep(120); return c.act(...args); }
async function observe(s, r, line) {
  const response = await r.run(line);
  record('world', { server: s.id, line, response });
  assert.match(response, /Test passed/, line + ': ' + response);
}
async function owner(s, username) {
  return joinOwner({ host: '127.0.0.1', port: Number(s.env.MC_PORT), username });
}
async function checkWorld(m, r, phase, o) {
  const { x, z } = m;
  for (const [px, pz, block] of [[x + 3, z, 'dirt'], [x + 2, z + 2, phase === 1 ? 'air' : 'dirt']]) {
    await observe(m.s, r, `execute if block ${px} 78 ${pz} minecraft:${block}`);
    await until(() => o.blockAt(px, 78, pz) === block);
  }
  const count = 2 - phase;
  await observe(m.s, r, count
    ? `execute if data entity ${m.uuid} equipment.mainhand{id:"minecraft:dirt",count:${count}}`
    : `execute unless data entity ${m.uuid} equipment.mainhand.id`);
  await until(() => {
    const e = o.entityByUuid(m.uuid), item = e?.equipment?.[0];
    return e && (count ? item?.name === 'dirt' && item.count === count : !item);
  });
  const q = await act('mc.query', m.body, { what: 'inventory' });
  assert.equal(q.source, 'adapter'); assert.equal(q.result.code, 'queried');
  assert.deepEqual(q.result.evidence.inventory, count ? [{ item: 'minecraft:dirt', count }] : []);
  record('three-view', { body: m.body, phase, inventory: q, clientBlocks: ['dirt', phase === 1 ? 'air' : 'dirt'], clientHandCount: count });
}
try {
  record('provenance', { state, sourceRevision: (await exec('git', ['rev-parse', 'HEAD'], { cwd: root })).stdout.trim(),
    node: process.version, sourceHashes: Object.fromEntries(['connector/paper/restart.mjs', 'connector/paper/restart-receipt.mjs', 'connector/index.mjs', 'driver/src/faultproxy.mjs', 'demo/server.sh'].map(p => [p, hash(`${root}/${p}`)])),
    adapterJarSha256: hash(`${root}/adapter/build/libs/craftmax-adapter.jar`) });
  // Sequential startup shares the checksum-pinned cache safely.
  for (const s of servers) await server(s, 'up');
  proxy = await new FaultProxy({ upstream: `ws://127.0.0.1:${servers[0].env.ADAPTER_PORT}` }).start();
  c = new Connector({ servers: servers.map((s, i) => ({ id: s.id,
    url: i === 0 ? proxy.url : `ws://127.0.0.1:${s.env.ADAPTER_PORT}`,
    token: readFileSync(`${s.state}/adapter.token`, 'utf8').trim() })), random: () => 0,
    log: entry => { const row = { ...stamp(), ...entry }; wire.push(row); record('wire', row); } });
  c.on('status', entry => record('status', entry));
  c.on('notification', ({ server, message }) => {
    if (message.method === 'body.appeared') recovered.set(message.params.body, { ...stamp(), server, generation: c.routes.get(message.params.body).generation });
  });
  c.start();
  await until(() => c.health().every(s => s.ready));
  // One helper per actual player, 50 per server. Sequential owners stay below the
  // default player cap. Persistence alone does not keep offline helpers loaded:
  // away-work is off, so their plugin chunk tickets correctly expire on logout.
  // Pin only these disposable test plots, including across the restart, rather
  // than changing away policy or treating stale/unloaded bodies as live routes.
  for (const s of [...servers].reverse()) {
    const r = await rcon(s);
    try {
      // Grid spans x=0..186,z=0..83: exactly 12*6 chunks, below vanilla's cap.
      const pinned = await r.run('forceload add 0 0 191 95');
      assert.match(pinned, /^Marked 72 chunks .* to be force loaded/);
      for (let i = 0; i < 50; i++) {
        const username = `Restart${i}`, x = (i % 10) * 20, z = Math.floor(i / 10) * 20;
        const o = await owner(s, username);
        try {
          await r.run(`gamemode creative ${username}`);
          await r.run(`fill ${x} 77 ${z} ${x + 6} 77 ${z + 3} stone`);
          await r.run(`fill ${x} 78 ${z} ${x + 6} 82 ${z + 3} air`);
          const moved = new Promise((resolve, reject) => {
            const timer = setTimeout(() => { o.bot.off('forcedMove', onMove); reject(new Error('teleport acknowledgement timeout')); }, 5000);
            const onMove = () => { clearTimeout(timer); resolve(); };
            o.bot.once('forcedMove', onMove);
          });
          await r.run(`tp ${username} ${x}.0 78.0 ${z}.0`); await moved;
          await until(() => Math.hypot(o.bot.entity.position.x - x, o.bot.entity.position.z - z) < 0.2);
          await command(o, '/helper claim', 'claimed');
          const seen = new Set(c.routes.keys());
          await command(o, '/helper spawn Pip', 'spawned');
          const body = await until(() => [...c.routes].find(([b, route]) => !seen.has(b) && route.server === s.id)?.[0]);
          const entity = await until(() => o.entities('allay').find(e => o.customName(e) === '[AI] Pip' && Math.abs(e.position.x - x - 2) < 1 && Math.abs(e.position.z - z) < 1));
          const m = { body, uuid: entity.uuid, username, x, z, s };
          bodies.push(m);
          record('identity', { body, uuid: entity.uuid, username, server: s.id, x, z });
          await r.run(`item replace entity ${m.uuid} weapon.mainhand with minecraft:dirt 2`);
          // Preserve every asserted identity against independent server NBT.
          await observe(s, r, `execute if data entity ${m.uuid} BukkitValues{"craftmaxadapter:helper_id":"${body}"}`);
          const held = s === servers[0] && i === 49;
          await sleep(120);
          const pending = c.act('mc.place', body, { x: x + 3, y: 78, z, block: 'minecraft:dirt' });
          const sent = wire.filter(w => w.direction === 'to_adapter' && w.message.method === 'mc.place').at(-1);
          m.before = sent.message.id;
          if (held) {
            heldId = m.before;
            holdRestartReceipt(proxy, heldId);
            m.pending = pending;
            await until(() => audit(s).some(row => row.id === heldId && row.result?.code === 'placed'));
            await observe(s, r, `execute if block ${x + 3} 78 ${z} minecraft:dirt`);
          } else {
            const outcome = await pending;
            assert.equal(outcome.source, 'adapter'); assert.equal(outcome.result.code, 'placed');
            await checkWorld(m, r, 1, o);
          }
        } finally { o.quit(); }
      }
    } finally { r.close(); }
  }
  assert.equal(bodies.length, 100); assert.equal(new Set(bodies.map(m => m.body)).size, 100);
  assert.equal(c.routes.size, 100);
  record('before-restart', { routes: [...c.routes], health: c.health() });
  const stableGeneration = c.health()[1].generation;
  // The held applied action remains uncertain at the transport when Paper stops.
  const held = bodies.find(m => m.before === heldId);
  assert.ok(!wire.some(w => w.direction === 'to_runtime' && w.message.id === heldId));
  assert.equal(c.servers.get(servers[0].id).pending.has(heldId), true);
  copyFileSync(`${servers[0].state}/paper.log`, `${out}/restart-0-before-paper.log`);
  await server(servers[0], 'down');
  const uncertain = await held.pending;
  assert.equal(uncertain.source, 'local'); assert.equal(uncertain.result.code, 'disconnected');
  record('uncertain-outcome', { outcome: uncertain });
  await until(() => bodies.filter(m => m.s === servers[0]).every(m => !c.routes.has(m.body)));
  assert.ok(bodies.filter(m => m.s === servers[1]).every(m => c.routes.has(m.body)));
  recovered.clear();
  probing = true;
  const probe = (async () => {
    while (probing) {
      let r;
      try {
        r = await rcon(servers[0]);
        const status = await r.run('helper status');
        if (/helpers=50/.test(status)) {
          returnAt = stamp(); record('authoritative-return', { ...returnAt, status }); return;
        }
      } catch { /* owned server is down */ }
      finally { r?.close(); }
      await sleep(50);
    }
  })();
  await server(servers[0], 'up');
  await until(() => returnAt, 10000);
  await until(() => bodies.every(m => c.routes.get(m.body)?.server === m.s.id), 10000);
  probing = false; await probe;
  const recovery = bodies.map(m => {
    const row = recovered.get(m.body);
    const delayMs = m.s === servers[0] ? row.ms - returnAt.ms : 0;
    assert.ok(delayMs <= 10000, `${m.body}: ${delayMs}ms`);
    return { body: m.body, server: m.s.id, generation: c.routes.get(m.body).generation,
      announcedAt: row?.at ?? null, delayMs };
  });
  assert.equal(c.health()[1].generation, stableGeneration, 'unrestarted endpoint stays connected');
  proxy.rules = []; proxy.release('restart-receipt');
  record('recovery', { authoritativeReturn: returnAt, routes: recovery });
  // Fresh, distinct post-restart actions; never retry an uncertain action.
  for (const s of servers) {
    const r = await rcon(s);
    try {
      for (const m of bodies.filter(m => m.s === s)) {
        const o = await owner(s, m.username);
        try {
          await checkWorld(m, r, 1, o);
          const response = await act('mc.place', m.body, { x: m.x + 2, y: 78, z: m.z + 2, block: 'minecraft:dirt' });
          assert.equal(response.source, 'adapter'); assert.equal(response.result.code, 'placed');
          m.after = response.id;
          await checkWorld(m, r, 2, o);
        } finally { o.quit(); }
      }
      const rows = audit(s);
      writeFileSync(`${out}/${s.id}-actions.jsonl`, rows.map(row => JSON.stringify(row)).join('\n') + '\n');
      for (const m of bodies.filter(m => m.s === s)) for (const id of [m.before, m.after]) {
        const matches = rows.filter(row => row.id === id);
        assert.equal(matches.length, 1, `one authoritative application ${id}`);
        assert.equal(matches[0].helper, m.body); assert.equal(matches[0].result.code, 'placed');
        assert.equal(matches[0].result.evidence.changed.length, 1);
        assert.equal(wire.filter(w => w.direction === 'to_adapter' && w.message.id === id).length, 1, 'no replay');
      }
    } finally { r.close(); }
  }
  const summary = { ...stamp(), helpers: bodies.length, servers: servers.length,
    recoveredRoutes: recovery.length, restartedRoutes: recovery.filter(r => r.server === servers[0].id).length,
    maxRecoveryMs: Math.max(0, ...recovery.map(r => r.delayMs)), mutations: bodies.length * 2,
    uniqueMutationIds: new Set(bodies.flatMap(m => [m.before, m.after])).size,
    authoritativeMutationRows: servers.reduce((n, s) => n + audit(s).filter(r => r.op === 'mc.place').length, 0),
    uncertainAppliedAction: heldId, outboundReplayCount: 0, status: 'passed' };
  writeFileSync(`${out}/summary.json`, JSON.stringify(summary, null, 2) + '\n');
  console.log(JSON.stringify(summary, null, 2));
} catch (error) {
  record('failure', { error: error.stack }); process.exitCode = 1; console.error(error);
} finally {
  probing = false;
  c?.stop(); await proxy?.close();
  for (const s of servers) {
    try { await server(s, 'down'); } catch (error) { console.error(error); process.exitCode = 1; }
    try { copyFileSync(`${s.state}/paper.log`, `${out}/${s.id}-paper.log`); } catch { /* boot failed */ }
  }
  console.log(`Raw evidence: ${out}`);
}
