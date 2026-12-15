import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CoworldMemoryBridge, blueprintSkill, paletteSkill, inferGround, loadCogentSkills, LIMITS } from '../coworld-memory.mjs';
import { compileDesign } from '../../../minds/design/index.js';
import { BUILD_BLOCKS } from '../../../minds/core/build-palette.js';
import { ExpectedDelta } from '../../../connector/expected-delta.mjs';

// In-process model of coglets/memory coworld guest semantics (CAS revision,
// verified-write receipt pinning, attribution requires matching voxel, set_aside
// filtering, top-k scoring). The real guest is exercised by the Coglet repo's own tests.
function fakeGuest(coworld = 'arena') {
  const g = { revision: 0, voxels: new Map(), skills: new Map(), aside: [], receipt: null, blocks: [], log: [], fail: false };
  g.deliver = async event => {
    g.log.push(event);
    assert.equal(event.kind, 'memory.command');
    assert.match(event.correlation_id, /^[0-9a-f]{32}$/);
    const { method, expected_revision: exp, write, query } = event.payload;
    if (g.fail) throw Error('guest unreachable');
    const refuse = () => ({ revision: g.revision, error: 'command_refused' });
    if (event.payload.coworld !== coworld) return refuse();
    if (method === 'memory.write') {
      if (exp !== g.revision) return refuse();
      if (write.kind === 'world' || write.kind === 'verified_world') {
        if (write.kind === 'verified_world') { if (!/^[0-9a-f]{32}$/.test(write.receipt_id)) return refuse(); g.receipt = write.receipt_id; }
        else g.receipt = null;
        for (const v of write.diff.voxels) g.voxels.set(`${v.at.x},${v.at.y},${v.at.z}`, v.block);
      } else if (write.kind === 'skill') g.skills.set(write.skill.id, write.skill);
      else if (write.kind === 'set_aside') g.aside.push(write.entry);
      else if (write.kind === 'agent_block') {
        const { at, block, receipt_id } = write.entry;
        if (receipt_id !== g.receipt || g.voxels.get(`${at.x},${at.y},${at.z}`) !== block) return refuse();
        g.blocks.push(write.entry);
      } else return refuse();
      return { revision: ++g.revision, value: { revision: g.revision } };
    }
    const words = s => new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));
    const want = words(query.intent);
    const hits = [...g.skills.values()].filter(s => !g.aside.some(a => a.skill_id === s.id) && s.requires.every(c => query.capabilities.includes(c)))
      .map(s => [[...words(`${s.id} ${s.description}`)].filter(w => want.has(w)).length, s]).filter(([n]) => n)
      .sort((a, b) => b[0] - a[0] || a[1].id.localeCompare(b[1].id)).slice(0, query.k).map(([, s]) => s);
    return { revision: g.revision, value: hits };
  };
  return g;
}
const mk = (g, extra = {}) => new CoworldMemoryBridge({ coworld: 'arena', source: 'hub:' + 'e'.repeat(64), bodyId: 'h_body', deliver: g.deliver, ...extra });
const scanRow = (x, y, z, block) => ({ pos: { x, y, z }, block });
const flat = (n, y = 63) => Array.from({ length: n * n }, (_, i) => scanRow(i % n, y, Math.floor(i / n), 'minecraft:grass_block'));

test('reopen reuses identical blueprints despite object key order, but replaces changed data', async () => {
  const g = fakeGuest(), first = mk(g);
  const skill = blueprintSkill('tree', { cells: [{ x: 0, y: 0, z: 0, block: 'minecraft:stone' }] });
  await first.indexSkills([skill]);
  // Rust canonical JSON sorts object keys, unlike the JavaScript constructors.
  g.skills.set(skill.id, Object.fromEntries(Object.entries(skill).reverse()));
  const reopened = mk(g, { startRevision: g.revision });
  const before = g.revision;
  assert.deepEqual((await reopened.indexSkills([skill], { reuse: true })).skipped, []);
  assert.equal(g.revision, before);
  g.fail = true;
  assert.equal((await reopened.lookupSkills('tree', ['mc.place'])).skills[0].id, 'tree');
  g.fail = false;
  const changed = { ...skill, description: 'changed tree' };
  await reopened.indexSkills([changed], { reuse: true });
  assert.equal(g.revision, before + 1);
  assert.equal(g.skills.get('tree').description, 'changed tree');
});

