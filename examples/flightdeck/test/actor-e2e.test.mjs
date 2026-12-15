// Compiled product guest -> real NativeProduct/ActorRunner -> deterministic adapter.
// No live inference or Paper claim: the wooded world and model replies are fixtures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NativeProduct } from '../native-product.mjs';
import { CogletHost } from '../coglet-host.mjs';
import { NativeOwner } from '../native-owner.mjs';
import { until } from '../../../connector/test/endpoint.mjs';

const bin = process.env.COGLET_BIN ?? fileURLToPath(new URL('../../coglet-companion/target/release/craftmax-coglet-companion', import.meta.url));
if (process.env.COGLET_BIN) assert.ok(existsSync(bin), 'explicit COGLET_BIN must exist; release gate cannot skip');
const native = { skip: !existsSync(bin) && 'build native companion first', timeout: 120000 };
const deferred = () => Promise.withResolvers();
const done = { source: 'adapter', result: { status: 'done' } };
const stopped = { source: 'adapter', result: { status: 'done', code: 'stopped' } };
const bounds = { x: 0, y: 65, z: 0, x2: 19, y2: 76, z2: 19, floor_y: 64,
  blocks: ['minecraft:oak_log', 'minecraft:oak_leaves'] };
const plan = (skill, args) => ({ reply: '', action: { skill, args_json: JSON.stringify(args) } });

async function fixture(t, { body = 'h_pip', decision = plan('clear_area', bounds), act, brain } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'actor-e2e-')), stateRoot = join(root, 'state');
  execFileSync(bin, ['--init', '--approve-bootstrap', stateRoot], { timeout: 60000 });
  const connector = new EventEmitter(), calls = [], models = [], events = [], errors = [], progress = [];
  connector.routes = new Map([[body, { server: 'paper', generation: 1,
    capabilities: { ops: ['mc.clear_area', 'mc.place', 'mc.goto', 'mc.follow', 'mc.stop'] } }]]);
  connector.act = async (op, target, args, options) => {
    const admission = options.admit();
    assert.equal(typeof admission === 'function' ? admission() : admission, true);
    calls.push({ op, body: target, args });
    return act ? act(op, args, target) : op === 'mc.stop' ? stopped : done;
  };
  const product = new NativeProduct({ connector, server: 'paper', body, owner: 'p_owner', stateRoot,
    brain, modelPort: { async dispatch(message) {
      models.push(message);
      return { kind: 'llm.reply', correlation_id: message.correlation_id,
        payload: { reply: typeof decision === 'function' ? decision(models.length) : decision } };
    } },
    createHost: options => {
      const host = new CogletHost({ ...options, bin, timeoutMs: 60000 });
      const deliver = host.event.bind(host);
      host.event = async (guest, event) => {
        events.push({ guest, ...event });
        try { return await deliver(guest, event); }
        catch (error) { errors.push(error.message); throw error; }
      };
      return host;
    }, onAction: (kind, data) => progress.push({ kind, data }) });
  t.after(async () => { await product.close(); rmSync(root, { recursive: true, force: true }); });
  await product.boot();
  connector.emit('notification', { server: 'paper', message: { method: 'body.appeared', params: {
    body, data: { name: body === 'h_pip' ? 'Pip' : 'Dot', owner: { player: 'p_owner', online: true } } } } });
  return { product, connector, calls, models, events, errors, progress };
}

function assertBound(f) {
  assert.deepEqual(f.errors, [], 'all events accepted by the compiled native binding');
  assert.equal(f.product.closed, false);
}

test('native Actor E2E: 20x12x20 wooded clearing finishes with one Slow call and zero inner-loop inference', native, async t => {
  const world = new Map(), visited = new Set();
  for (let x = 0; x < 20; x++) for (let z = 0; z < 20; z++) {
    world.set(`${x},64,${z}`, 'minecraft:grass_block');
    for (let y = 65; y <= 76; y++) world.set(`${x},${y},${z}`,
      x % 4 === 0 && z % 4 === 0 ? 'minecraft:oak_log' : 'minecraft:oak_leaves');
  }
  let firstCallModels, f;
  f = await fixture(t, { act: async (op, a) => {
    assert.equal(op, 'mc.clear_area');
    firstCallModels ??= f.models.length;
    assert.equal(f.models.length, firstCallModels, 'no inference between parcels');
    assert.ok(a.y > a.floor_y);
    assert.ok((a.x2-a.x+1)*(a.y2-a.y+1)*(a.z2-a.z+1) <= 96);
    const changed = [];
    for (let x=a.x;x<=a.x2;x++) for (let y=a.y;y<=a.y2;y++) for (let z=a.z;z<=a.z2;z++) {
      const key = `${x},${y},${z}`;
      assert.equal(visited.has(key), false, 'no duplicate cell'); visited.add(key);
      const from = world.get(key);
      assert.ok(a.blocks.includes(from)); world.delete(key);
      changed.push({ pos: {x,y,z}, from, to: 'minecraft:air' });
    }
    return { source: 'adapter', result: { status: 'done', evidence: { changed } } };
  } });
  await f.product.chat('Clear this entire 20x12x20 wooded site');
  assert.equal(f.models.length, 1);
  assert.equal(firstCallModels, 1);
  assert.equal(visited.size, 4800);
  assert.equal(f.calls.length, 1200, 'all parcels run continuously, not a four-box batch');
  assert.equal(world.size, 400);
  assert.ok([...world.values()].every(block => block === 'minecraft:grass_block'), 'floor preserved');
  assert.equal(f.events.filter(e => e.kind === 'body.receipt').length, 1, 'one terminal program receipt');
  assert.ok(f.progress.some(e => e.kind === 'actor.progress'));
  assert.equal(f.product.turnBusy, false);
  assertBound(f);
});

