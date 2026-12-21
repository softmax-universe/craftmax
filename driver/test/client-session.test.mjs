import test from 'node:test';
import assert from 'node:assert/strict';
import { createWireSession } from '../../client-adapter/session.mjs';
import { PortError, createTaskPort } from '../../client-adapter/task-port.mjs';
import { validateEvent, validateResult } from '../src/schema.mjs';
import { startEndpoint } from '../../client-adapter/endpoint.mjs';
import { Connector } from '../src/client.mjs';

const point = { x: 2, y: 64, z: 0 };
const request = (method = 'mc.goto', args = point, id = 'a') => ({ jsonrpc: '2.0', id, method, params: { body: 'h_lab', deadline_s: 2, args: structuredClone(args) } });
const block = name => ({ name, dx: 1.75, dy: 0, dz: -0.25 });
function frame() {
  return { sessionId: 's', sequence: 1, connected: true,
    own: { pos: { x: 0.25, y: 64, z: 0.25 }, hp: 20, dead: false },
    gui: { type: 'player_inventory' }, inventory: [{ slot: 9, name: 'dirt', count: 3 }], held: null,
    near: [block('stone')], view: [], entities: [], owner: { name: 'SECRET' }, items: { diamond: 999 } };
}
function fixture(options = {}) {
  let observation = frame(), hook;
  const calls = [], events = [];
  const bridge = { observe() { hook?.(); return structuredClone(observation); },
    inspectBlock(args) { observation.sequence++; return { pos: { ...point }, block: observation.near[0]?.name, sessionId: observation.sessionId, sequence: observation.sequence, visible: true, distance: 2, eyeDistance: 2 }; },
    port: { quarantined: false,
      async run(...args) { calls.push(args); observation.sequence++; observation.own.pos = { ...point }; return { status: 'done', completion: 'settled', cleanup: 'released' }; },
      async stop() {},
    }, async close() {} };
  const metadata = { player: 'p_stable', data_class: 'minor' };
  const session = createWireSession({ bridge, bodyId: 'h_lab', name: '[AI] Lab', owner: metadata, authorize: () => true, ...options });
  return { session, bridge, metadata, calls, events, get o() { return observation; }, set o(value) { observation = value; },
    hook(fn) { hook = fn; }, announce() { session.announce((method, payload) => { events.push({ method, ...payload }); }); } };
}
const outcome = async (s, req, status, code) => {
  const r = await s.act(req); assert.equal(r.status, status); assert.equal(r.code, code);
  assert.equal(validateResult(req.method, r).ok, true); return r;
};

test('structure queries fail closed on the partial client adapter without world reads', async () => {
  const f = fixture();
  f.hook(() => { throw new Error('unsupported query must not observe the world'); });
  for (const args of [{what:'structure'}, {what:'structure',seed:{x:1,y:65,z:2},floor_y:64}])
    await outcome(f.session, request('mc.query',args), 'rejected', 'unsupported');
  assert.deepEqual(f.calls, []);
});

test('nearest_blocks opt-in still returns plain rows on the client adapter', async () => {
  const f = fixture();
  const response = await outcome(f.session, request('mc.query', {what: 'nearest_blocks', include_state: true}), 'done', 'queried');
  assert.deepEqual(response.evidence, {what: 'nearest_blocks', blocks: [{pos: point, block: 'minecraft:stone'}]});
});

test('announcement and afterResult validate actual schemas, order, capabilities, immutable metadata', async () => {
  const f = fixture(); f.metadata.player = 'p_changed'; f.metadata.data_class = 'adult';
  f.announce();
  assert.deepEqual(f.events.map(e => e.method), ['body.appeared', 'mc.state']);
  const body = f.events[0].data;
  assert.deepEqual(body.owner, { player: 'p_stable', data_class: 'minor' });
  assert.equal(body.kind, 'player');
  assert.deepEqual(body.capabilities, { moves: 'walk', inventory_stacks: 36, bare_hand_drops: 'vanilla', ops: ['mc.goto', 'mc.follow', 'mc.dig', 'mc.place', 'mc.stop', 'mc.query', 'mc.take', 'mc.store', 'mc.view_container', 'mc.pickup'], handoff: false, data_class: true });
  await outcome(f.session, request(), 'done', 'arrived');
  assert.equal(f.events.length, 2); // endpoint sends result before calling this hook
  f.session.afterResult();
  assert.deepEqual(f.events[2].data.pos, point);
  for (const e of f.events) assert.equal(validateEvent(e.method, { body: e.body, data: e.data, seq: 1, at: 0 }).ok, true);
  assert.equal(f.calls[0][1], 'mc.goto'); assert.equal(f.calls[0][2].r, 1);
});