test('mc.state scan diffs are incremental and infer the ground plane', async () => {
  const g = fakeGuest(), m = mk(g);
  const first = await m.observeState({ data: { scan: flat(3), near: [scanRow(1, 64, 1, 'minecraft:air')] } });
  assert.deepEqual([first.changed, first.rejected], [10, 0]);
  assert.equal(g.voxels.size, 10);
  assert.equal(g.voxels.get('1,64,1'), null);                       // air is explicit emptiness, not unknown
  const ground = g.log.at(-1).payload.write.diff.ground;
  assert.deepEqual([ground.y, ground.support], [63, 9]);
  const before = g.revision;
  const again = await m.observeState({ data: { scan: flat(3) } });  // identical picture: no write
  assert.deepEqual([again.changed, again.writes, g.revision], [0, 0, before]);
  const one = await m.observeState({ data: { scan: [scanRow(2, 64, 2, 'minecraft:stone')] } });
  assert.deepEqual([one.changed, g.revision], [1, before + 2]);     // the voxel delta + a refreshed ground estimate (support 9 -> 8)
  assert.equal(inferGround(new Map([['0,1,0', 'a'], ['1,1,0', 'a']])), null);
});

test('large scans chunk below request bounds and the world cap is enforced', async () => {
  const g = fakeGuest(), m = mk(g);
  const out = await m.observeState({ data: { scan: flat(60), near: flat(60, 70) } });
  assert.equal(out.changed, 7200);
  assert.ok(g.log.every(e => JSON.stringify(e).length <= 32768 && (e.payload.write.diff.voxels.length <= LIMITS.chunkVoxels)));
  const more = await m.observeState({ data: { scan: flat(60, 80) } });
  assert.equal(m.worldSize, LIMITS.worldVoxels);
  assert.ok(more.dropped > 0);
});

test('malformed cells are rejected, never forwarded', async () => {
  const g = fakeGuest(), m = mk(g);
  const out = await m.observeState({ data: { scan: [scanRow(1.5, 0, 0, 'minecraft:stone'), scanRow(0, 0, 0, 'Bad Block'), scanRow(1e9, 0, 0, 'minecraft:stone'), null, scanRow(0, 0, 0, 'minecraft:stone')] } });
  assert.deepEqual([out.changed, out.rejected], [1, 4]);
});

test('receipts write verified world diffs and attribute only agent-placed blocks', async () => {
  const g = fakeGuest(), m = mk(g);
  const id = 'action-0123456789ab-4def-8abc-0123456789ab'.replace('0123456789ab-4def-8abc-0123456789ab', '01234567-89ab-4def-8abc-0123456789ab');
  const place = { id, op: 'mc.place', result: { status: 'done', code: 'placed', evidence: { changed: [{ pos: { x: 1, y: 64, z: 1 }, from: 'minecraft:air', to: 'minecraft:oak_planks' }] } } };
  const r = await m.recordReceipt(place);
  assert.deepEqual([r.voxels, r.attributed], [1, 1]);
  assert.equal(g.receipt, '0123456789ab4def8abc0123456789ab');
  assert.deepEqual(g.blocks[0], { agent: 'h_body', at: { x: 1, y: 64, z: 1 }, block: 'minecraft:oak_planks', receipt_id: g.receipt });
  // Digging removes the voxel: verified write, no attribution.
  const dug = await m.recordReceipt({ id: 'action-' + '11111111-2222-4333-8444-555555555555', op: 'mc.dig', result: { status: 'done', evidence: { changed: [{ pos: { x: 1, y: 64, z: 1 }, from: 'minecraft:oak_planks', to: 'minecraft:air' }] } } });
  assert.deepEqual([dug.voxels, dug.attributed, g.voxels.get('1,64,1')], [1, 0, null]);
  // Refused / failed / foreign-id receipts never write.
  const rev = g.revision;
  for (const bad of [{ ...place, result: { ...place.result, status: 'rejected' } }, { ...place, id: 'nope' }, { ...place, result: { status: 'done', evidence: {} } }])
    assert.equal((await m.recordReceipt(bad)).skipped, true);
  assert.equal(g.revision, rev);
});

