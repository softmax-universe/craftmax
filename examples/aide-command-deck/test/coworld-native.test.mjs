// Native qualification (build companion first); offline fast checks live separately.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CogletHost } from '../coglet-host.mjs';
import { CoworldMemoryBridge, paletteSkill } from '../coworld-memory.mjs';
import { craftmaxMemoryCatalog } from '../coworld-catalog.mjs';

const bin = process.env.COGLET_BIN ?? fileURLToPath(new URL('../../coglet-companion/target/release/craftmax-coglet-companion', import.meta.url));
test('compiled coworld guest commits voxels, attribution, skills, safety and reopen', { skip: !existsSync(bin) }, async t => {
  const root = mkdtempSync(join(tmpdir(), 'coworld-native-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const stateRoot = join(root, 'state');
  execFileSync(bin, ['--init', '--approve-bootstrap', stateRoot]);
  let host = new CogletHost({ bin, stateRoot, timeoutMs: 30000 });
  t.after(async () => { await host.close(); });
  await host.boot();
  const source = 'hub:' + 'e'.repeat(64);
  const open = () => new CoworldMemoryBridge({ coworld: 'craftmax', bodyId: 'h_pip', source,
    deliver: async event => (await host.event('coworld', event)).memory_reply });
  let m = open();
  await m.observeState({ data: { near: [{ pos: { x: 1, y: 64, z: 1 }, block: 'minecraft:stone' }] } });
  assert.equal(await m.occupancy({ x: 1, y: 64, z: 1 }), 'minecraft:stone');
  await m.recordReceipt({ id: 'action-' + 'a'.repeat(32), op: 'mc.place', result: {
    status: 'done', evidence: { changed: [{ pos: { x: 1, y: 64, z: 1 }, to: 'minecraft:stone' }] } } });
  const indexed = await m.indexSkills([paletteSkill('build-a', ['minecraft:stone']), paletteSkill('build-b', ['minecraft:stone'])]);
  assert.deepEqual(indexed.skipped, []);
  assert.equal((await m.lookupSkills('build', ['mc.place'])).skills.length, 2);
  await m.setAsideSkill('build-a', 'expected delta stall');
  assert.deepEqual((await m.lookupSkills('build', ['mc.place'])).skills.map(s => s.id), ['build-b']);
  const query = async kind => (await host.event('coworld', { source, kind: 'memory.command',
    correlation_id: 'c'.repeat(32), seq: Date.now(), logical_time: Date.now(),
    payload: { method: 'memory.query', coworld: 'craftmax', query: { kind } } })).memory_reply;
  assert.equal((await query('agent_blocks')).value.entries.length, 1);
  const before = m.revision;
  await host.close();
  host = new CogletHost({ bin, stateRoot, timeoutMs: 30000 });
  await host.boot();
  m = open();
  m.restoreSafety((await query('safety')).value);
  assert.equal(m.revision, before);
  assert.equal(m.setAside[0].skill_id, 'build-a');
  // Full real catalog catches cumulative serialization/validation compute limits
  // that two tiny fixture skills do not exercise.
  const catalog = craftmaxMemoryCatalog(['mc.place', 'mc.dig', 'mc.blueprint']);
  const full = await m.indexSkills(catalog);
  assert.deepEqual(full.skipped, []);
  assert.equal(full.indexed.length, catalog.length);
  assert.ok((await m.lookupSkills('cow', ['mc.place'])).skills.some(s => s.id === 'cow'));
  await m.setAsideSkill('cow', 'native full-catalog fallback');
  assert.ok(!(await m.lookupSkills('cow', ['mc.place'])).skills.some(s => s.id === 'cow'));
  assert.equal(await m.occupancy({ x: 1, y: 64, z: 1 }), 'minecraft:stone');
  // Rank the retained tiny fixture first. A broad full-catalog query may exceed
  // the guest's bounded reply and legitimately fall back to this session's index.
  const retained = await m.lookupSkills('build b', ['mc.place'], 1);
  assert.equal(retained.source, 'guest');
  assert.deepEqual(retained.skills.map(s => s.id), ['build-b']);
});
