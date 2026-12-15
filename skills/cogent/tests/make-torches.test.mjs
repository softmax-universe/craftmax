import test from 'node:test';
import assert from 'node:assert/strict';
import { FixtureAide, config, expandSchema } from './fixture.mjs';
import { contract, validateContract } from '../schema.mjs';
import { MinecraftRunner } from '../runner.mjs';
import { checkTask, skills } from '../library.mjs';
import { skillIndex, retrieveSkills } from '../skill-index.mjs';
import { skillAvailability } from '../capabilities.mjs';
const TORCH = 'minecraft:torch';
const acts = io => io.calls.filter(c => c.method === 'act');
function setup(params = {}, items = {}, yieldCount = 4) {
  const io = new FixtureAide();
  const cfg = { ...config, operations: { 'mc.craft': 'fixture_craft' } };
  io.items = { 'minecraft:stick': 16, 'minecraft:coal': 16, ...items };
  io.owner = { player: config.owner, online: true, stop_epoch: 's1', presence_epoch: 'p1' };
  const state = io.state.bind(io);
  io.state = () => { const s = state(); s.data.owner = { ...io.owner }; return s; };
  io.reg.apps[0].actuators = [{ name: 'fixture_craft', args: expandSchema(contract('ops/mc.craft.json'), 'ops/mc.craft.json') }];
  // Synthetic recipe only, not Paper evidence. Yield is deliberately variable.
  io.act = async (name, payload, app) => {
    validateContract(payload, 'ops/mc.craft.json');
    io.calls.push({ method: 'act', name, payload: structuredClone(payload), app });
    await io.beforeAct?.();
    const failure = io.failures.shift();
    if (failure instanceof Error) throw failure;
    if (failure) return failure;
    const n = Math.ceil(payload.args.count / yieldCount), fuel = io.items['minecraft:coal'] > 0 ? 'minecraft:coal' : 'minecraft:charcoal';
    assert.ok(io.items[fuel] >= n && io.items['minecraft:stick'] >= n);
    io.items[fuel] -= n; io.items['minecraft:stick'] -= n;
    io.items[TORCH] = (io.items[TORCH] ?? 0) + n * yieldCount;
    return { status: 'done', code: 'crafted', note: '', evidence: { item: TORCH, count: n * yieldCount } };
  };
  const options = { io, config: cfg, task: { id: 'torches', skill: 'make-torches', params } };
  const runner = new MinecraftRunner(options);
  const finish = async (r = runner) => { for (let n = 0; n < 40; n++) { const result = await r.tick(); if (result.status !== 'running') return result; } throw Error('not bounded'); };
  return { io, cfg, runner, finish, options };
}
for (const yieldCount of [1, 3, 7]) test(`server-defined yield ${yieldCount} is observed, not guessed`, async () => {
  const s = setup({ total: 6 }, {}, yieldCount);
  assert.equal((await s.finish()).done, true);
  assert.equal(acts(s.io).length, Math.ceil(6 / yieldCount));
  assert.ok(acts(s.io).every(c => c.payload.args.count === 1));
});
test('partial progress on failed craft never completes or retries', async () => {
  const s = setup({ total: 2 });
  s.io.beforeAct = () => { s.io.items[TORCH] = 2; };
  s.io.failures.push({ status: 'failed', code: 'interrupted', note: '', evidence: { item: TORCH, count: 2 } });
  assert.match((await s.finish()).failed, /interrupted/);
  await s.runner.tick(); assert.equal(acts(s.io).length, 1);
});
test('unrelated failed partial receipt retains unknown custody across restart', async () => {
  const s = setup();
  s.io.failures.push({ status: 'failed', code: 'interrupted', note: '', evidence: { item: 'minecraft:stick', count: 1 } });
  assert.equal((await s.finish()).unknown, true);
  const resumed = new MinecraftRunner({ ...s.options, snapshot: s.runner.state });
  assert.equal((await resumed.tick()).unknown, true); assert.equal(acts(s.io).length, 1);
});
test('no progress is terminal even with a successful receipt', async () => {
  const s = setup();
  s.io.failures.push({ status: 'done', code: 'crafted', note: '', evidence: { item: TORCH, count: 1 } });
  assert.match((await s.finish()).failed, /no_progress/);
  await s.runner.tick(); assert.equal(acts(s.io).length, 1);
});
test('danger refuses crafting and checkpoint-time danger prevents dispatch', async () => {
  for (const duringSave of [false, true]) {
    const s = setup(); const state = s.io.state.bind(s.io); let hurt = !duringSave;
    s.io.state = () => { const r = state(); if (hurt) r.data.hp = 2; return r; };
    if (duringSave) s.runner.save = async snap => { if (snap.status === 'in_flight') hurt = true; };
    const r = await s.finish(); assert.equal(r.done, false); assert.equal(acts(s.io).length, 0);
    assert.ok(duringSave ? r.unknown : /hurt/.test(r.failed));
  }
});
test('missing capability fails without crafting', async () => {
  const s = setup(); s.io.reg.apps[0].actuators = [];
  assert.equal((await s.finish()).done, false); assert.equal(acts(s.io).length, 0);
});
test('satisfied carried stock needs no action', async () => {
  const s = setup({ total: 16 }, { [TORCH]: 16, 'minecraft:stick': 0, 'minecraft:coal': 0 });
  assert.equal((await s.finish()).done, true); assert.equal(acts(s.io).length, 0);
});
for (const items of [{ 'minecraft:stick': 0 }, { 'minecraft:coal': 0 }, { 'minecraft:coal': 0, 'minecraft:coal_block': 2 }]) test(`missing ingredients refuses without gathering: ${JSON.stringify(items)}`, async () => {
  const s = setup({}, items); assert.match((await s.finish()).failed, /missing_materials/); assert.equal(acts(s.io).length, 0);
});
test('charcoal is accepted; observed batch overshoot reaches stock, not receipt arithmetic', async () => {
  const s = setup({ total: 6 }, { [TORCH]: 1, 'minecraft:coal': 0, 'minecraft:charcoal': 2 });
  assert.equal((await s.finish()).done, true);
  assert.equal(s.io.items[TORCH], 9);
  assert.deepEqual(acts(s.io).map(c => c.payload.args), [{ item: TORCH, count: 1 }, { item: TORCH, count: 1 }]);
  const pulls = s.io.calls.filter(c => c.method === 'pull' && c.payload.args?.what === 'inventory');
  assert.ok(pulls.length >= 3);
});
test('craft budget is executions, target is stock; defaults bound at 16 crafts', async () => {
  const s = setup({ total: 64, maxCrafts: 1 });
  assert.match((await s.finish()).failed, /craft_budget/); assert.equal(acts(s.io).length, 1);
  const full = setup({ total: 64 }); assert.equal((await full.finish()).done, true); assert.equal(acts(full.io).length, 16);
});
for (const evidence of [{ item: TORCH, count: 4 }, { item: TORCH, count: 64 }, { item: 'minecraft:stick', count: 4 }]) test(`lying receipt cannot complete or retry: ${JSON.stringify(evidence)}`, async () => {
  const s = setup({ total: 1 }); s.io.failures.push({ status: 'done', code: 'crafted', note: '', evidence });
  assert.equal((await s.finish()).done, false); await s.runner.tick(); assert.equal(acts(s.io).length, 1);
});
test('fresh inventory query overrides a lying state inventory', async () => {
  const s = setup({ total: 1 });
  const state = s.io.state.bind(s.io); let crafted = false;
  s.io.state = () => { const r = state(); if (crafted) r.data.inventory = [{ item: TORCH, count: 4 }]; return r; };
  s.io.beforeAct = () => { crafted = true; };
  s.io.failures.push({ status: 'done', code: 'crafted', note: '', evidence: { item: TORCH, count: 4 } });
  assert.match((await s.finish()).failed, /verification_failed|stock_changed|no_progress/);
});
for (const [label, revoke] of [
  ['Stop', s => { s.io.owner.stop_epoch = 's2'; }],
  ['offline', s => { s.io.owner.online = false; }],
  ['presence ABA', s => { s.io.owner.presence_epoch = 'p2'; }],
  ['foreign owner', s => { s.io.owner.player = 'p_foreign'; }],
  ['capability loss', s => { s.io.reg.apps[0].actuators = []; }],
]) test(`${label} after receipt fences completion and replay`, async () => {
  const s = setup({ total: 1 }); s.io.beforeAct = () => revoke(s);
  assert.equal((await s.finish()).done, false); await s.runner.tick(); assert.equal(acts(s.io).length, 1);
});
for (const [label, revoke] of [
  ['Stop', s => { s.io.owner.stop_epoch = 's2'; }],
  ['capability', s => { s.io.reg.apps[0].actuators = []; }],
  ['stock', s => { s.io.items[TORCH] = 4; }],
]) test(`${label} during durable intent checkpoint prevents dispatch`, async () => {
  const s = setup({ total: 1 }); s.runner.save = async state => { if (state.status === 'in_flight') revoke(s); };
  const r = await s.finish(); assert.equal(r.unknown, true); await s.runner.tick(); assert.equal(acts(s.io).length, 0);
});
test('unknown receipt and restart never replay', async () => {
  const s = setup(); s.io.failures.push(Error('lost receipt'));
  assert.equal((await s.finish()).unknown, true);
  const resumed = new MinecraftRunner({ ...s.options, snapshot: s.runner.state });
  assert.equal((await resumed.tick()).unknown, true); assert.equal(acts(s.io).length, 1);
});
test('rejected and malformed receipts are terminal without retries', async () => {
  for (const receipt of [{ status: 'rejected', code: 'missing_materials', note: '', evidence: {} }, { status: 'done', code: 'crafted', evidence: {} }]) {
    const s = setup(); s.io.failures.push(receipt); assert.equal((await s.finish()).done, false); await s.runner.tick(); assert.equal(acts(s.io).length, 1);
  }
});
test('schema bounds and discovery require craft only', async () => {
  for (const params of [{ total: 0 }, { total: 65 }, { maxCrafts: 17 }, { maxCrafts: 0 }, { total: 1.5 }, { count: 8 }]) assert.throws(() => checkTask({ id: 'x', skill: 'make-torches', params }));
  assert.deepEqual(skills['make-torches'].requiredOps, ['mc.craft']);
  assert.deepEqual(skillIndex().find(e => e.id === 'make-torches').requiredOps, ['mc.craft']);
  assert.ok(retrieveSkills('make torches', { advertisedOps: ['mc.craft'] }).some(e => e.id === 'make-torches'));
  const s = setup(); assert.equal(skillAvailability('make-torches', { registry: s.io.reg, config: s.cfg }).supported, true);
  s.io.reg.apps[0].actuators = []; assert.equal(skillAvailability('make-torches', { registry: s.io.reg, config: s.cfg }).supported, false);
});
test('Stop during inventory pull fences even already-satisfied completion', async () => {
  const s = setup({ total: 1 }, { [TORCH]: 4 });
  const pull = s.io.pull.bind(s.io);
  s.io.pull = async (name, payload, app) => { const r = await pull(name, payload, app); if (payload.args?.what === 'inventory') s.io.owner.stop_epoch = 's2'; return r; };
  assert.match((await s.finish()).failed, /custody_changed/); assert.equal(acts(s.io).length, 0);
});
test('ingredient loss after checkpoint prevents dispatch', async () => {
  const s = setup(); s.runner.save = async state => { if (state.status === 'in_flight') s.io.items['minecraft:stick'] = 0; };
  assert.equal((await s.finish()).unknown, true); assert.equal(acts(s.io).length, 0);
});
test('fresh state inventory suffices when query sensor is not configured', async () => {
  const s = setup({ total: 1 }); delete s.cfg.query;
  const r = new MinecraftRunner(s.options); assert.equal((await s.finish(r)).done, true);
});
test('volatile snapshot metadata is not cancellation custody', async () => {
  const s = setup({ total: 1 });
  const state = s.io.state.bind(s.io); let at = 0;
  s.io.state = () => { const r = state(); r.data.owner.pos = { x: at++, y: 64, z: 0 }; return r; };
  assert.equal((await s.finish()).done, true); assert.equal(acts(s.io).length, 1);
});
for (const kind of ['inventory loss', 'truncated', 'capability loss']) test(`${kind} during inventory read cannot complete`, async () => {
  const s = setup({ total: 1 }, { [TORCH]: 4 });
  const pull = s.io.pull.bind(s.io);
  s.io.pull = async (name, payload, app) => {
    const r = await pull(name, payload, app);
    if (payload.args?.what === 'inventory') {
      if (kind === 'inventory loss') s.io.items[TORCH] = 0;
      if (kind === 'truncated') {
        const state = s.io.state.bind(s.io);
        s.io.state = () => { const next = state(); next.data.truncated = true; return next; };
      }
      if (kind === 'capability loss') s.io.reg.apps[0].actuators = [];
    }
    return r;
  };
  assert.equal((await s.finish()).done, false); assert.equal(acts(s.io).length, 0);
});
test('danger appearing only in final pre-dispatch state prevents dispatch', async () => {
  const s = setup(); const state = s.io.state.bind(s.io); let reads = 0;
  s.io.state = () => { const r = state(); if (++reads === 6) r.data.hp = 1; return r; };
  assert.equal((await s.finish()).unknown, true); assert.equal(acts(s.io).length, 0);
});
for (const mode of ['regressed', 'unchanged', 'timestamp']) test(`${mode} post-dispatch inventory cannot complete after restart`, async () => {
  const s = setup({ total: 1 }); delete s.cfg.query;
  const state = s.io.state.bind(s.io); let before;
  s.io.state = () => {
    const r = state();
    if (!acts(s.io).length) before = structuredClone(r);
    else { r.seq = mode === 'regressed' ? 1 : mode === 'unchanged' ? before.seq : r.seq; r.at = mode === 'timestamp' ? 1 : mode === 'unchanged' ? before.at : r.at; r.data.inventory = [{ item: TORCH, count: 4 }]; }
    return r;
  };
  s.io.failures.push({ status: 'done', code: 'crafted', note: '', evidence: { item: TORCH, count: 4 } });
  const r = new MinecraftRunner(s.options); await r.tick();
  const resumed = new MinecraftRunner({ ...s.options, snapshot: r.state });
  assert.match((await s.finish(resumed)).failed, /stale_observation/); assert.equal(acts(s.io).length, 1);
});