test('attribution is bounded per receipt', async () => {
  const g = fakeGuest(), m = mk(g);
  const changed = Array.from({ length: 40 }, (_, i) => ({ pos: { x: i, y: 5, z: 0 }, from: 'minecraft:air', to: 'minecraft:stone' }));
  const r = await m.recordReceipt({ id: 'action-' + 'a'.repeat(8) + '-bbbb-4ccc-8ddd-' + 'e'.repeat(12), op: 'mc.place', result: { status: 'done', evidence: { changed } } });
  assert.deepEqual([r.voxels, r.attributed, g.blocks.length], [40, LIMITS.perReceiptAttribution, 1]);
  assert.equal(g.log.length, 2, 'bulk receipt uses one occupancy and one attribution commit, not one per voxel');
});

test('a CAS conflict resyncs and fails without retrying an uncertain write', async () => {
  const g = fakeGuest(), m = mk(g);
  await m.observeState({ data: { scan: flat(3) } });
  g.revision += 5;                                                   // someone else committed
  const sent = g.log.length;
  await assert.rejects(m.observeState({ data: { scan: [scanRow(9, 9, 9, 'minecraft:stone')] } }), /refused/);
  assert.equal(g.log.length, sent + 1);
  assert.equal(m.revision, g.revision);
  assert.equal(m.worldSize, 9);                                      // mirror did not accept the uncommitted cell
  await m.observeState({ data: { scan: [scanRow(9, 9, 9, 'minecraft:stone')] } });   // now in sync
  assert.equal(g.voxels.get('9,9,9'), 'minecraft:stone');
});

test('writes are serialized: concurrent callers never share a revision', async () => {
  const g = fakeGuest(), m = mk(g);
  await Promise.all([1, 2, 3, 4].map(i => m.observeState({ data: { scan: [scanRow(i, 0, 0, 'minecraft:stone')] } })));
  assert.equal(g.revision, g.log.length);
  assert.deepEqual(g.log.map(e => e.payload.expected_revision), g.log.map((_, i) => i));
});

test('CB-1 blueprints and CB-2 palette index into skill-memory and are found by intent', async () => {
  const g = fakeGuest(), m = mk(g);
  const chair = compileDesign(JSON.parse(readFileSync(new URL('../../../evals/creative-design/fixtures/chair.json', import.meta.url))));
  const tower = compileDesign(JSON.parse(readFileSync(new URL('../../../evals/creative-design/fixtures/castle-tower.json', import.meta.url))));
  const idx = await m.indexSkills([blueprintSkill('chair', chair), blueprintSkill('castle-tower', tower), paletteSkill('build-palette', BUILD_BLOCKS)]);
  assert.deepEqual(idx.indexed, ['chair', 'castle-tower', 'build-palette']);
  assert.equal(g.skills.get('chair').data.voxels.length, chair.cells.length);
  assert.equal(g.skills.get('chair').data.voxels.length, 61);
  const found = await m.lookupSkills('build a chair', ['mc.place']);
  assert.equal(found.source, 'guest');
  assert.deepEqual(found.skills.map(s => s.id)[0], 'chair');          // best term overlap first
  assert.deepEqual((await m.lookupSkills('build a chair', [])).skills, []);   // capability gate
  assert.throws(() => blueprintSkill('x', { cells: [] }), /invalid blueprint/);
  assert.throws(() => blueprintSkill('big', { cells: Array.from({ length: 2049 }, (_, i) => ({ x: i, y: 0, z: 0, block: 'minecraft:stone' })) }), /invalid blueprint/);
});

