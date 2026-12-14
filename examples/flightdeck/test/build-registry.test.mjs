// memory/world build registry: receipts -> remembered structures -> Slow L4 + Flightdeck update log.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { BuildRegistry, WORLD_COGLET } from '../build-registry.mjs';
import { NativeProduct } from '../native-product.mjs';
import { NativeTelemetry } from '../native-telemetry.mjs';
import { Sidecar } from '../sidecar.mjs';
import { projectMemory } from '../memory-inspector.mjs';

const adapter = (status, code, evidence) => ({ source: 'adapter', result: { status, code, ...(evidence ? { evidence } : {}) } });
const change = (x, y, z, to, from = 'minecraft:air') => ({ pos: { x, y, z }, from, to });
const house = (x0, z0, block = 'minecraft:oak_planks') => {
  const changed = [];
  for (let x = x0; x < x0 + 5; x++) for (let z = z0; z < z0 + 5; z++) changed.push(change(x, 64, z, block));
  return { args: { x: x0, y: 64, z: z0, shape: 'floor', block, size: { x: 5, y: 1, z: 5 } },
    receipt: adapter('done', 'blueprint_built', { changed, skipped: [], completed: changed.length }) };
};
const fresh = (options = {}) => { let t = 1_000_000; return new BuildRegistry({ now: () => (t += 1000), ...options }); };

test('a completed blueprint is recorded with name, bounds, center, floor, materials and timestamp', () => {
  const updates = [], registry = fresh({ onUpdate: u => updates.push(u) });
  const { args, receipt } = house(10, 20);
  const entry = registry.observe({ op: 'mc.blueprint', args, receipt, body: 'h_pip', turn: 't1' });
  assert.equal(entry.action, 'recorded');
  const [build] = registry.builds;
  assert.deepEqual(build.bbox, { min: { x: 10, y: 64, z: 20 }, max: { x: 14, y: 64, z: 24 } });
  assert.deepEqual(build.center, { x: 12.5, y: 64.5, z: 22.5 });
  assert.equal(build.floor_y, 64);
  assert.deepEqual(build.materials, ['minecraft:oak_planks']);
  assert.match(build.name, /oak planks/);
  assert.ok(build.built_at > 0);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].coglet, WORLD_COGLET);
  assert.equal(updates[0].action, 'recorded');
  assert.match(updates[0].summary, /10,64,20 → 14,64,24/);
  assert.ok(!Number.isNaN(Date.parse(updates[0].timestamp)));
});

test('fill_area and place in one turn merge into one structure; later overlap modifies it', () => {
  const registry = fresh();
  const fill = { x: 0, y: 70, z: 0, x2: 4, y2: 73, z2: 4, block: 'minecraft:stone_bricks', hollow: true };
  const cells = [change(0, 70, 0, 'minecraft:stone_bricks'), change(4, 73, 4, 'minecraft:stone_bricks')];
  registry.observe({ op: 'mc.fill_area', args: fill, receipt: adapter('done', 'area_filled', { changed: cells, skipped: [], completed: 2 }), turn: 'a' });
  const door = { block: 'minecraft:oak_door', x: 5, y: 70, z: 2 };
  const entry = registry.observe({ op: 'mc.place', args: door, receipt: adapter('done', 'placed', { changed: [change(5, 70, 2, 'minecraft:oak_door')], held: null }), turn: 'a' });
  assert.equal(registry.builds.length, 1);
  assert.equal(entry.action, 'modified');
  assert.deepEqual(registry.builds[0].bbox.max, { x: 5, y: 73, z: 4 });
  assert.deepEqual(registry.builds[0].materials, ['minecraft:oak_door', 'minecraft:stone_bricks']);
  // A far-away build is a separate structure.
  registry.observe({ op: 'mc.place', args: { block: 'minecraft:glass', x: 40, y: 70, z: 40 }, receipt: adapter('done', 'placed', { changed: [change(40, 70, 40, 'minecraft:glass')], held: null }), turn: 'b' });
  assert.equal(registry.builds.length, 2);
});

