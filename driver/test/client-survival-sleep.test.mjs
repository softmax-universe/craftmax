import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { installSleepFence, runNativeSleep } from '../../client-adapter/survival-sleep.mjs';

class Position {
  constructor(x = .5, y = 64, z = .5) { Object.assign(this, { x, y, z }); }
  clone() { return new Position(this.x, this.y, this.z); }
  plus(p) { return this.offset(p.x, p.y, p.z); }
  offset(x, y, z) { return new Position(this.x + x, this.y + y, this.z + z); }
  distanceTo(p) { return Math.hypot(this.x - p.x, this.y - p.y, this.z - p.z); }
  floored() { return new Position(Math.floor(this.x), Math.floor(this.y), Math.floor(this.z)); }
}
const code = c => e => e.code === c;
function fixture(config = {}) {
  let clock = 0, sends = 0, wakes = 0, runs = 0, stops = 0, permitted = true, resolveRun;
  const kernel = {}, client = new EventEmitter(), bot = new EventEmitter();
  const target = { x: 1, y: 64, z: 0 }, partner = { x: 1, y: 64, z: 1 };
  const cells = new Map();
  for (const [p, part, stateId] of [[target, 'foot', 11], [partner, 'head', 10]]) {
    const props = { part, facing: 'south', occupied: false };
    cells.set(`${p.x},${p.y},${p.z}`, { position: new Position(p.x, p.y, p.z), name: 'red_bed', stateId, getProperties: () => props, props });
  }
  Object.assign(bot, { _client: client, entity: { id: 9, position: new Position(), onGround: true }, health: 20,
    game: { dimension: 'overworld', gameMode: 'survival' }, isSleeping: false,
    registry:{entitiesByName:{player:{metadataKeys:[null,null,null,null,null,null,'pose']}}},
    world: { raycast: () => config.occluded?.() ? {position: new Position(0,65,0)} : null },
    blockAt: p => cells.get(`${p.x},${p.y},${p.z}`) ?? (p.y>65 ? {name:'air',stateId:0} : undefined), getControlState: () => false });
  // These model entities.js -> bed.js handlers, not convenience sleep/wake.
  bot.on('entitySleep', e => { if (e === bot.entity) { bot.isSleeping = true; bot.emit('sleep'); } });
  bot.on('entityWake', e => { if (e === bot.entity) { bot.isSleeping = false; bot.emit('wake'); } });
  client.write = (name, packet) => {
    if (name === 'block_place') {
      sends++;
      if (config.effect !== false) bot.emit('entitySleep', config.foreign ? { id: 55 } : bot.entity);
      if (config.natural !== false && config.effect !== false) bot.emit('entityWake', config.foreign ? { id: 55 } : bot.entity);
      config.afterSend?.(f);
    }
    if (name === 'entity_action' && packet.actionId === 2) {
      wakes++;
      if (config.wakeEffect !== false) {
        if(config.wakeMetadata)client.emit('entity_metadata',{entityId:config.foreignWake?55:bot.entity.id,metadata:[{key:6,value:0}]});
        else bot.emit('entityWake',bot.entity);
      }
    }
  };
  bot.activateBlock = async bed => {
    await config.afterLook?.(f);
    client.write('block_place', { location: bed.position, direction: 1, hand: 0, ...config.packet });
  };
  bot.sleep = async bed => { await bot.activateBlock(bed); };
  bot.wake = async () => { if (config.wakeError) throw new Error('wake refused'); client.write('entity_action', { entityId: 9, actionId: 2 }); };
  installSleepFence(bot, kernel);
  const port = {
    async run(id, op, args) {
      runs++; assert.equal(op, 'mc.bed'); assert.deepEqual(args, target);
      if (config.pending) return new Promise(resolve => { resolveRun = resolve; });
      try {
        if (config.receiptOnly) return { status: 'done', cleanup: 'released' };
        await bot.sleep(bot.blockAt(args));
        return { status: 'done', cleanup: config.unreleased ? 'held' : 'released' };
      } catch (e) { return { status: 'failed', code: e.code, cleanup: 'released' }; }
    },
    async stop() { stops++; if (!config.stuck) resolveRun?.({ status: 'cancelled', code: 'stopped', cleanup: 'released' }); }
  };
  const options = { expiresAt: 100, validateEffect: p => { config.policy?.(p, f); return permitted; } };
  const inspect = p => { config.inspect?.(p, f); return { block: bot.blockAt(p)?.name, visible: true, distance: 1, eyeDistance: 2, ...config.view }; };
  const f = { bot, kernel, client, cells, target, partner, port, options, inspect,
    revoke() { permitted = false; }, tick(n = 10) { clock += n; },
    run(args = target, extra = {}) { return runNativeSleep({ bot, kernel, port, id: 'bed', args, options, inspect, mayBreak: config.mayBreak ?? (() => true), now: () => clock,
      poll: async () => { await new Promise(resolve => setImmediate(resolve)); clock += 10; config.poll?.(f); }, cleanupMs: 60, ...extra }); },
    get sends() { return sends; }, get wakes() { return wakes; }, get runs() { return runs; }, get stops() { return stops; } };
  return f;
}
function clean(f) {
  assert.equal(f.kernel.sleepExecution, null);
  assert.equal(f.bot.listenerCount('entitySleep'), 1);
  assert.equal(f.bot.listenerCount('entityWake'), 1);
  assert.equal(f.bot.listenerCount('end'), 0);
}