test('projection uses absolute integer blocks; no unlinked player identities or raw names leak', async () => {
  const f = fixture();
  f.o.entities = [{ name: 'SecretAccount', isPlayer: true, dx: 1, dy: 0, dz: 0 },
    { name: 'OwnerAccount', isPlayer: true, isOwner: true, loaded: true, pos: { x: 4.9, y: 64, z: 0 } },
    { name: 'zombie', kind: 'mob', dx: 2, dy: 0, dz: 0 }];
  f.announce();
  assert.deepEqual(f.events[1].data.near, [{ pos: point, block: 'minecraft:stone' }]);
  assert.deepEqual(f.events[1].data.owner, { online: true, pos: { x: 4, y: 64, z: 0 } });
  const r = await outcome(f.session, request('mc.query', { what: 'entities' }), 'done', 'queried');
  assert.equal(r.evidence.entities.length, 2);
  const wire = JSON.stringify([f.events, r]); assert.doesNotMatch(wire, /SECRET|SecretAccount|OwnerAccount|p_changed/);
  assert.equal(r.evidence.entities[0].player, 'p_stable');
  f.o.entities[1].loaded = false; f.session.afterResult();
  assert.deepEqual(f.events.at(-1).data.owner, { online: false });
});

test('inventory only own slots 9..44, never items/hotbar/container/armor', async () => {
  const f = fixture();
  f.o.inventory = [5, 8, 9, 36, 44, 45].map(slot => ({ slot, name: 'dirt', count: 1 }));
  let r = await f.session.act(request('mc.query', { what: 'inventory' })); assert.equal(r.evidence.inventory.length, 3);
  f.o.gui = { type: 'minecraft:generic_9x6', inventoryStart: 54 };
  f.o.inventory = [0, 9, 44, 54, 80, 89, 90].map(slot => ({ slot, name: slot < 54 ? 'diamond' : 'dirt', count: 1 }));
  r = await f.session.act(request('mc.query', { what: 'inventory' }));
  assert.deepEqual(r.evidence.inventory, Array(3).fill({ item: 'minecraft:dirt', count: 1 }));
  f.o.gui.inventoryStart = null;
  assert.throws(() => f.session.act(request('mc.query', { what: 'inventory' })), /boundary/);
  f.o.inventory = null;
  assert.throws(() => f.announce(), /not observed/);
});

test('mutation authorization fails closed: absent, async and arbitrary truthy', async () => {
  for (const authorize of [undefined, () => ({}), () => 1, () => 'yes', () => Promise.resolve(true), () => Promise.reject(new Error('denied'))]) {
    const f = fixture({ authorize }); await outcome(f.session, request(), 'rejected', 'unsupported'); assert.equal(f.calls.length, 0);
  }
  const f = fixture({ authorize: () => 'not_in_claim' });
  await outcome(f.session, request(), 'rejected', 'not_in_claim'); assert.equal(f.calls.length, 0);
});

test('preflight expected mismatch, absent target, dead body and unsupported operations submit nothing', async () => {
  const f = fixture();
  await outcome(f.session, request('mc.dig', { ...point, expectedBlock: 'minecraft:dirt' }), 'rejected', 'target_changed');
  f.o.near = []; await outcome(f.session, request('mc.dig'), 'rejected', 'target_changed');
  for (const [op, args] of [['mc.query', { what: 'owner' }], ['mc.query', { what: 'clear_path' }], ['mc.reply', { text: 'not wired' }]]) {
    await outcome(f.session, request(op, args), 'rejected', 'unsupported');
  }
  f.o.own.dead = true; await outcome(f.session, request(), 'rejected', 'killed'); assert.equal(f.calls.length, 0);
});

test('occluded loaded dig target is out of reach, not a mismatched block', async () => {
  const f = fixture(); f.o.near = [];
  f.bridge.inspectBlock = () => ({ pos: point, block: 'stone', sessionId: 's', sequence: 2, visible: false, distance: 2 });
  await outcome(f.session, request('mc.dig', { ...point, expectedBlock: 'minecraft:stone' }), 'rejected', 'out_of_reach');
  assert.equal(f.calls.length, 0);
});

test('movement timeout includes the fresh stopped position', async () => {
  const f = fixture();
  f.bridge.port.run = async () => {
    f.o.own.pos = { x: 4.7, y: 64, z: .25 }; f.o.sequence++;
    return { status: 'timed_out', code: 'deadline', cleanup: 'released' };
  };
  const r = await outcome(f.session, request(), 'timed_out', 'deadline');
  assert.deepEqual(r.evidence, { pos: { x: 4, y: 64, z: 0 } });
});

test('released no-path goto keeps its wire slot until stop without resubmission', async () => {
  const f = fixture(); let calls = 0, settled = false;
  f.bridge.port.run = async () => { calls++; return { status: 'failed', code: 'no_path', cleanup: 'released' }; };
  const pending = f.session.act(request()).then(r => { settled = true; return r; });
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(settled, false);
  await outcome(f.session, request('mc.goto', point, 'busy'), 'rejected', 'busy');
  const stop = await f.session.act(request('mc.stop', {}, 'stop'));
  assert.equal(stop.code, 'stopped');
  assert.equal((await pending).code, 'stopped');
  assert.equal(calls, 1);
});