test('clear_area with floor_y removes a fully cleared structure, a narrow clear records a doorway', () => {
  const registry = fresh();
  registry.observe({ op: 'mc.fill_area', args: { x: 0, y: 64, z: 0, x2: 4, y2: 68, z2: 4, block: 'minecraft:oak_planks' }, receipt: adapter('done', 'area_filled'), turn: 'a' });
  const doorArgs = { x: 2, y: 65, z: 0, x2: 2, y2: 66, z2: 0, floor_y: 64 };
  const none = adapter('done', 'area_cleared', { changed: [], skipped: [], completed: 0 });
  const e1 = registry.observe({ op: 'mc.clear_area', args: { ...doorArgs, y: 64, y2: 66 }, receipt: none });
  assert.equal(e1.action, 'modified');
  assert.ok(registry.builds[0].doorway);
  const wipe = { x: 0, y: 64, z: 0, x2: 4, y2: 68, z2: 4 };
  const e2 = registry.observe({ op: 'mc.clear_area', args: wipe, receipt: none });
  assert.equal(e2.action, 'removed');
  assert.equal(registry.builds.length, 0);
});

test('skipped cells never become complete builds or erase remembered structures', () => {
  const registry = fresh();
  const args = { x: 0, y: 64, z: 0, x2: 4, y2: 68, z2: 4, block: 'minecraft:stone' };
  const skipped = [{ pos: { x: 4, y: 68, z: 4 }, code: 'not_in_claim' }];
  const receipt = adapter('done', 'area_filled', { changed: [change(0, 64, 0, 'minecraft:stone')], skipped });
  registry.observe({ op: 'mc.fill_area', args, receipt });
  assert.equal(registry.builds[0].complete, false);
  assert.deepEqual(registry.builds[0].bbox.max, { x: 0, y: 64, z: 0 });
  const before = JSON.stringify(registry.builds);
  registry.observe({ op: 'mc.clear_area', args, receipt: adapter('done', 'area_cleared', { changed: [], skipped }) });
  assert.equal(JSON.stringify(registry.builds), before);
  const empty = fresh();
  empty.observe({ op: 'mc.fill_area', args, receipt: adapter('done', 'area_filled', { changed: [], skipped }) });
  assert.equal(empty.builds.length, 0);
});

test('sparse partial clears do not modify untouched builds between removed cells', () => {
  const registry = fresh();
  for (const x of [0, 1, 2]) registry.observe({ op: 'mc.place', args: { x, y: 64, z: 0, block: 'minecraft:stone' },
    receipt: adapter('done', 'placed') });
  const before = JSON.stringify(registry.builds[1]);
  registry.observe({ op: 'mc.clear_area', args: { x: 0, y: 64, z: 0, x2: 2, y2: 64, z2: 0 },
    receipt: adapter('done', 'area_cleared', { changed: [change(0, 64, 0, 'minecraft:air'), change(2, 64, 0, 'minecraft:air')],
      skipped: [{ pos: { x: 1, y: 64, z: 0 }, code: 'not_in_claim' }] }) });
  assert.equal(JSON.stringify(registry.builds[1]), before);
  assert.equal(registry.builds[0].complete, false);
  assert.equal(registry.builds[2].complete, false);
});

test('clear excluded by floor_y is a memory no-op, not a doorway', () => {
  const registry = fresh();
  const { args, receipt } = house(0, 0);
  registry.observe({ op: 'mc.blueprint', args, receipt });
  const before = JSON.stringify(registry.builds), count = registry.log.length;
  registry.observe({ op: 'mc.clear_area', args: { x: 2, y: 64, z: 0, x2: 2, y2: 66, z2: 0, floor_y: 66 },
    receipt: adapter('done', 'area_cleared', { changed: [], skipped: [] }) });
  assert.equal(JSON.stringify(registry.builds), before);
  assert.equal(registry.log.length, count);
});

test('failed or unattributed receipts and read-only ops are not remembered', () => {
  const registry = fresh();
  const { args } = house(0, 0);
  assert.equal(registry.observe({ op: 'mc.blueprint', args, receipt: adapter('failed', 'invalid_region') }), undefined);
  assert.equal(registry.observe({ op: 'mc.blueprint', args, receipt: { source: 'controller', status: 'failed' } }), undefined);
  assert.equal(registry.observe({ op: 'mc.query', args: {}, receipt: adapter('done', 'queried') }), undefined);
  assert.equal(registry.builds.length, 0);
  // A partially completed build keeps only what it demonstrably changed, marked incomplete.
  const partial = registry.observe({ op: 'mc.blueprint', args, receipt: adapter('timed_out', 'deadline', { changed: [change(0, 64, 0, 'minecraft:oak_planks')], skipped: [], completed: 1 }) });
  assert.equal(partial.action, 'recorded');
  assert.equal(registry.builds[0].complete, false);
  assert.deepEqual(registry.builds[0].bbox.max, { x: 0, y: 64, z: 0 });
});