test('Cogent skills index as digest-only records with real capability requirements', async () => {
  const records = loadCogentSkills();
  assert.equal(records.length, 26);
  const waypoints = records.find(r => r.id === 'navigate-waypoints');
  assert.deepEqual(waypoints.requires, ['mc.goto']);
  assert.match(waypoints.managed_code_sha256, /^[0-9a-f]{64}$/);
  assert.equal(waypoints.data, null);
  const wood = records.find(r => r.id === 'gather-wood');
  assert.deepEqual(wood.requires, ['mc.collect', 'mc.goto']);
  assert.match(wood.managed_code_sha256, /^[0-9a-f]{64}$/);
  assert.equal(wood.data, null);
  const g = fakeGuest(), m = mk(g);
  assert.equal((await m.indexSkills(records)).indexed.length, 26);
  const hit = await m.lookupSkills('gather wood', ['mc.collect', 'mc.goto'], 3);
  assert.equal(hit.skills[0].id, 'gather-wood');
});

test('ExpectedDelta stall escalates to set_aside; lookup falls back live, even offline', async () => {
  const g = fakeGuest(), m = mk(g, { now: () => 1_700_000_000_000 });
  await m.indexSkills([blueprintSkill('chair', compileDesign(JSON.parse(readFileSync(new URL('../../../evals/creative-design/fixtures/chair.json', import.meta.url)))))]);
  const delta = new ExpectedDelta(), route = {}, args = { x: 1, y: 2, z: 3, block: 'minecraft:stone' };
  let outcome;
  for (let i = 0; i < 4 && !outcome; i++) {
    const blocked = delta.check(route, 'mc.place', args);
    if (blocked) { outcome = { result: { status: 'rejected', code: blocked.code, evidence: blocked.evidence } }; break; }
    const ticket = delta.begin(route, 'mc.place', args);
    delta.finish(ticket, { source: 'adapter', result: { status: 'done', evidence: { changed: [] } } });
  }
  assert.equal(outcome.result.code, 'stall_detected');
  assert.equal(await m.onOutcome('chair', { result: { status: 'done' } }), null);        // other outcomes ignored
  const entry = await m.onOutcome('chair', outcome);
  assert.deepEqual([entry.skill_id, entry.version, entry.rollback_version], ['chair', 1, null]);
  assert.match(entry.reason, /mc\.place x3/);
  assert.deepEqual(g.aside.map(a => a.skill_id), ['chair']);
  assert.deepEqual((await m.lookupSkills('build a chair', ['mc.place'])).skills, []);
  g.fail = true;                                                                          // guest down: local fallback keeps the filter
  const offline = await m.lookupSkills('build a chair', ['mc.place']);
  assert.deepEqual([offline.source, offline.skills], ['local-fallback', []]);
  const m2 = mk(fakeGuest()); g.fail = false;
  await m2.indexSkills([paletteSkill('p', ['minecraft:stone']), blueprintSkill('chair2', { cells: [{ x: 0, y: 0, z: 0, block: 'minecraft:stone' }] })]);
  m2.setAsideSkill('chair2', 'bad');                                                      // set_aside while guest answers
  assert.deepEqual((await m2.lookupSkills('chair2 blueprint', ['mc.place'])).skills, []);
});

test('core build primitives survive repeated reach/occupied zero-change outcomes', async () => {
  const g = fakeGuest(), m = mk(g);
  for (const skill of ['place','dig','fill_area','clear_area','blueprint']) {
    for (let i=0;i<6;i++) {
      assert.equal(await m.noteProgress(skill, false), null);
      assert.equal(await m.onOutcome(skill, {result:{code:'stall_detected',evidence:{op:'mc.'+skill}}}), null);
    }
    assert.equal(await m.noteProgress(skill, true), null);
  }
  assert.deepEqual(m.setAside, []);
  assert.equal(g.log.filter(e=>e.payload.write?.kind==='set_aside').length, 0);
});