test('stationary goto emits a three-second stuck event without completing', async () => {
  const f = fixture(); f.announce();
  let release, settled = false;
  f.bridge.port.run = () => new Promise(resolve => { release = resolve; });
  const req = request(); req.params.deadline_s = 5;
  const pending = f.session.act(req).then(r => { settled = true; return r; });
  try {
    await new Promise(resolve => setTimeout(resolve, 3150));
    assert.equal(settled, false);
    const stuck = f.events.filter(e => e.method === 'mc.stuck');
    assert.equal(stuck.length, 1);
    assert.deepEqual(stuck[0].data, { task: 'a', pos: { x: 0, y: 64, z: 0 }, reason: 'no_progress' });
  } finally { release({ status: 'timed_out', code: 'deadline', cleanup: 'released' }); await pending; }
  const count = f.events.length;
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(f.events.length, count, 'settled tasks no longer publish progress');
});

test('goto requires fresh Euclidean reach, not a resolved or lying receipt', async () => {
  for (const status of ['done', 'running']) {
    const f = fixture(); f.bridge.port.run = async () => { f.o.sequence++; return { status, completion: 'settled', cleanup: 'released' }; };
    await outcome(f.session, request(), 'failed', 'interrupted');
  }
  const f = fixture(); f.bridge.port.run = async () => { f.o.own.pos = { ...point }; return { status: 'done', cleanup: 'released' }; };
  await outcome(f.session, request(), 'failed', 'interrupted');
  f.bridge.port.run = async () => { f.o.sequence++; f.o.own.pos = { x: 2.8, y: 64.8, z: 0 }; return { status: 'done', cleanup: 'released' }; };
  await outcome(f.session, request(), 'failed', 'interrupted');
});

test('dig requires done observed_effect, matching target and explicit fresh air (not absent near)', async () => {
  for (const variant of ['settled', 'missing', 'wrong', 'solid', 'good']) {
    const f = fixture();
    f.bridge.port.run = async (_id, op, args) => {
      assert.equal(op, 'mc.dig'); assert.equal(args.expectedBlock, 'stone');
      f.o.sequence++; f.o.near = variant === 'missing' ? [] : [block(variant === 'solid' ? 'stone' : 'air')];
      if (variant === 'missing') f.bridge.inspectBlock = () => null;
      return { status: 'done', cleanup: 'released', completion: variant === 'settled' ? 'settled' : 'observed_effect', evidence: { target: { ...point, block: variant === 'wrong' ? 'dirt' : 'stone' } } };
    };
    const r = await outcome(f.session, request('mc.dig', { ...point, expectedBlock: 'minecraft:stone' }), variant === 'good' ? 'done' : 'failed', variant === 'good' ? 'broken' : 'interrupted');
    if (variant === 'good') assert.deepEqual(r.evidence.changed, [{ pos: point, from: 'minecraft:stone', to: 'minecraft:air' }]);
  }
});

test('synchronously reserved slot denies reentrant mutations but permits query while busy; stop awaits release', async () => {
  const f = fixture(); let release, submitted;
  const started = new Promise(r => { submitted = r; });
  f.bridge.port.run = () => { submitted(); return new Promise(r => { release = () => r({ status: 'cancelled', code: 'stopped' }); }); };
  let reentry;
  f.hook(() => { f.hook(null); reentry = f.session.act(request('mc.dig')); });
  const pending = f.session.act(request());
  await started;
  await outcome({ act: () => reentry }, request(), 'rejected', 'busy');
  await outcome(f.session, request('mc.query', { what: 'inventory' }), 'done', 'queried');
  let stopped = false;
  f.bridge.port.stop = async () => { await Promise.resolve(); release(); };
  const stop = f.session.act(request('mc.stop', {}, 'stop')).then(r => { stopped = true; return r; });
  assert.equal(stopped, false);
  assert.equal((await stop).evidence.cancelled, 'a');
  assert.equal((await pending).code, 'stopped');
});

test('client without native owner Stop epochs refuses scoped Stop without calling stop', async () => {
  const f=fixture();let stops=0;f.bridge.port.stop=async()=>{stops++;};
  await outcome(f.session,request('mc.stop',{owner_stop_epoch:'old-epoch'}),'rejected','authority_revoked');
  assert.equal(stops,0);
  await outcome(f.session,request('mc.stop',{}),'done','stopped');assert.equal(stops,1);
});

test('reentrant stop from authorize cancels before body submission', async () => {
  let f, stop;
  f = fixture({ authorize(req) { if (req.method === 'mc.goto') stop = f.session.act(request('mc.stop', {}, 'stop')); return true; } });
  await outcome(f.session, request(), 'cancelled', 'stopped');
  await stop; assert.equal(f.calls.length, 0);
});

