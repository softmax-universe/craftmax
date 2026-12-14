import test from 'node:test';
import assert from 'node:assert/strict';
import { FixtureAide, config } from './fixture.mjs';
import { MinecraftRunner } from '../runner.mjs';
import { skillRequest } from '../skill-recall.js';
import { skillAvailability } from '../capabilities.mjs';
const acts = io => io.calls.filter(c => c.method === 'act');
function setup() {
  const io = new FixtureAide(), state = io.state.bind(io), worksites = {};
  io.world = 'observed-world-a'; io.owner = { player: config.owner, online: true, stop_epoch: 'stop-a', presence_epoch: 'presence-a' };
  io.claim = { min: { x: -20, y: 60, z: -20 }, max: { x: 20, y: 80, z: 20 } };
  io.state = () => { const s = state(); s.at = io.at ?? Date.now(); s.data.owner = { ...io.owner }; if (io.claim !== undefined) s.data.claim = io.claim; return s; };
  io.observeWorld = async () => io.world;
  const runner = (skill, options = {}) => new MinecraftRunner({ io, config, task: { id: skill, skill, params: {} }, worksites, ...options });
  const run = async (skill, options) => { const r = runner(skill, options); for (let n = 0; n < 10; n++) { const result = await r.tick(); if (result.status !== 'running') return { r, result }; } throw Error('did not finish'); };
  return { io, worksites, runner, run };
}
test('marks only current endpoint, persists it, and returns using canonical go-to', async () => {
  const s = setup(); let saved;
  assert.equal((await s.run('mark-worksite', { saveWorksites: async v => { saved = structuredClone(v); } })).result.done, true);
  assert.equal(acts(s.io).length, 0);
  assert.deepEqual(saved, s.worksites);
  const route = Object.values(saved)[0];
  assert.deepEqual(route.pos, { x: 0, y: 64, z: 0 });
  assert.equal(route.path, undefined); assert.equal(route.witness, undefined);
  s.io.position = { x: 10, y: 64, z: 0 };
  const { result } = await s.run('return-route', { worksites: structuredClone(saved) });
  assert.equal(result.done, true, JSON.stringify(result));
  assert.deepEqual(acts(s.io).map(c => c.payload.args), [{ x: 0, y: 64, z: 0, r: 1 }]);
  assert.equal(result.evidence.outcome, 'unverified'); // no Paper/path proof
});
for (const [label, change, error] of [
  ['unknown', s => { for (const k of Object.keys(s.worksites)) delete s.worksites[k]; }, /unknown_route/],
  ['stale', s => { Object.values(s.worksites)[0].at -= 300001; }, /stale_route/],
  ['future', s => { Object.values(s.worksites)[0].at += 100000; }, /stale_route/],
  ['foreign owner', s => { s.io.owner.player = 'p_foreign'; }, /custody_changed/],
  ['foreign record', s => { Object.values(s.worksites)[0].owner = 'p_foreign'; }, /foreign_route/],
  ['world changed', s => { s.io.world = 'other'; }, /unknown_route/],
  ['world unknown', s => { delete s.io.observeWorld; }, /unsupported_route/],
  ['Stop', s => { s.io.owner.stop_epoch = 'stop-b'; }, /custody_changed/],
  ['offline', s => { s.io.owner.online = false; }, /custody_changed/],
  ['presence ABA', s => { s.io.owner.presence_epoch = 'presence-b'; }, /custody_changed/],
  ['claim lost', s => { s.io.claim = undefined; }, /not_in_claim/],
  ['claim narrowed', s => { s.io.claim.min.x = 1; s.io.position.x = 5; }, /not_in_claim/],
  ['stale observation', s => { s.io.at = Date.now() - 10000; }, /stale_observation/],
  ['occupied target', s => { s.io.blocks.set('0,64,0', 'minecraft:stone'); }, /target_changed/],
  ['missing goto', s => { s.io.reg.apps[0].actuators = []; }, /unsupported capability/],
]) test(`return refuses ${label} without dispatch`, async () => {
  const s = setup(); await s.run('mark-worksite'); change(s);
  const { result } = await s.run('return-route');
  assert.match(result.failed, error); assert.equal(acts(s.io).length, 0);
});
test('failed goto is terminal and never retried', async () => {
  const s = setup(); await s.run('mark-worksite');
  s.io.failures.push({ status: 'failed', code: 'no_path', note: 'blocked', evidence: {} });
  const { result, r } = await s.run('return-route');
  assert.match(result.failed, /no_path/); await r.tick(); assert.equal(acts(s.io).length, 1);
});
test('Stop during pre-dispatch checkpoint blocks goto and retains unknown custody', async () => {
  const s = setup(); await s.run('mark-worksite');
  const { result } = await s.run('return-route', { save: async state => { if (state.status === 'in_flight') s.io.owner.stop_epoch = 'stop-b'; } });
  assert.equal(result.unknown, true); assert.match(result.error, /custody_changed/); assert.equal(acts(s.io).length, 0);
});
test('Stop after goto receipt overrides completion; lost receipt retains unknown without replay', async () => {
  const s = setup(); await s.run('mark-worksite'); s.io.beforeAct = () => { s.io.owner.stop_epoch = 'stop-b'; };
  assert.match((await s.run('return-route')).result.failed, /custody_changed/);
  const other = setup(); await other.run('mark-worksite'); other.io.failures.push(Error('lost receipt'));
  const { result, r } = await other.run('return-route'); assert.equal(result.unknown, true); await r.tick(); assert.equal(acts(other.io).length, 1);
});
for (const [label, revoke] of [
  ['Stop', s => { s.io.owner.stop_epoch = 'stop-b'; }],
  ['presence', s => { s.io.owner.presence_epoch = 'presence-b'; }],
  ['capability', s => { s.io.reg.apps[0].actuators = []; }],
]) test(`${label} during final world read fences goto`, async () => {
  const s = setup(); await s.run('mark-worksite');
  let reads = 0;
  s.io.observeWorld = async () => { if (++reads === 2) revoke(s); return s.io.world; };
  const { result, r } = await s.run('return-route');
  assert.equal(result.unknown, true, JSON.stringify(result));
  assert.match(result.error, /custody_changed|unsupported capability/);
  await r.tick(); assert.equal(acts(s.io).length, 0);
});
for (const skill of ['mark-worksite', 'return-route']) test(`${skill} refuses Stop during initial world read`, async () => {
  const s = setup(); await s.run('mark-worksite');
  s.io.observeWorld = async () => { s.io.owner.stop_epoch = 'stop-b'; return s.io.world; };
  const { result } = await s.run(skill);
  assert.match(result.failed, /custody_changed/); assert.equal(acts(s.io).length, 0);
  assert.equal(Object.values(s.worksites)[0].stop, 'stop-a');
});
test('mark requires world/claim/owner observations and does not accept coordinates', async () => {
  const s = setup(); delete s.io.observeWorld;
  assert.match((await s.run('mark-worksite')).result.failed, /unsupported_route/); assert.equal(Object.keys(s.worksites).length, 0);
  assert.throws(() => s.runner('mark-worksite', { task: { id: 'x', skill: 'mark-worksite', params: { x: 4, y: 64, z: 0 } } }), /unexpected/);
});
test('recall is owner-only and capability discovery requires goto for return, not mark', async () => {
  const s = setup(), ctx = { requester: config.owner, owner: config.owner };
  assert.deepEqual(skillRequest('mark worksite quarry', ctx), { skill: 'mark-worksite', params: { name: 'quarry' } });
  assert.deepEqual(skillRequest('return to worksite quarry', ctx), { skill: 'return-route', params: { name: 'quarry' } });
  for (const text of ['stop and return to worksite', 'return to worksite unknown extra', 'return to worksite if safe']) assert.equal(skillRequest(text, ctx), null);
  assert.equal(skillRequest('mark worksite', { ...ctx, requester: 'p_other' }), null);
  s.io.reg.apps[0].actuators = [];
  assert.equal(skillAvailability('mark-worksite', { registry: await s.io.registry(), config }).supported, true);
  assert.equal(skillAvailability('return-route', { registry: await s.io.registry(), config }).supported, false);
});