test('restored watchdog bans cannot keep core adapter primitives locked out', async () => {
  const m = mk(fakeGuest());
  const ids = ['place','dig','fill_area','clear_area','blueprint','gather-wood'];
  m.restoreSafety({ coworld: m.coworld, revision: 7, world: {}, set_aside:
    ids.map(skill_id => ({skill_id,version:3,reason:'watchdog: 3 uses without goal progress',set_aside_at:1})) });
  assert.deepEqual(m.setAside.map(a => a.skill_id), ['gather-wood']);
  // Repeated restores retain learned-skill retirement but never revive core bans.
  m.restoreSafety({coworld:m.coworld,revision:8,world:{},set_aside:[{skill_id:'place',version:9}]});
  assert.deepEqual(m.setAside.map(a => a.skill_id), ['gather-wood']);
});

test('goal-serving watchdog sets a skill aside after consecutive no-progress uses', async () => {
  const g = fakeGuest(), m = mk(g, { watchdogLimit: 3 });
  assert.equal(await m.noteProgress('gather-wood', false), null);
  assert.equal(await m.noteProgress('gather-wood', true), null);   // progress resets
  assert.equal(await m.noteProgress('gather-wood', false), null);
  assert.equal(await m.noteProgress('gather-wood', false), null);
  const entry = await m.noteProgress('gather-wood', false);
  assert.match(entry.reason, /watchdog/);
  assert.equal(m.setAside.length, 1);
  const again = await m.setAsideSkill('gather-wood', 'manual');
  assert.equal(again.version, 2);                                  // versioned (guest keeps one entry per skill+version)
});



test('state-before-receipt preserves attribution and clear ground forgets unsupported estimate', async () => {
  const g = fakeGuest(), m = mk(g);
  await m.observeState({ data: { near: flat(3) } });
  const r = await m.recordReceipt({ id: 'a'.repeat(32), op: 'mc.place', result: { status: 'done', evidence: {
    changed: [{ pos: { x: 0, y: 63, z: 0 }, to: 'minecraft:grass_block' }] } } });
  assert.equal(r.attributed, 1);
  await m.observeState({ data: { near: flat(3).map(c => ({ ...c, block: 'minecraft:air' })) } });
  assert.equal(g.log.at(-1).payload.write.diff.clear_ground, true);
  const n = g.log.length;
  assert.equal(await m.occupancy({ x: 0, y: 63, z: 0 }), null);
  assert.equal(g.log.length, n);
});

test('offline top-k excludes retired best hit before truncation; reopen retains safety', async () => {
  const g = fakeGuest(), m = mk(g);
  await m.indexSkills([paletteSkill('build-a', ['minecraft:stone']), paletteSkill('build-b', ['minecraft:stone'])]);
  await m.setAsideSkill('build-a', 'stalled');
  g.fail = true;
  assert.deepEqual((await m.lookupSkills('build', ['mc.place'], 1)).skills.map(s => s.id), ['build-b']);
  const reopened = mk(fakeGuest());
  reopened.restoreSafety({ coworld: 'arena', revision: 7, world: { voxels: [{ at: { x: 1, y: 2, z: 3 }, block: 'minecraft:stone' }] }, set_aside: m.setAside });
  assert.equal(reopened.revision, 7);
  assert.equal(reopened.setAside[0].skill_id, 'build-a');
  assert.equal(await reopened.occupancy({ x: 1, y: 2, z: 3 }), 'minecraft:stone');
});

test('configuration and write bounds are fail-closed', async () => {
  const g = fakeGuest();
  assert.throws(() => new CoworldMemoryBridge({ coworld: 'bad name', source: 's', bodyId: 'h', deliver: g.deliver }), /invalid coworld/);
  assert.throws(() => new CoworldMemoryBridge({ coworld: 'a', source: 's', bodyId: 'h' }), /invalid coworld/);
  const m = mk(g);
  await assert.rejects(m.recordStructure('s', { min: { x: 2, y: 0, z: 0 }, max: { x: 1, y: 0, z: 0 } }), /invalid structure/);
  await m.recordStructure('tower', { min: { x: 0, y: 0, z: 0 }, max: { x: 3, y: 9, z: 3 } });
  assert.equal(g.log.at(-1).payload.write.diff.structures[0].name, 'tower');
  await assert.rejects(m.lookupSkills('x', [], 9), /invalid k/);
});