test('close in observation or policy prevents submission and queued actions; close is idempotent', async () => {
  for (const where of ['observation', 'policy']) {
    let f, closing, closes = 0;
    f = fixture({ authorize() { if (where === 'policy') closing = f.session.close(); return true; } });
    f.bridge.close = async () => { closes++; };
    if (where === 'observation') f.hook(() => { f.hook(null); closing = f.session.close(); });
    const p = f.session.act(request());
    await outcome({ act: () => p }, request(), 'cancelled', 'disconnected');
    await closing; await f.session.close();
    await outcome(f.session, request(), 'cancelled', 'disconnected');
    assert.equal(closes, 1); assert.equal(f.calls.length, 0); assert.equal(f.session.closed, true);
  }
});

test('receipt failures and PortError cancellation/deadline map conservatively; exceptions/quarantine propagate', async () => {
  const cases = [
    ['timed_out', 'deadline', 'timed_out', 'deadline'], ['cancelled', 'stopped', 'cancelled', 'stopped'],
    ['cancelled', 'body_gone', 'cancelled', 'body_gone'], ['cancelled', 'target_gone', 'failed', 'interrupted'], ['rejected', 'protected', 'failed', 'interrupted'],
    ['failed', 'no_progress', 'failed', 'no_path'], ['failed', 'out_of_reach', 'rejected', 'out_of_reach'],
  ];
  for (const [status, code, expectedStatus, expectedCode] of cases) {
    const f = fixture(); f.bridge.port.run = async () => ({ status, code });
    await outcome(f.session, request(), expectedStatus, expectedCode);
  }
  for (const code of ['deadline', 'disconnected', 'killed', 'stopped']) {
    const f = fixture(); f.bridge.port.run = async () => { throw new PortError(code, 'port'); };
    await outcome(f.session, request(), code === 'deadline' ? 'timed_out' : 'cancelled', code);
  }
  for (const error of [new Error('observation exploded'), new PortError('cleanup_failed', 'quarantine')]) {
    const f = fixture(); f.bridge.port.run = async () => { throw error; };
    await assert.rejects(f.session.act(request()), e => e === error);
  }
  const f = fixture(); f.bridge.port.quarantined = true;
  assert.throws(() => f.session.act(request()), e => e.code === 'cleanup_failed');
  f.bridge.close = async () => { throw new PortError('cleanup_failed', 'close'); };
  await assert.rejects(f.session.close(), e => e.code === 'cleanup_failed');
});

test('server protection receipts map to reference failed/interrupted, never not_in_claim', async () => {
  const f = fixture();
  f.bridge.port.run = async () => ({ status: 'failed', code: 'protection_refused', cleanup: 'released' });
  const r = await outcome(f.session, request('mc.dig'), 'failed', 'interrupted');
  assert.deepEqual(r.evidence, {});
  f.bridge.port.run = async () => { throw new PortError('protection_refused', 'server refusal before submission'); };
  await outcome(f.session, request(), 'failed', 'interrupted');
});

test('nearest_blocks merges, deduplicates and orders fresh near/view observations', async () => {
  const f = fixture(); f.o.view = [block('stone'), { name: 'dirt', dx: -0.25, dy: 0, dz: -0.25 }];
  const r = await outcome(f.session, request('mc.query', { what: 'nearest_blocks' }), 'done', 'queried');
  assert.deepEqual(r.evidence.blocks, [{ pos: { x: 0, y: 64, z: 0 }, block: 'minecraft:dirt' }, { pos: point, block: 'minecraft:stone' }]);
});

test('request and policy observation snapshots cannot change the execution', async () => {
  const f = fixture({ authorize(req, o) { req.params.args.x = 200; o.own.pos.x = 300; return true; } });
  const req = request(); const pending = f.session.act(req); req.params.args.x = 100;
  await pending; assert.equal(f.calls[0][2].x, 2);
});

test('close during initial emit suppresses subsequent state; no publication after close', async () => {
  const f = fixture(); let closing;
  f.session.announce(method => { f.events.push(method); closing = f.session.close(); });
  await closing; f.session.afterResult();
  assert.deepEqual(f.events, ['body.appeared']);
});

test('cleanup_failed receipts or pending cleanup are never hidden as ordinary failure', async () => {
  for (const receipt of [{ status: 'failed', code: 'cleanup_failed' }, { status: 'done', cleanup: 'pending' }]) {
    const f = fixture(); f.bridge.port.run = async () => receipt;
    await assert.rejects(f.session.act(request()), e => e.code === 'cleanup_failed');
  }
  const f = fixture(); let release, started;
  const ready = new Promise(r => { started = r; });
  f.bridge.port.run = () => { started(); return new Promise(r => { release = r; }); };
  const p = f.session.act(request()); await ready;
  const closing = f.session.close();
  release({ status: 'failed', code: 'cleanup_failed' });
  await assert.rejects(p, e => e.code === 'cleanup_failed');
  await assert.rejects(closing, e => e.code === 'cleanup_failed');
});

