import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { attachGuard } from '../../client-adapter/guard.mjs';
import { createTaskPort } from '../../client-adapter/task-port.mjs';

const sleep = ms => new Promise(r => setTimeout(r, ms));
test('only pinned server system refusal syntax is accepted; no raw names escape', () => {
  const bot = new EventEmitter(), calls = [];
  const guard = attachGuard(bot, rule => calls.push(rule));
  for (const position of ['chat', 'game_info', 'action_bar', undefined]) bot.emit('messagestr', 'blocked: human-block break DIRT placed by PrivateName', position);
  bot.emit('messagestr', 'blocked: human-block detail', 'system', {}, 'player-uuid');
  for (const text of ['<Eve> blocked: frozen break DIRT', 'blocked: unknown detail', 'blocked: frozen', 'blocked: frozen x\nblocked: frozen y']) bot.emit('messagestr', text, 'system');
  assert.deepEqual(calls, []);
  bot.emit('messagestr', 'blocked: human-block break DIRT placed by PrivateName', 'system', {}, null);
  assert.deepEqual(calls, ['human-block']);
  guard.close(); guard.close(); assert.equal(bot.listenerCount('messagestr'), 0);
  bot.emit('messagestr', 'blocked: frozen detail', 'system'); assert.equal(calls.length, 1);
});
test('block confirmation uses inbound target state, never optimistic local blockUpdate or unrelated packets', () => {
  const bot = new EventEmitter(); bot._client = new EventEmitter();
  bot.registry = { blocksByStateId: { 0: { name: 'air' }, 1: { name: 'dirt' } } };
  const act = { kind: 'dig', x: 2, y: 64, z: 0 };
  const g = attachGuard(bot, () => {}, act);
  bot.emit('blockUpdate', {}, { name: 'air' }); assert.equal(g.confirmed(), false);
  bot._client.emit('block_change', { location: { x:3,y:64,z:0 }, type:0 }); assert.equal(g.confirmed(), false);
  bot._client.emit('block_change', { location: act, type:0 }); assert.equal(g.confirmed(), true);
  bot._client.emit('block_change', { location: act, type:1 }); assert.equal(g.confirmed(), false);
  g.close(); assert.equal(bot._client.listenerCount('block_change'), 0);
  const p = attachGuard(bot, () => {}, { ...act, kind:'place', block:'dirt' });
  bot._client.emit('block_change', { location: act, type:0 }); assert.equal(p.confirmed(), false);
  bot._client.emit('block_change', { location: act, type:1 }); assert.equal(p.confirmed(), true); p.close();
});

test('dig replacement refuses synchronously from the original target, not the updated local world', () => {
  for (const expectedBlock of [undefined, 'stone']) {
    const bot = new EventEmitter(); bot._client = new EventEmitter();
    bot.registry = { blocksByStateId: { 0:{name:'air'}, 1:{name:'stone'}, 2:{name:'gold_block'} } };
    let local = 'stone';
    bot.entity = { position: { constructor: class Position { constructor(x,y,z) { Object.assign(this,{x,y,z}); } } } };
    bot.blockAt = p => { assert.deepEqual({ ...p }, {x:2,y:64,z:0}); return {name:local}; };
    // Mineflayer's earlier packet listener has already updated its world when
    // our listener runs. The baseline must have been captured at attachment.
    bot._client.on('block_change', packet => { local = bot.registry.blocksByStateId[packet.type].name; });
    const calls = [], act = {kind:'dig',x:2,y:64,z:0,...(expectedBlock ? {expectedBlock} : {})};
    const guard = attachGuard(bot, rule => calls.push(rule), act);
    local = 'air'; bot.emit('blockUpdate', {}, {name:'air'});
    bot._client.emit('block_change', {location:{x:3,y:64,z:0},type:2});
    bot._client.emit('block_change', {location:act,type:1});
    assert.deepEqual(calls, []); assert.equal(guard.confirmed(), false);
    bot._client.emit('block_change', {location:act,type:2});
    assert.deepEqual(calls, ['target_changed']); assert.equal(guard.confirmed(), false);
    // Replacement is a permanent refusal, even if a late packet reports air.
    bot._client.emit('block_change', {location:act,type:0});
    bot._client.emit('block_change', {location:act,type:2});
    assert.deepEqual(calls, ['target_changed']); assert.equal(guard.confirmed(), false);
    guard.close(); bot._client.emit('block_change', {location:act,type:2});
    assert.deepEqual(calls, ['target_changed']);
  }
});

test('inbound mid-dig replacement cancels before a finish can destroy it and caches the failure', async () => {
  const bot = new EventEmitter(); bot._client = new EventEmitter();
  bot.registry = {blocksByStateId:{0:{name:'air'},1:{name:'stone'},2:{name:'gold_block'}}};
  let receipt, seq = 0, cancels = 0, destroyed = false;
  const body = {running:false,unwound:true,
    start(act) { this.running=true; this.unwound=false; receipt={tag:act.tag,sessionId:'s',status:'running'}; },
    cancel() { cancels++; this.running=false; this.unwound=true; receipt={...receipt,status:'cancelled',cleanup:'released'}; },
    advance() {}, results:() => receipt ? [receipt] : [],
    finish() { if (this.running) { destroyed=true; bot._client.emit('block_change',{location:{x:2,y:64,z:0},type:0}); receipt={...receipt,status:'done',code:'broken',cleanup:'released'}; this.running=false; this.unwound=true; } },
  };
  const port = createTaskPort({body,sessionId:'s',pollMs:2,
    frame:() => ({sessionId:'s',sequence:++seq,connected:true,own:{}}),
    subscribeRefusal:(callback,act) => attachGuard(bot,callback,act),
  });
  const pending = port.run('replacement','mc.dig',{x:2,y:64,z:0,expectedBlock:'stone'});
  await sleep(5); assert.equal(body.running,true);
  bot._client.emit('block_change',{location:{x:2,y:64,z:0},type:2});
  assert.equal(cancels,1); assert.equal(body.running,false);
  body.finish(); assert.equal(destroyed,false);
  const result = await pending;
  assert.equal(result.status,'failed'); assert.equal(result.code,'protection_refused');
  assert.deepEqual(await port.run('replacement','mc.dig',{}),result);
  assert.equal(port.quarantined,false); assert.equal(bot._client.listenerCount('block_change'),0);
});