test('wake adapts legacy bed command from the actual protocol mapper, not stale feature flags',()=>{
  let sent;
  const bot={entity:{id:9},registry:{protocol:createRequire(import.meta.url)('minecraft-data')('1.21.8').protocol},
    supportFeature:()=>false,sleep:async()=>{},wake:async()=>{},activateBlock:async()=>{},_client:{write:(name,p)=>sent=p}};
  const kernel={};installSleepFence(bot,kernel);kernel.sleepExecution={};
  bot._client.write('entity_action',{entityId:9,actionId:2,jumpBoost:0});assert.equal(sent.actionId,'stop_sleeping');
  bot._client.write('entity_action',{entityId:10,actionId:2,jumpBoost:0});assert.equal(sent.actionId,2);
});
test('sleep rechecks selected-bed custody after awaited look despite identical states',async()=>{
  let owned=true;
  const f=fixture({mayBreak:(_bot,b)=>owned && b.getProperties().part==='foot',afterLook:async()=>{await Promise.resolve();owned=false;}});
  await assert.rejects(f.run(),code('target_changed'));
  assert.equal(f.sends,0);assert.equal(f.runs,1);clean(f);
});
test('sleep accepts native single-half placement custody without inventing partner ownership',async()=>{
  const f=fixture({mayBreak:(_bot,b)=>b.getProperties().part==='foot'});
  assert.equal((await f.run()).evidence.slept,true);assert.equal(f.sends,1);clean(f);
});
test('sleep rechecks callback-free native LOS after final policy and custody hooks',async()=>{
  for(const hook of ['policy','custody']) {
    let hidden=false, final=false;
    const f=fixture({occluded:()=>hidden,
      afterLook:async()=>{final=true;},
      policy:()=>{if(final&&hook==='policy')hidden=true;},
      mayBreak:()=>{if(final&&hook==='custody')hidden=true;return true;}});
    await assert.rejects(f.run(),code('out_of_reach'));
    assert.equal(f.sends,0);assert.equal(f.runs,1);clean(f);
  }
});
test('sleep requires a native custody rail before acquiring execution',async()=>{
  const f=fixture();await assert.rejects(f.run(f.target,{mayBreak:undefined}),code('unsupported'));assert.equal(f.runs,0);assert.equal(f.sends,0);
});
test('sleep false policy after deadline or Stop preserves terminal cause',async()=>{
  for(const mode of ['deadline','stop','revoked']) {
    const f=fixture({policy:(p,f)=>{
      if(mode==='deadline')f.tick(100);
      if(mode==='stop')f.bot.interrupt_code='stopped';
      f.revoke();
    }});
    await assert.rejects(f.run(),e=>e.code===({deadline:'deadline',stop:'body_gone',revoked:'not_in_claim'}[mode]));
    assert.equal(f.sends,0);assert.equal(f.runs,0);
  }
});
test('sleep denies nested navigation and motion while preserving input release',async()=>{
  let effects=0,reason;
  const bot={entity:{position:new Position()},sleep:async()=>{},wake:async()=>{},activateBlock:async()=>{},
    _client:{write(){effects++;}},setControlState(){effects++;},pathfinder:{goto:async()=>{effects++;},setGoal(){effects++;}}};
  const kernel={};installSleepFence(bot,kernel);kernel.sleepExecution={cancel:r=>reason=r,deny:()=>assert.fail('release must not be denied')};
  const far={isEnd:()=>false};await assert.rejects(bot.pathfinder.goto(far),code('out_of_reach'));
  assert.throws(()=>bot.pathfinder.setGoal(far),code('out_of_reach'));
  bot.setControlState('forward',true);assert.equal(effects,0);assert.equal(reason,'out_of_reach');
  bot.setControlState('forward',false);bot._client.write('block_dig',{status:5,location:{x:0,y:0,z:0}});assert.equal(effects,2);
});
test('composes mc.bed and requires native sleep then native wake; listeners released', async () => {
  const f = fixture();
  assert.deepEqual((await f.run()).evidence, { slept: true, woke: true, bed: f.target });
  assert.equal(f.runs, 1); assert.equal(f.sends, 1); assert.equal(f.wakes, 0); clean(f);
});
test('fence installation is idempotent and transparent without an execution', async () => {
  const f = fixture(), fn = f.bot.sleep, write = f.client.write;
  installSleepFence(f.bot, f.kernel); assert.equal(f.bot.sleep, fn); assert.equal(f.client.write, write);
  f.client.write('keep_alive', {}); assert.equal(f.sends, 0);
});
for (const dimension of ['the_nether', 'minecraft:the_nether', 'the_end', 'custom', undefined]) {
  test(`no explosive bed interaction in dimension ${dimension}`, async () => {
    const f = fixture(); f.bot.game.dimension = dimension;
    await assert.rejects(f.run(), code('unsupported')); assert.equal(f.sends, 0); assert.equal(f.runs, 0); clean(f);
  });
}
for (const [label, mutation] of [
  ['dimension changed', f => { f.bot.game.dimension = 'the_nether'; }],
  ['claim revoked', f => f.revoke()],
  ['deadline', f => f.tick(200)],
  ['Stop', f => f.kernel.sleepExecution.cancel()],
  ['death', f => { f.bot.health = 0; }],
  ['disconnect', f => f.bot.emit('end')],
  ['moved', f => { f.bot.entity.position.x += 1; }],
  ['occupied head', f => { f.bot.blockAt(f.partner).props.occupied = true; }],
  ['changed foot state', f => { f.bot.blockAt(f.target).stateId++; }],
  ['changed head state', f => { f.bot.blockAt(f.partner).stateId++; }],
  ['removed head', f => { f.cells.delete('1,64,1'); }],
  ['held item', f => { f.bot.heldItem = { name: 'lava_bucket' }; }]
]) {
  test(`final packet after awaited native look rejects ${label}`, async () => {
    const f = fixture({ afterLook: mutation });
    await assert.rejects(f.run()); assert.equal(f.sends, 0); clean(f);
  });
}
test('policy covers both bed halves before observing them', async () => {
  const authorized = new Set();
  const f = fixture({ policy: p => authorized.add(JSON.stringify(p)), inspect: p => assert.ok(authorized.has(JSON.stringify(p))) });
  await f.run(); assert.equal(authorized.size, 2);
});
test('partner policy denial prevents native submission', async () => {
  const f = fixture({ policy: (p, f) => { if (p.z === 1) f.revoke(); } });
  await assert.rejects(f.run(), code('not_in_claim')); assert.equal(f.runs, 0); clean(f);
});
test('authorization and inspection reentrant Stop cannot be followed by a send', async () => {
  for (const hook of ['policy', 'inspect']) {
    let n = 0;
    const f = fixture({ [hook]: (p, f) => { if (++n === 8) f.kernel.sleepExecution.cancel(); } });
    await assert.rejects(f.run(), code('stopped')); assert.equal(f.sends, 0); clean(f);
  }
});
for (const view of [{ visible: false }, { distance: 5 }, { eyeDistance: 6 }, { eyeDistance: NaN }]) {
  test(`perceived reach/visibility refusal ${JSON.stringify(view)}`, async () => {
    const f = fixture({ view }); await assert.rejects(f.run(), code('out_of_reach')); assert.equal(f.runs, 0); clean(f);
  });
}
test('invalid or occupied/mismatched halves are not repaired', async () => {
  for (const mutate of [f => { f.bot.blockAt(f.partner).props.part = 'foot'; }, f => { f.bot.blockAt(f.partner).props.facing = 'east'; }, f => { f.bot.blockAt(f.partner).name = 'blue_bed'; }, f => { f.bot.blockAt(f.partner).props.occupied = true; }]) {
    const f = fixture(); mutate(f); await assert.rejects(f.run(), code('target_changed')); assert.equal(f.runs, 0); clean(f);
  }
});
test('native generic sleep/wake and a done receipt cannot establish evidence', async () => {
  const f = fixture({ receiptOnly: true, poll: f => { f.bot.emit('sleep'); f.bot.emit('wake'); } });
  await assert.rejects(f.run(), code('deadline')); clean(f);
});
test('foreign native sleeping entities cannot establish evidence', async () => {
  const f = fixture({ foreign: true }); await assert.rejects(f.run(), code('cleanup_failed'));
  assert.equal(f.kernel.fenced, true);
});
test('submitted click without native sleep is quarantined, not retried', async () => {
  const f = fixture({ effect: false }); await assert.rejects(f.run(), code('cleanup_failed'));
  assert.equal(f.sends, 1); assert.equal(f.kernel.fenced, true);
  assert.throws(() => f.client.write('block_place', {}), code('cleanup_failed'));
  await assert.rejects(f.bot.sleep(f.bot.blockAt(f.target)), code('cleanup_failed'));
});
for (const reason of ['stopped', 'disconnected']) {
  test(`${reason} releases sleeping state through native wake and awaits confirmation`, async () => {
    const f = fixture({ natural: false, afterSend: f => f.kernel.sleepExecution.cancel(reason) });
    await assert.rejects(f.run(), code(reason)); assert.equal(f.wakes, 1); assert.equal(f.bot.isSleeping, false); clean(f);
  });
}
test('deadline while asleep wakes but does not report success', async () => {
  const f = fixture({ natural: false }); await assert.rejects(f.run(), code('deadline'));
  assert.equal(f.wakes, 1); clean(f);
});
for (const config of [{ wakeEffect: false }, { wakeError: true }]) {
  test(`wake failure retains deny fence ${JSON.stringify(config)}`, async () => {
    const f = fixture({ natural: false, ...config }); await assert.rejects(f.run(), code('cleanup_failed'));
    assert.equal(f.kernel.fenced, true); assert.throws(() => f.client.write('block_place', {}), code('cleanup_failed'));
  });
}
test('Stop during a pending body call awaits task-port stop and release', async () => {
  const f = fixture({ pending: true, poll: f => { if (f.runs) f.kernel.sleepExecution?.cancel(); } });
  await assert.rejects(f.run(), code('stopped')); assert.equal(f.stops, 1); clean(f);
});
test('body that does not unwind is permanently fenced', async () => {
  const f = fixture({ pending: true, stuck: true }); await assert.rejects(f.run(), code('cleanup_failed'));
  assert.equal(f.stops, 1); assert.equal(f.kernel.fenced, true);
});
test('released native pose does not substitute for unreleased body', async () => {
  const f = fixture({ unreleased: true }); await assert.rejects(f.run(), code('cleanup_failed')); assert.equal(f.kernel.fenced, true);
});
test('sleep denies mining and inventory packets while owning input', async () => {
  const f = fixture({ afterLook: f => { for (const name of ['block_dig', 'use_item', 'window_click']) assert.throws(() => f.client.write(name, {}), code('unsupported')); } });
  await f.run(); assert.equal(f.sends, 1);
});
test('policy loss while sleeping performs native wake before releasing ownership', async () => {
  const f = fixture({ natural: false, afterSend: f => f.revoke() });
  await assert.rejects(f.run(), code('not_in_claim')); assert.equal(f.wakes, 1); clean(f);
});
test('late native look continuation cannot send after an apparent body release', async () => {
  let releaseLook;
  const f = fixture({ afterLook: () => new Promise(resolve => { releaseLook = resolve; }) });
  const port = { run: async () => {
    void f.bot.sleep(f.bot.blockAt(f.target));
    return { status: 'done', cleanup: 'released' };
  }, stop: async () => {} };
  await assert.rejects(f.run(f.target, { port }), code('cleanup_failed'));
  assert.equal(f.sends, 0); assert.equal(f.kernel.fenced, true);
  releaseLook(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.sends, 0);
});
test('queued body submission cannot escape a synchronous policy refusal', async () => {
  let calls = 0;
  const f = fixture({ policy: (p, f) => { if (++calls === 7) f.revoke(); } });
  await assert.rejects(f.run(), code('not_in_claim'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.runs, 0); assert.equal(f.sends, 0); clean(f);
});
test('thenable policy is not synchronous authority', async () => {
  const f = fixture(); f.options.validateEffect = async () => true;
  await assert.rejects(f.run(), code('not_in_claim')); assert.equal(f.runs, 0); clean(f);
});
test('post-inspection authority callback cannot spend deadline and send anyway', async () => {
  let inspections = 0;
  const f = fixture({ inspect: (p, f) => { if (++inspections === 6) f.tick(200); } });
  await assert.rejects(f.run(), code('deadline')); assert.equal(f.sends, 0); clean(f);
});
test('manual wake reconciles stale Mineflayer sleeping projection only from own native standing metadata',async()=>{
  const f=fixture({natural:false,wakeMetadata:true,afterSend:f=>f.revoke()});
  await assert.rejects(f.run(),code('not_in_claim'));assert.equal(f.bot.isSleeping,false);clean(f);assert.equal(f.client.listenerCount('entity_metadata'),0);
  const g=fixture({natural:false,wakeMetadata:true,foreignWake:true,afterSend:f=>f.revoke()});
  await assert.rejects(g.run(),code('cleanup_failed'));assert.equal(g.kernel.fenced,true);assert.equal(g.bot.isSleeping,true);
});
test('malformed requests, absent native policy, and competing executors are rejected', async () => {
  const f = fixture(); await assert.rejects(f.run({ x: 1.5, y: 64, z: 0 }), code('invalid_request'));
  f.options.validateEffect = undefined; await assert.rejects(f.run(), code('unsupported'));
  const g = fixture(); g.kernel.eatExecution = {}; await assert.rejects(g.run(), code('busy'));
});

// Exercise the installed driver Mineflayer bed plugin (same pinned version as upstream).
const injectNativeBed = createRequire(import.meta.url)('mineflayer/lib/plugins/bed.js');
test('pinned Mineflayer bed plugin drives actual sleep/wake handlers', async () => {
  const f = fixture();
  // Build a fresh actor so installation wraps the real native plugin functions.
  const bot = f.bot, kernel = {};
  bot.supportFeature = name => name === 'blockStateId';
  bot.registry = { blocksByStateId: { 10: { minStateId: 0 }, 11: { minStateId: 0 } } };
  // Native bit layout: south facing, unoccupied head=6, foot=7.
  bot.blockAt(f.target).stateId = 7; bot.blockAt(f.partner).stateId = 6;
  bot.registry.blocksByStateId[6] = { minStateId: 0 }; bot.registry.blocksByStateId[7] = { minStateId: 0 };
  bot.time = { timeOfDay: 13000 }; bot.entities = {}; bot.canDigBlock = () => true;
  injectNativeBed(bot); installSleepFence(bot, kernel);
  const port = { run: async () => { await bot.sleep(bot.blockAt(f.target)); return { status: 'done', cleanup: 'released' }; }, stop: async () => {} };
  const result = await runNativeSleep({ bot, kernel, port, id: 'native', args: f.target, options: { expiresAt: performance.now() + 1000, validateEffect: () => true }, inspect: f.inspect, mayBreak: () => true });
  assert.equal(result.evidence.slept, true); assert.equal(result.evidence.woke, true);
});