test('real port start-throw quarantine fences both ordinary and cancellation-coded errors on action and close', async () => {
  for (const error of [new Error('start exploded'), new PortError('body_gone', 'disconnected during start')]) {
    const f = fixture(); let ownsInput = false;
    const body = { start() { ownsInput = true; throw error; }, cancel() {},
      get running() { return ownsInput; }, get unwound() { return !ownsInput; } };
    f.bridge.port = createTaskPort({ body, frame() { f.o.sequence++; return f.o; }, sessionId: 's' });
    f.bridge.close = () => f.bridge.port.close();
    await assert.rejects(f.session.act(request()), e => e.code === 'cleanup_failed');
    assert.equal(f.bridge.port.quarantined, true); assert.equal(ownsInput, true);
    await assert.rejects(f.session.close(), e => e.code === 'cleanup_failed');
    await assert.rejects(f.bridge.port.close(), e => e.code === 'cleanup_failed');
  }
});

test('real task-port exception permanently denies new endpoint factories', { timeout: 5000 }, async t => {
  for (const error of [new Error('start exploded'), new PortError('body_gone', 'start lost body')]) {
    let creates = 0;
    const endpoint = await startEndpoint({ token: 'session-test', createSession() {
      creates++;
      const f = fixture(); let owns = false;
      const body = { start() { owns = true; throw error; }, cancel() {}, get running() { return owns; }, get unwound() { return !owns; } };
      f.bridge.port = createTaskPort({ body, frame() { f.o.sequence++; return f.o; }, sessionId: 's' });
      f.bridge.close = () => f.bridge.port.close();
      return f.session;
    } });
    t.after(() => endpoint.close().catch(() => {}));
    const a = new Connector({ url: endpoint.url, token: 'session-test' });
    const b = new Connector({ url: endpoint.url, token: 'session-test' });
    t.after(() => { a.close(); b.close(); });
    await a.connect(); await a.next(m => m.method === 'mc.state');
    await assert.rejects(a.act('mc.goto', 'h_lab', point));
    await a.whenClosed();
    await assert.rejects(b.connect());
    assert.equal(creates, 1);
    await assert.rejects(endpoint.close(), e => e.code === 'cleanup_failed');
  }
});

test('dig preflight refuses occluded, stale, distant and wrong-target reads without input', async () => {
  for (const change of [x => { x.visible = false; }, x => { x.sequence = 0; }, x => { x.sessionId = 'old'; }, x => { x.distance = 4.1; }, x => { x.pos.x = 9; }, x => { x.distance = NaN; }]) {
    const f = fixture();
    const inspect = f.bridge.inspectBlock;
    f.bridge.inspectBlock = args => { const target = inspect(args); change(target); return target; };
    await outcome(f.session, request('mc.dig'), 'rejected', 'out_of_reach');
    assert.equal(f.calls.length, 0);
  }
  const f = fixture(); f.o.own.pos.x = -4;
  f.o.near = [{ name: 'stone', dx: 6, dy: 0, dz: -.25 }];
  await outcome(f.session, request('mc.dig'), 'rejected', 'out_of_reach');
  assert.equal(f.calls.length, 0);
});

test('slow synchronous authorization spends the original budget and submits nothing', async () => {
  const f = fixture({ authorize() { const end = performance.now() + 1010; while (performance.now() < end) {} return true; } });
  const req = request(); req.params.deadline_s = 1;
  await outcome(f.session, req, 'timed_out', 'deadline'); assert.equal(f.calls.length, 0);
});

test('dig target read reentrant close prevents input and success', async () => {
  const f = fixture(); let closing;
  const inspect = f.bridge.inspectBlock;
  f.bridge.inspectBlock = args => { const target = inspect(args); closing = f.session.close(); return target; };
  await outcome(f.session, request('mc.dig'), 'cancelled', 'disconnected'); await closing;
  assert.equal(f.calls.length, 0);
});