for (const text of ['stop', 'build a cabin instead']) test(`native Actor E2E: mid-clear "${text}" interrupts under 250ms with bound events`, native, async t => {
  const entered = deferred(), physical = deferred();
  t.after(() => physical.resolve(done));
  const cabin = plan('build_plan', { steps: [{ skill: 'place', args_json: JSON.stringify({x:0,y:65,z:0,block:'minecraft:oak_planks'}) }] });
  const f = await fixture(t, { decision: n => n === 1 ? plan('clear_area', bounds) : text === 'stop' ? { reply: '', action: null, disposition: 'done' } : cabin,
    act: async op => {
      if (op === 'mc.clear_area') { entered.resolve(); return physical.promise; }
      if (op === 'mc.stop') return stopped;
      assert.equal(op, 'mc.place'); return done;
    } });
  const turn = f.product.chat('Clear the wooded site');
  await entered.promise;
  const start = performance.now();
  await f.product.steer(text, { supersede: true });
  await until(() => f.calls.some(c => c.op === 'mc.stop'), 250);
  assert.ok(performance.now() - start < 250, 'interrupt reaches the adapter before the held mutation settles');
  assert.equal(f.calls.filter(c => c.op === 'mc.clear_area').length, 1);
  assert.equal(f.events.some(e => e.kind === 'body.receipt'), false, 'late physical history still drains');
  physical.resolve(done);
  await turn;
  assert.equal(f.calls.filter(c => c.op === 'mc.clear_area').length, 1, 'old program never resumes');
  assert.equal(f.calls.filter(c => c.op === 'mc.place').length, text === 'stop' ? 0 : 1);
  assert.ok(f.events.some(e => e.kind === 'user.steer'));
  assertBound(f);
});

test('native Actor E2E: Pip blocked in clear does not block Dot building or Brain steering', native, async t => {
  const entered = deferred(), physical = deferred();
  t.after(() => physical.resolve(done));
  const directory = mkdtempSync(join(tmpdir(), 'actor-owner-'));
  const brain = new NativeOwner({ owner: 'p_owner', directory, env: { CRAFTMAX_INIT: '1' }, bin, emit() {}, refresh() {} });
  t.after(async () => { await brain.close(); rmSync(directory, { recursive: true, force: true }); });
  const pip = await fixture(t, { brain, act: op => {
    if (op === 'mc.stop') return stopped;
    entered.resolve(); return physical.promise;
  }, decision: n => n === 1 ? plan('clear_area', bounds) : { reply: '', action: null, disposition: 'done' } });
  const dot = await fixture(t, { brain, body: 'h_dot', decision: plan('build_plan', { steps: Array.from({length:20}, (_,x) =>
    ({skill:'place',args_json:JSON.stringify({x,y:65,z:30,block:'minecraft:oak_planks'})})) }) });
  const clearing = pip.product.chat('Pip, clear the woods');
  await entered.promise;
  await dot.product.chat('Dot, build the cabin');
  assert.equal(pip.product.turnBusy, true, 'Pip still awaits its independent receipt');
  assert.equal(dot.calls.length, 20);
  assert.ok(dot.calls.every(c => c.body === 'h_dot' && c.op === 'mc.place'));
  assert.equal(dot.models.length, 1);
  const start = performance.now();
  await pip.product.steer('stop', { supersede: true });
  assert.ok(performance.now() - start < 250, 'Brain control is not queued behind either Actor');
  physical.resolve(done); await clearing;
  assert.equal(pip.calls.filter(c => c.op === 'mc.clear_area').length, 1);
  assert.equal(dot.calls.some(c => c.op === 'mc.stop'), false);
  assertBound(pip); assertBound(dot);
});