test('memory persists across turns and restarts from the owner file, bounded and corruption-tolerant', t => {
  const dir = mkdtempSync(join(tmpdir(), 'build-registry-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'nested', 'registry.json');
  const first = fresh({ file });
  const { args, receipt } = house(3, 3);
  first.observe({ op: 'mc.blueprint', args, receipt });
  const second = new BuildRegistry({ file });
  assert.equal(second.builds.length, 1);
  assert.deepEqual(second.builds[0].bbox, first.builds[0].bbox);
  assert.equal(second.log.length, 1);
  second.observe({ op: 'mc.place', args: { block: 'minecraft:glass', x: 90, y: 64, z: 90 }, receipt: adapter('done', 'placed', { changed: [change(90, 64, 90, 'minecraft:glass')], held: null }) });
  assert.notEqual(second.builds[1].name, second.builds[0].name, 'ids continue after restart');
  const small = fresh({ limit: 2 });
  for (let i = 0; i < 5; i++) small.observe({ op: 'mc.place', args: { block: 'minecraft:glass', x: i * 50, y: 64, z: 0 }, receipt: adapter('done', 'placed', { changed: [change(i * 50, 64, 0, 'minecraft:glass')], held: null }) });
  assert.equal(small.builds.length, 2);
  writeBad(file);
  assert.equal(new BuildRegistry({ file }).builds.length, 0);
});
import { writeFileSync } from 'node:fs';
const writeBad = file => writeFileSync(file, '{not json');

const corr = '1'.repeat(32), requestId = '2'.repeat(32);
function fixture(t, registry, wrap = intent => JSON.stringify({ instruction: 'plan', owner_request: intent, observation_wire_json: '{"params":{}}' }), actions = []) {
  const connector = new EventEmitter();
  connector.routes = new Map([['h_pip', { server: 'paper', generation: 1 }]]);
  connector.act = async () => ({ source: 'adapter', result: { status: 'done' } });
  const prompts = [];
  let emit;
  const host = { boot: async () => ({}), close() {}, trace: () => [],
    event: async (guest, event) => {
      if (guest === 'product' && event.kind === 'user.request') emit({ type: 'llm.complete', guest, request: {
        id: requestId, model: 'minecraft-planner', correlation_id: event.correlation_id, input: { prompt: wrap(event.payload.intent) } } });
    } };
  const product = new NativeProduct({ connector, server: 'paper', body: 'h_pip', owner: 'p_owner', registry,
    modelPort: { dispatch: async message => { prompts.push(message.payload.prompt);
      return { kind: 'llm.reply', correlation_id: message.correlation_id, payload: { reply: { reply: 'ok', action: null } } }; } },
    createHost: options => { emit = options.onOutput; return host; } });
  connector.emit('notification', { server: 'paper', message: { method: 'body.appeared', params: { body: 'h_pip', data: { owner: { player: 'p_owner', online: true } } } } });
  t.after(() => product.close());
  return { product, prompts };
}

test('Slow prompt L4 carries remembered builds as world_memory, also on later turns', async t => {
  const registry = fresh();
  const { args, receipt } = house(10, 20);
  registry.observe({ op: 'mc.blueprint', args, receipt });
  const { product, prompts } = fixture(t, registry);
  await product.chat('combine the two houses', { correlation_id: corr });
  const doc = JSON.parse(prompts[0]);
  assert.equal(doc.world_memory.memory, WORLD_COGLET);
  const [b] = doc.world_memory.builds;
  assert.deepEqual(b.bounds, { min: { x: 10, y: 64, z: 20 }, max: { x: 14, y: 64, z: 24 } });
  assert.deepEqual(b.center, { x: 12.5, y: 64.5, z: 22.5 });
  assert.deepEqual(b.materials, ['minecraft:oak_planks']);
  assert.equal(doc.owner_request.includes('combine'), true);
  // Structures recorded between turns appear on the next turn.
  const second = house(40, 20, 'minecraft:stone');
  registry.observe({ op: 'mc.blueprint', args: second.args, receipt: second.receipt });
  await product.chat('and now?', { correlation_id: '3'.repeat(32) });
  assert.equal(JSON.parse(prompts[1]).world_memory.builds.length, 2);
});

test('non-JSON planner prompts get a Remembered Builds section; empty registry leaves the prompt untouched', async t => {
  const registry = fresh();
  const plain = intent => 'PLAN: ' + intent;
  const empty = fixture(t, registry, plain);
  await empty.product.chat('hi', { correlation_id: corr });
  assert.equal(empty.prompts[0], 'PLAN: hi');
  const { args, receipt } = house(1, 2);
  registry.observe({ op: 'mc.blueprint', args, receipt });
  await empty.product.chat('where is my house?', { correlation_id: '4'.repeat(32) });
  assert.match(empty.prompts[1], /## Remembered Builds \(memory\/world\)/);
  assert.match(empty.prompts[1], /1,64,2 to 5,64,6, center 3.5,64.5,4.5, floor y 64, minecraft:oak_planks/);
});

test('the action pump records a completed build from its adapter receipt', async t => {
  const registry = fresh();
  const { args, receipt } = house(7, 7);
  const product = new NativeProduct({ connector: Object.assign(new EventEmitter(), { routes: new Map(), act: async () => receipt }), server: 'paper', body: 'h_pip',
    owner: 'p_owner', registry, modelPort: { dispatch: async () => ({}) }, createHost: () => ({ boot: async () => ({}), close() {}, trace: () => [] }) });
  t.after(() => product.close());
  product.observeBuild({ op: 'mc.blueprint', args, receipt, turn: corr });
  assert.equal(registry.builds.length, 1);
  product.observeBuild({ op: 'mc.blueprint', args: null, receipt: null });
  assert.equal(registry.builds.length, 1, 'malformed input never throws');
});

test('Flightdeck: Slow Prompt L4 x-ray shows remembered builds and memory panel shows structured update log', async () => {
  const input = { observation_wire_json: '{"x":1}', world_memory: fresh().recall() ?? { memory: WORLD_COGLET, builds: [{ name: 'oak house' }] } };
  const telemetry = new NativeTelemetry({ body: () => 'h_pip', outcome: () => ({}), emit() {}, xray: () => ({ layers: [] }) });
  telemetry.plannerRequest('h_pip', JSON.stringify(input));
  const l4 = telemetry.ctx('h_pip').xray.layers.find(l => l.id === 'L4');
  assert.ok(l4.available);
  assert.match(l4.content, /memory\/world/);

  const registry = fresh(), sidecar = new Sidecar();
  registry.onUpdate = entry => sidecar.emit('memory.world', entry);
  sidecar.memoryContext = { owner: 'p_owner', skills: [], buildRegistry: registry };
  const frames = [];
  sidecar.clients.add({ writableEnded: false, destroyed: false, write: v => { frames.push(v); return true; }, on() {}, once() {} });
  const { args, receipt } = house(10, 20);
  registry.observe({ op: 'mc.blueprint', args, receipt });
  assert.ok(frames.some(f => f.includes('event: memory.world') && f.includes('"coglet":"memory/world"') && f.includes('"action":"recorded"')));
  const view = sidecar.snapshot();
  assert.equal(view.recent_events.some(e => e.type === 'memory.world'), false);
  assert.equal(view.memory.world.landmarks.length, 1);
  assert.equal(view.memory.world.builds[0].floor_y, 64);
  assert.equal(view.memory.world.updates[0].action, 'recorded');
  assert.match(view.memory.world.source, /Native build registry/);
  assert.equal(projectMemory({}).world.available, false);
});

test('rolled-up observed landmarks remain in durable planner recall without a build', () => {
  const registry = fresh();
  registry.rememberObservations([{ data: { at: { x: 123, y: 64, z: 456 } }, text: 'Looked at the chest', at: 1 }]);
  const recalled = registry.recall();
  assert.deepEqual(recalled.builds, []);
  assert.deepEqual(recalled.landmarks[0].center, { x: 123, y: 64, z: 456 });
  assert.equal(recalled.landmarks[0].fact, 'Looked at the chest');
});