function placementFixture(material='dirt') {
  const f = fixture(); f.o.near = [block('air')];f.o.inventory[0].name=material;
  f.bridge.inspectBlock = () => ({ pos: { ...point }, block: f.o.near[0]?.name,
    sessionId: f.o.sessionId, sequence: ++f.o.sequence, visible: true, distance: 2,
    eyeDistance: 2, overlaps: false, grounded: true, supportFace: 'top' });
  f.bridge.port.run = async (_id, op, args) => {
    assert.equal(op, 'mc.place'); assert.equal(args.block, material);
    f.o.sequence++; f.o.near = [block(material)]; f.o.inventory[0].count--;
    return { status: 'done', completion: 'observed_effect', cleanup: 'released' };
  };
  return f;
}
test('obsidian uses the same policy, reach and exact material-loss placement contract',async()=>{
  for(const variant of ['good','no_loss','policy','reach']){
    const f=placementFixture('obsidian'),run=f.bridge.port.run,inspect=f.bridge.inspectBlock;
    if(variant==='no_loss')f.bridge.port.run=async(...a)=>{const r=await run(...a);f.o.inventory[0].count++;return r;};
    if(variant==='policy')f.session=createWireSession({bridge:f.bridge,bodyId:'h_lab',name:'[AI] Player',owner:{player:'p_test',data_class:'minor'},authorize:()=> 'not_in_claim'});
    if(variant==='reach')f.bridge.inspectBlock=()=>({...inspect(),distance:5});
    const r=await f.session.act(request('mc.place',{...point,block:'minecraft:obsidian'}));
    assert.equal(r.status,variant==='good'?'done':variant==='no_loss'?'failed':'rejected');
    if(variant==='good')assert.equal(r.evidence.changed[0].to,'minecraft:obsidian');
  }
});
const placeRequest = () => request('mc.place', { ...point, block: 'minecraft:dirt', face: 'top' });

test('explicit place state is refused before block inspection or upstream submission', async () => {
  const f = placementFixture('obsidian');
  f.bridge.inspectBlock = () => assert.fail('must not inspect target');
  f.bridge.port.run = () => assert.fail('must not submit');
  const before = structuredClone(f.o.inventory);
  await outcome(f.session, request('mc.place', {...point, block: 'minecraft:obsidian', state: 'minecraft:obsidian'}), 'rejected', 'unsupported');
  assert.deepEqual(f.o.inventory, before);
  assert.deepEqual(f.o.near, [block('air')]);
});

test('place requires a fresh visible block change AND exactly one own item consumed without movement', async () => {
  for (const variant of ['good', 'settled', 'unchanged', 'wrong', 'no_loss', 'two_lost', 'moved', 'stale', 'old_session', 'occluded', 'missing']) {
    const f = placementFixture(), run = f.bridge.port.run;
    f.bridge.port.run = async (...a) => {
      const r = await run(...a);
      if (variant === 'settled') r.completion = 'settled';
      if (variant === 'unchanged') f.o.near = [block('air')];
      if (variant === 'wrong') f.o.near = [block('stone')];
      if (variant === 'no_loss') f.o.inventory[0].count = 3;
      if (variant === 'two_lost') f.o.inventory[0].count = 1;
      if (variant === 'moved') f.o.own.pos.x += .1;
      if (['stale', 'old_session', 'occluded', 'missing'].includes(variant)) {
        const inspect = f.bridge.inspectBlock;
        f.bridge.inspectBlock = () => {
          const p = inspect();
          if (variant === 'stale') p.sequence = 0;
          if (variant === 'old_session') p.sessionId = 'old';
          if (variant === 'occluded') p.visible = false;
          return variant === 'missing' ? null : p;
        };
      }
      return r;
    };
    const r = await outcome(f.session, placeRequest(), variant === 'good' ? 'done' : 'failed', variant === 'good' ? 'placed' : 'interrupted');
    if (variant === 'good') assert.deepEqual(r.evidence.changed, [{ pos: point, from: 'minecraft:air', to: 'minecraft:dirt' }]);
  }
});

test('place preflight refuses unsupported items, missing inventory, occupied/overlap, support/face and reach before submitting', async () => {
  const cases = [
    [p => { p.visible = false; }, 'out_of_reach'], [p => { p.distance = 4.1; }, 'out_of_reach'],
    [p => { p.eyeDistance = 4.6; }, 'out_of_reach'], [p => { p.eyeDistance = NaN; }, 'out_of_reach'],
    [p => { p.grounded = false; }, 'out_of_reach'], [p => { p.sessionId = 'old'; }, 'out_of_reach'],
    [p => { p.sequence = 0; }, 'out_of_reach'], [p => { p.pos.x++; }, 'out_of_reach'],
    [p => { p.block = 'stone'; }, 'occupied'], [p => { p.overlaps = true; }, 'occupied'],
    [p => { p.supportFace = null; }, 'no_support'], [p => { p.supportFace = 'east'; }, 'unsupported'],
  ];
  for (const [change, code] of cases) {
    const f = placementFixture(), inspect = f.bridge.inspectBlock;
    f.bridge.inspectBlock = () => { const p = inspect(); change(p); return p; };
    f.bridge.port.run = () => assert.fail('must not submit');
    await outcome(f.session, placeRequest(), 'rejected', code);
  }
  const f = placementFixture(); f.bridge.port.run = () => assert.fail('must not submit');
  f.o.inventory = [];
  await outcome(f.session, placeRequest(), 'rejected', 'no_item');
  await outcome(f.session, request('mc.place', { ...point, block: 'minecraft:sand' }), 'rejected', 'unsupported');
});