function fixture({ stuck = false } = {}) {
  const bot = new EventEmitter(); let receipt, serial = 0, starts = 0, cancels = 0;
  const body = { running: false, unwound: true,
    start(act) { starts++; this.running = true; this.unwound = false; receipt = { tag: act.tag, sessionId: 's', status: 'running' }; },
    cancel() { cancels++; receipt = { ...receipt, status: 'cancelled', cleanup: 'released' }; if (!stuck) setTimeout(() => { this.running = false; this.unwound = true; }, 30); },
    advance() {}, results: () => receipt ? [receipt] : [],
  };
  const port = createTaskPort({ body, sessionId: 's', pollMs: 2, cleanupMs: 60,
    frame: () => ({ sessionId: 's', sequence: ++serial, connected: true, own: {} }),
    subscribeRefusal: callback => attachGuard(bot, callback),
  });
  return { bot, body, port, get starts() { return starts; }, get cancels() { return cancels; } };
}
test('guard cancellation waits for unwind, caches refusal, and detaches before next task', async () => {
  const f = fixture();
  const pending = f.port.run('a', 'mc.dig', { x: 1, y: 64, z: 0 }); await sleep(5);
  f.bot.emit('messagestr', 'blocked: human-block private detail', 'system');
  assert.equal(f.port.busy, true); assert.equal(f.body.unwound, false);
  assert.throws(() => f.port.run('b', 'mc.place', {}), /owns input/);
  const r = await pending;
  assert.equal(r.status, 'failed'); assert.equal(r.code, 'protection_refused'); assert.equal(f.body.unwound, true);
  assert.equal(f.bot.listenerCount('messagestr'), 0); assert.equal(f.cancels, 1);
  f.bot.emit('messagestr', 'blocked: frozen old', 'system');
  assert.deepEqual(await f.port.run('a', 'mc.place', {}), r); assert.equal(f.starts, 1);
  assert.doesNotMatch(JSON.stringify(r), /private|human-block/);
  const next = f.port.run('b', 'mc.goto', { x: 2, y: 64, z: 0 }); await sleep(5);
  await f.port.stop(); assert.equal((await next).code, 'stopped');
  assert.equal(f.starts, 2); assert.equal(f.bot.listenerCount('messagestr'), 0);
});
test('optimistic done cannot outrun a later server refusal; absent confirmation times out without quarantine', async () => {
  for (const deny of [true, false]) {
    const bot = new EventEmitter(); bot._client = new EventEmitter();
    bot.registry = { blocksByStateId: { 0: { name: 'air' } } };
    let receipt, seq = 0;
    const body = { running:false, unwound:true,
      start(act) { receipt = { tag:act.tag, sessionId:'s', status:'done', code:'broken', cleanup:'released' }; },
      advance() {}, cancel() {}, results: () => receipt ? [receipt] : [],
    };
    const port = createTaskPort({ body, sessionId:'s', pollMs:2,
      frame: () => ({ sessionId:'s', sequence:++seq, connected:true, own:{} }),
      subscribeRefusal: (callback, act) => attachGuard(bot, callback, act),
    });
    let settled = false;
    const pending = port.run('a', 'mc.dig', {x:2,y:64,z:0}, {deadline_s:1}).then(r => { settled = true; return r; });
    await sleep(25); assert.equal(settled, false); assert.equal(port.busy, true);
    if (deny) bot.emit('messagestr', 'blocked: human-block server correction after prediction', 'system');
    const r = await pending;
    assert.equal(r.code, deny ? 'protection_refused' : 'deadline');
    assert.equal(r.status, deny ? 'failed' : 'timed_out');
    assert.equal(port.quarantined, false); assert.equal(bot._client.listenerCount('block_change'), 0);
  }
});

test('actual server freeze cancels as killed only after executor unwind',async()=>{
 const f=fixture();const pending=f.port.run('freeze','mc.take',{});await sleep(5);
 f.bot.emit('messagestr','blocked: frozen native actor revoked','chat');assert.equal(f.cancels,0);
 f.bot.emit('messagestr','blocked: frozen native actor revoked','system');
 assert.equal(f.port.busy,true);
 const r=await pending;assert.equal(r.status,'cancelled');assert.equal(r.code,'killed');assert.equal(f.body.unwound,true);
 assert.doesNotMatch(JSON.stringify(r),/native actor/);
});
test('guard callback never hides failed executor cleanup or clears quarantine', async () => {
  const f = fixture({ stuck: true });
  const pending = f.port.run('a', 'mc.dig', {}); await sleep(5);
  f.bot.emit('messagestr', 'blocked: frozen break DIRT', 'system');
  await assert.rejects(pending, e => e.code === 'cleanup_failed');
  assert.equal(f.port.quarantined, true); assert.equal(f.bot.listenerCount('messagestr'), 0);
  assert.throws(() => f.port.run('b', 'mc.dig', {}), /quarantined/);
});
