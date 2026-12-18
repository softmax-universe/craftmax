import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadUpstream, COWORLD_COMMIT } from '../../client-adapter/upstream.mjs';
import { Vec3 } from 'vec3';
import { createBodyBridge } from '../../client-adapter/body-bridge.mjs';

test('upstream loader requires checkout root at exact pin before loading code', async t => {
  await assert.rejects(loadUpstream(), /COWORLD_DIR/);
  const root = mkdtempSync(join(tmpdir(), 'craftmax-body-pin-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { stdio: 'pipe' });
  git('init'); git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '--allow-empty', '-m', 'wrong revision');
  await assert.rejects(loadUpstream(root), new RegExp(COWORLD_COMMIT));
  mkdirSync(join(root, 'nested'));
  await assert.rejects(loadUpstream(join(root, 'nested')), /checkout root/);
});

test('bridge refuses unspawned bot, missing event log and toolkit fallback', async () => {
  const bot = new EventEmitter();
  await assert.rejects(createBodyBridge(bot, {}, { events: {} }), /spawned bot/);
  bot.entity = {};
  await assert.rejects(createBodyBridge(bot, {}, {}), /event log/);
  await assert.rejects(createBodyBridge(bot, { attachToolkit: async () => ({ pf: null }) }, { events: {} }), /pathfinder failed/);
});

test('bridge feeds fresh frames and invalidates session immediately on Minecraft end', async () => {
  const bot = new EventEmitter(); bot.entity = {};
  let context, latestAct, receipt, unwound = true;
  const body = {
    start(act) { latestAct = act; receipt = { tag: act.tag, sessionId: act.sessionId, status: 'running', completion: 'none', cleanup: 'pending', evidence: {} }; unwound = false; },
    advance(frame) { assert.equal(frame.sessionId, 'test-session'); },
    cancel() { receipt.status = 'cancelled'; receipt.cleanup = 'released'; unwound = true; },
    results: () => [receipt], get unwound() { return unwound; }, get running() { return !unwound; },
  };
  const upstream = {
    attachToolkit: async () => ({ pf: {} }),
    observe: () => ({ connected: true, own: { dead: false, pos: { x: 0, y: 78, z: 0 } } }),
    createBody: (b, opts) => { context = opts.context; return body; },
  };
  const bridge = await createBodyBridge(bot, upstream, { events: {} }, { sessionId: 'test-session' });
  const a = bridge.observe(), b = bridge.observe(); assert.ok(b.sequence > a.sequence);
  const p = bridge.port.run('a', 'mc.goto', {});
  await new Promise(r => setTimeout(r, 5));
  assert.equal(latestAct.sessionId, 'test-session'); assert.ok(context().sequence > latestAct.observationSequence);
  bot.emit('end'); assert.equal(bridge.observe().connected, false);
  assert.equal((await p).code, 'body_gone');
  await bridge.close(); assert.equal(bot.listenerCount('end'), 0);
});

test('player routing revalidates the actual upstream name lookup against the linked UUID at submission and every frame', async t => {
  for (const variant of ['good', 'uuid', 'id', 'name', 'unloaded', 'ambiguous', 'no-check']) {
    const bot = new EventEmitter(); bot.entity = {};
    bot.players = { Owner: { entity: { id: 7, uuid: 'OWNER-UUID' } } };
    let starts = 0, receipt, unwound = true;
    const owner = { id: 7, name: 'Owner', isPlayer: true, isOwner: true, loaded: true };
    if (variant === 'uuid') bot.players.Owner.entity.uuid = 'stranger';
    if (variant === 'id') bot.players.Owner.entity.id = 9;
    if (variant === 'name') owner.name = 'Other';
    if (variant === 'unloaded') owner.loaded = false;
    const body = { start(a) { starts++; unwound = false; receipt = { tag: a.tag, sessionId: a.sessionId, status: 'running', cleanup: 'pending' }; },
      advance() {}, cancel() { receipt.status = 'cancelled'; receipt.cleanup = 'released'; unwound = true; },
      results: () => [receipt], get unwound() { return unwound; }, get running() { return !unwound; } };
    const upstream = { attachToolkit: async () => ({ pf: {} }), createBody: () => body,
      observe: () => ({ connected: true, own: { dead: false }, entities: variant === 'ambiguous' ? [owner, { ...owner }] : [owner] }) };
    const bridge = await createBodyBridge(bot, upstream, { events: {}, ...(variant !== 'no-check' ? { isOwnerUuid: uuid => uuid === 'owner-uuid' } : {}) });
    t.after(() => bridge.close());
    const p = bridge.port.run('owner', 'mc.goto', { player: 'Owner', r: 1 });
    if (variant !== 'good') { await assert.rejects(p, { code: 'not_here' }); assert.equal(starts, 0); }
    else {
      await new Promise(r => setTimeout(r, 5)); assert.equal(starts, 1);
      // Same display name now resolves to a different account. Cancel, don't follow it.
      bot.players.Owner.entity.uuid = 'impostor';
      assert.equal((await p).code, 'target_gone'); assert.equal(starts, 1);
    }
  }
});

test('target inspection projects real vector geometry and every upstream support normal', async t => {
  const bot = new EventEmitter();
  bot.entity = { position: new Vec3(.5, 78, .5), width: .6, height: 1.8, onGround: true };
  let face = new Vec3(0, 1, 0), hit = null, loaded = true;
  bot.blockAt = () => loaded ? { name: 'air' } : null;
  bot.world = { raycast: () => hit };
  const upstream = { attachToolkit: async () => ({ pf: {} }),
    observe: () => ({ connected: true, own: { dead: false } }),
    createBody: () => ({ running: false, unwound: true }),
    placementSupport: (_bot, p) => { assert.equal(_bot, bot); assert.ok(p instanceof Vec3); return face ? { face, ref: { position: p.minus(face) } } : null; } };
  const bridge = await createBodyBridge(bot, upstream, { events: {} }, { sessionId: 'geometry' });
  t.after(() => bridge.close());
  const p = { x: 2, y: 78, z: 0 };
  let previousSequence = 0;
  for (const [vector, name] of [[[0, 1, 0], 'top'], [[0, -1, 0], 'bottom'], [[0, 0, -1], 'north'], [[0, 0, 1], 'south'], [[1, 0, 0], 'east'], [[-1, 0, 0], 'west']]) {
    face = new Vec3(...vector);
    const r = bridge.inspectBlock(p);
    assert.equal(r.supportFace, name); assert.equal(r.overlaps, false); assert.equal(r.grounded, true);
    assert.equal(r.sessionId, 'geometry'); assert.ok(r.sequence > previousSequence); previousSequence = r.sequence;
    assert.equal(r.distance, bot.entity.position.distanceTo(new Vec3(2, 78, 0)));
    assert.equal(r.eyeDistance, bot.entity.position.offset(0, 1.62, 0).distanceTo(new Vec3(2.5, 78.5, .5)));
  }
  assert.equal(bridge.inspectBlock({ x: 0, y: 78, z: 0 }).overlaps, true);
  assert.equal(bridge.inspectBlock({ x: 0, y: 79, z: 0 }).overlaps, true);
  assert.equal(bridge.inspectBlock({ x: 0, y: 80, z: 0 }).overlaps, false);
  assert.equal(bridge.inspectBlock({ ...p, face: 'bottom' }).requestedSupport, false);
  bot.entities = { occupant: { name: 'armor_stand', position: new Vec3(2.5, 78, .5), width: .5, height: 1.9 } };
  assert.equal(bridge.inspectBlock(p).overlaps, true, 'another loaded entity also occupies placement space');
  bot.entities.occupant.name = 'item';
  assert.equal(bridge.inspectBlock(p).overlaps, false, 'a ground item does not block placement');
  bot.entities = {};
  bot.entity.onGround = false; assert.equal(bridge.inspectBlock(p).grounded, false);
  face = null; assert.equal(bridge.inspectBlock(p).supportFace, null);
  hit = { position: new Vec3(1, 78, 0) }; assert.equal(bridge.inspectBlock(p).visible, false);
  hit = { position: new Vec3(2, 78, 0) }; assert.equal(bridge.inspectBlock(p).visible, true);
  loaded = false; assert.equal(bridge.inspectBlock(p), null);
  bot.emit('end'); assert.equal(bridge.inspectBlock(p), null);
});