test('place read reentrant close suppresses submission; side face must match actual side support', async () => {
  const f = placementFixture(), inspect = f.bridge.inspectBlock; let closing;
  f.bridge.inspectBlock = () => { const p = inspect(); closing = f.session.close(); return p; };
  f.bridge.port.run = () => assert.fail('closed before submission');
  await outcome(f.session, placeRequest(), 'cancelled', 'disconnected'); await closing;
  const g = placementFixture(), gi = g.bridge.inspectBlock;
  g.bridge.inspectBlock = () => ({ ...gi(), supportFace: 'east' });
  await outcome(g.session, request('mc.place', { ...point, block: 'minecraft:dirt', face: 'side' }), 'done', 'placed');
});

function ownerFixture() {
  const f = fixture();
  f.o.entities = [{ id: 7, name: 'PrivateOwner', isPlayer: true, isOwner: true, loaded: true, visible: true, pos: { ...point } }];
  return f;
}
const followRequest = () => request('mc.follow', { player: 'p_stable', dist: 3, seconds: 1 });

test('owner movement routes only the supplied pseudonym to a loaded visible authenticated owner', async () => {
  for (const op of ['mc.goto', 'mc.follow']) {
    const req = op === 'mc.goto' ? request(op, { player: 'p_stable' }) : followRequest();
    for (const change of [f => { f.o.entities = []; }, f => { f.o.entities[0].loaded = false; },
      f => { f.o.entities[0].isOwner = false; }, f => { f.o.entities[0].visible = false; },
      f => { f.o.entities.push({ ...f.o.entities[0] }); }, f => { f.o.entities[0].name = 'not a name'; }]) {
      const f = ownerFixture(); change(f);
      await outcome(f.session, req, 'rejected', 'not_here'); assert.equal(f.calls.length, 0);
    }
    const f = ownerFixture(); req.params.args.player = 'p_stranger';
    await outcome(f.session, req, 'rejected', 'not_here'); assert.equal(f.calls.length, 0);
  }
  const f = ownerFixture();
  await outcome(f.session, request('mc.goto', { player: 'p_stable' }), 'done', 'arrived');
  assert.deepEqual(f.calls[0][2], { player: 'PrivateOwner', r: 1 });
  f.announce(); assert.doesNotMatch(JSON.stringify(f.events), /PrivateOwner/);
});

test('owner goto checks the fresh fractional owner position, not stale arrival or floored cells', async () => {
  for (const variant of ['moving', 'missing', 'fractional']) {
    const f = ownerFixture(), run = f.bridge.port.run;
    f.bridge.port.run = async (...a) => {
      const r = await run(...a);
      if (variant === 'moving') f.o.entities[0].pos.x = 20;
      if (variant === 'missing') f.o.entities = [];
      if (variant === 'fractional') f.o.entities[0].pos = { x: 2.8, y: 64.8, z: 0 };
      return r;
    };
    await outcome(f.session, request('mc.goto', { player: 'p_stable' }), 'failed', 'interrupted');
  }
});

test('follow requires requested duration, soft time_up, fresh nearby owner and released cleanup', async () => {
  for (const variant of ['good', 'early', 'settled', 'distant', 'missing', 'stale']) {
    const f = ownerFixture();
    f.bridge.port.run = async (_id, op, args) => {
      assert.equal(op, 'mc.follow'); assert.equal(args.player, 'PrivateOwner'); assert.equal(args.seconds, 1);
      if (variant !== 'early') await new Promise(r => setTimeout(r, 1005));
      f.o.sequence++;
      if (variant === 'distant') f.o.entities[0].pos.x = 100;
      if (variant === 'missing') f.o.entities = [];
      if (variant === 'stale') f.o.sequence = 1;
      return { status: 'done', code: variant === 'settled' ? 'completed' : 'time_up', cleanup: 'released' };
    };
    await outcome(f.session, followRequest(), variant === 'good' ? 'done' : 'failed', variant === 'good' ? 'deadline_reached' : 'interrupted');
  }
});

test('owner movement target disappears at submission; deadline and stop still win over soft success', async () => {
  const f = ownerFixture();
  f.bridge.port.run = async () => { throw new PortError('not_here', 'UUID mapping changed'); };
  await outcome(f.session, followRequest(), 'rejected', 'not_here');
  const g = ownerFixture();
  g.bridge.port.run = async () => { await new Promise(r => setTimeout(r, 1010)); g.o.sequence++; return { status: 'done', code: 'time_up', cleanup: 'released' }; };
  const req = followRequest(); req.params.deadline_s = 1;
  await outcome(g.session, req, 'timed_out', 'deadline');
  const h = ownerFixture(); let release;
  h.bridge.port.run = () => new Promise(r => { release = () => r({ status: 'done', code: 'time_up', cleanup: 'released' }); });
  const pending = h.session.act(followRequest()); await new Promise(r => setImmediate(r));
  h.bridge.port.stop = async () => { release(); };
  await outcome(h.session, request('mc.stop', {}, 'stop'), 'done', 'stopped');
  await outcome({ act: () => pending }, followRequest(), 'cancelled', 'stopped');
});

