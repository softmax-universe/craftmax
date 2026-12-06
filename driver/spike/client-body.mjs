// Operator-only real-body proof. NOT the required wire conformance suite.
// RCON arranges/reads fixtures; all tested effects use the actual upstream body.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { joinOwner } from '../src/owner.mjs';
import { Rcon } from '../src/rcon.mjs';
import { loadUpstream } from '../../client-adapter/upstream.mjs';
import { createBodyBridge } from '../../client-adapter/body-bridge.mjs';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async fn => { for (let i = 0; i < 200; i++) { const v = await fn(); if (v) return v; await sleep(50); } throw new Error('observation did not converge'); };
if (process.env.CRAFTMAX_CLIENT_BODY_SMOKE !== 'yes') throw new Error('set CRAFTMAX_CLIENT_BODY_SMOKE=yes for an owned disposable world');
const host = process.env.MC_HOST ?? '127.0.0.1';
if (host !== '127.0.0.1') throw new Error('body smoke is loopback-only');
let r, owner, actor, bridge;
try {
  const upstream = await loadUpstream(process.env.COWORLD_DIR);
  r = await Rcon.connect({ host, port: Number(process.env.RCON_PORT), password: process.env.RCON_PASSWORD ?? readFileSync(process.env.RCON_PASSWORD_FILE, 'utf8').trim() });
  owner = await joinOwner({ host, port: Number(process.env.MC_PORT), username: 'BodyObserver' });
  actor = await joinOwner({ host, port: Number(process.env.MC_PORT), username: 'BodyProof' });
  await r.run('gamemode creative BodyObserver');
  await r.run('tp BodyObserver 0 80 3');
  await r.run('fill -4 77 -4 24 77 4 stone');
  await r.run('fill -4 78 -4 24 85 4 air');
  await r.run('tp BodyProof 0.5 78 0.5');
  await r.run('gamemode survival BodyProof');
  await r.run('clear BodyProof');
  await until(() => Math.abs(actor.bot.entity.position.y - 78) < .1);
  await actor.bot.waitForChunksToLoad();
  // This action-only probe has no chat/event assertions. The observation adapter
  // explicitly supplies an empty log rather than claiming to implement that API.
  const events = { get dead() { return actor.bot.health <= 0; }, drain: () => [], snapshot: () => ({ events: [], chat: [] }) };
  bridge = await createBodyBridge(actor.bot, upstream, { events, controls: { guiOpen: true } });
  const { port } = bridge;
  const distance = (a, b) => Math.hypot(a.x-b.x, a.y-b.y, a.z-b.z);
  const checkPos = async (target, radius) => {
    const text = await r.run('data get entity BodyProof Pos');
    const m = text.match(/\[(-?[\d.Ee+]+)d, (-?[\d.Ee+]+)d, (-?[\d.Ee+]+)d\]/);
    assert.ok(m, text); const pos = { x: +m[1], y: +m[2], z: +m[3] };
    assert.ok(distance(pos, target) <= radius, text);
    await until(() => { const e = owner.bot.players.BodyProof?.entity; return e && distance(e.position, pos) < .2; });
    return pos;
  };
  const target = { x: 4, y: 78, z: 0 };
  const moved = await port.run('walk', 'mc.goto', { ...target, r: 1 }, { deadline_s: 10 });
  assert.equal(moved.status, 'done', JSON.stringify(moved)); await checkPos(target, 1.1);
  console.log('PASS actual upstream mc.goto: server/client agree on grounded arrival');
  const source = { x: 5, y: 78, z: 0 };
  await r.run('setblock 5 78 0 dirt');
  await until(() => actor.blockAt(5,78,0) === 'dirt' && owner.blockAt(5,78,0) === 'dirt');
  const dug = await port.run('dig', 'mc.dig', { ...source, expectedBlock: 'dirt' }, { deadline_s: 5 });
  assert.equal(dug.status, 'done', JSON.stringify(dug)); assert.equal(dug.completion, 'observed_effect');
  assert.match(await r.run('execute if block 5 78 0 air'), /Test passed/);
  await until(() => owner.blockAt(5,78,0) === 'air');
  assert.deepEqual(await port.run('dig', 'mc.dig', { x: 99 }), dug);
  console.log('PASS actual upstream mc.dig: observed_effect + server/observer air + immutable replay');
  const pending = port.run('stop-test', 'mc.goto', { x: 20, y: 78, z: 0, r: 1 }, { deadline_s: 10 });
  await sleep(150); await port.stop(); assert.equal((await pending).code, 'stopped');
  const stopped = actor.bot.entity.position.clone(); await checkPos(stopped, .2); await sleep(400);
  assert.ok(distance(actor.bot.entity.position, stopped) < .15); await checkPos(stopped, .2);
  assert.equal(bridge.body.unwound, true);
  console.log('PASS stop: cancellation receipt, executor unwind and no late walking');
  // The reachable target cannot be completed within this one-second deadline.
  const timed = await port.run('deadline-test', 'mc.goto', { x: 24, y: 78, z: 0, r: 1 }, { deadline_s: 1 });
  assert.equal(timed.status, 'timed_out', JSON.stringify(timed));
  const ended = actor.bot.entity.position.clone(); await checkPos(ended, .2); await sleep(400);
  assert.ok(distance(actor.bot.entity.position, ended) < .15); await checkPos(ended, .2);
  console.log('PASS deadline: monotonic timeout, executor unwind and no late walking');
  assert.match(await r.run('execute if block 0 77 0 stone'), /Test passed/);
  console.log(`PASS body bridge smoke: 4 checks, upstream ${upstream.commit}; NOT wire conformance`);
} finally {
  try { await bridge?.close(); } finally { actor?.quit(); owner?.quit(); r?.close(); }
}