test('instant reply requires private trusted delivery, remains independent of task slot, and fails closed', async () => {
  let seen = 0;
  const f = fixture({ async reply({ text, owner, signal }) {
    seen++; assert.deepEqual(owner, { player: 'p_stable', data_class: 'minor' });
    assert.equal(signal.aborted, false);
    return text === 'safe' ? { shown: text, moderation: 'passed' } : { code: 'moderation_dropped' };
  } });
  f.o.entities = [{ isPlayer: true, isOwner: true, loaded: true, pos: point }];
  f.announce(); assert.ok(f.events[0].data.capabilities.ops.includes('mc.reply'));
  let release;
  f.bridge.port.run = () => new Promise(r => { release = r; });
  const task = f.session.act(request()); await new Promise(r => setImmediate(r));
  await outcome(f.session, request('mc.reply', { text: 'safe' }), 'done', 'shown');
  await outcome(f.session, request('mc.reply', { text: '/command' }), 'rejected', 'moderation_dropped');
  assert.equal(seen, 2);
  f.o.entities = []; await outcome(f.session, request('mc.reply', { text: 'safe' }), 'rejected', 'not_here');
  assert.equal(seen, 2);
  release({ status: 'cancelled', code: 'stopped' }); await task;
  for (const answer of [true, { shown: 'different', moderation: 'passed' }, { shown: 'safe' }, { moderation: 'passed' }]) {
    const g = fixture({ reply: async () => answer }); g.o.entities = [{ isPlayer: true, isOwner: true, loaded: true, pos: point }];
    await outcome(g.session, request('mc.reply', { text: 'safe' }), 'failed', 'interrupted');
  }
});

test('reply close aborts before dispatch and waits for in-flight private delivery unwind', async () => {
  let release, entered, signal;
  const ready = new Promise(r => { entered = r; });
  const f = fixture({ reply(options) { signal = options.signal; entered(); return new Promise(r => { release = r; }); } });
  f.o.entities = [{ isPlayer: true, isOwner: true, loaded: true, pos: point }];
  const p = f.session.act(request('mc.reply', { text: 'safe' })); await ready;
  let done = false; const closing = f.session.close().then(() => { done = true; });
  assert.equal(signal.aborted, true); await new Promise(r => setImmediate(r)); assert.equal(done, false);
  release({ shown: 'safe', moderation: 'passed' });
  await outcome({ act: () => p }, request('mc.reply', { text: 'safe' }), 'cancelled', 'disconnected');
  await closing;
  const g = fixture({ reply: () => assert.fail('must not deliver after close') });
  g.o.entities = [{ isPlayer: true, isOwner: true, loaded: true, pos: point }];
  const queued = g.session.act(request('mc.reply', { text: 'safe' }));
  await g.session.close(); assert.equal((await queued).code, 'disconnected');
});

test('reply deadline includes authorization and delivery without inventing shown or dispatching expired work', async () => {
  let calls = 0;
  const f = fixture({ authorize() { const end = performance.now() + 1010; while (performance.now() < end) {} return true; }, reply: () => { calls++; } });
  f.o.entities = [{ isPlayer: true, isOwner: true, loaded: true, pos: point }];
  // A synchronous callback can outrun the timer turn; the monotonic gate must still win.
  const req = request('mc.reply', { text: 'safe' }); req.params.deadline_s = 1;
  await outcome(f.session, req, 'timed_out', 'deadline'); assert.equal(calls, 0);
});

test('invalid state/result data cannot escape schema checks; projections bounded', async () => {
  assert.throws(() => fixture({ owner: { player: 'raw-account', data_class: 'adult' } }));
  const f = fixture(); f.o.own.hp = -1; assert.throws(() => f.announce()); assert.equal(f.events.length, 0);
  f.o.own.hp = 20; f.o.near = Array(5000).fill(block('stone'));
  f.o.entities = Array(300).fill({ name: 'zombie', dx: 1, dy: 0, dz: 0 });
  f.announce(); assert.equal(f.events[1].data.near.length, 4096); assert.equal(f.events[1].data.entities.length, 256);
  f.o.inventory[0].count = 100; assert.throws(() => f.session.act(request('mc.query', { what: 'inventory' })), /stack/);
  assert.throws(() => f.session.act(request('mc.goto', { x: 0 })), /required/);
});


test('PR A hazard operations stay unadvertised and unsupported without player world reads', async () => {
  const f=fixture();
  f.hook(()=>{throw new Error('unimplemented hazard must not observe');});
  for(const [name,args] of Object.entries({seal_liquid:{liquid:'minecraft:lava',radius:2,block:'minecraft:dirt'},escape_liquid:{},dig_down:{dist:2},to_surface:{},flee:{dist:4}}))
    await outcome(f.session,request(`mc.${name}`,args,name),'rejected','unsupported');
  assert.deepEqual(f.calls,[]);
});
