import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { validatePack, validateStructure } from './validate-pack.mjs';

const sample = fileURLToPath(new URL('../../packs/demo-town/', import.meta.url));
const cli = fileURLToPath(new URL('./validate-pack.mjs', import.meta.url));
function fixture(t, file, mutate) {
  const dir = mkdtempSync(join(tmpdir(), 'villager-pack-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(sample, dir, { recursive: true });
  const path = join(dir, file);
  const value = JSON.parse(readFileSync(path, 'utf8'));
  mutate(value);
  writeFileSync(path, JSON.stringify(value));
  return dir;
}

test('sample pack validates with stable facts', () => {
  const pack = validatePack(sample);
  assert.equal(pack.facts.size, 22);
  assert.equal(pack.villagers.size, 3);
  assert.equal(pack.places.size, 4);
  assert.equal(pack.quests.quests.length, 1);
  assert.equal(pack.facts.get('lore.lanterns').source, 'lore.md');
});
test('CLI succeeds and works outside repository cwd', () => {
  const result = spawnSync(process.execPath, [cli, sample], { cwd: tmpdir(), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Valid pack: 22 facts/);
});

const broken = [
  ['dangling place', 'villagers.json', p => { p.villagers[0].place = 'place.missing'; }, /villager.mira: unresolved place place.missing/],
  ['uncited direction', 'villagers.json', p => { p.villagers[0].scripted_line.fact_ids = []; }, /villager.mira.script: uncited/],
  ['duplicate id', 'places.json', p => { p.directions[0].id = p.places[0].id; }, /place.square: duplicate id/],
  ['duplicate line id', 'villagers.json', p => { p.villagers[1].scripted_line.id = p.villagers[0].scripted_line.id; }, /villager.mira.script: duplicate id/],
  ['wrong direction citation', 'villagers.json', p => { p.villagers[0].scripted_line.fact_ids = ['direction.square.garden']; }, /villager.mira.script: direction/],
  ['place citation is not direction evidence', 'villagers.json', p => { p.villagers[0].scripted_line.fact_ids = ['place.bakery']; }, /villager.mira.script: direction/],
  ['false direction with real citation', 'villagers.json', p => { p.villagers[0].scripted_line.text = 'Copper Bakery is west of Lantern Square.'; }, /villager.mira.script: direction/],
  ['reversed endpoints', 'villagers.json', p => { p.villagers[0].scripted_line.text = 'Lantern Square is east of Copper Bakery.'; }, /villager.mira.script: direction/],
  ['extra unsupported clause', 'villagers.json', p => { p.villagers[0].scripted_line.text += ' Rain Garden is south of Lantern Square.'; }, /villager.mira.script: direction/],
  ['noncanonical directional paraphrase', 'villagers.json', p => { p.villagers[0].scripted_line.text = 'Turn right at Lantern Square.'; }, /villager.mira.script: direction/],
  ['dangling citation', 'villagers.json', p => { p.villagers[0].scripted_line.fact_ids.push('lore.missing'); }, /villager.mira.script: unresolved fact citation lore.missing/],
  ['duplicate citation', 'villagers.json', p => { p.villagers[0].scripted_line.fact_ids.push('direction.square.bakery'); }, /villager.mira.script: duplicate citation/],
  ['direction contradicts coordinates', 'places.json', p => { p.directions[0].direction = 'west'; }, /direction.square.bakery: direction west contradicts/],
  ['dangling direction endpoint', 'places.json', p => { p.directions[0].to = 'place.missing'; }, /direction.square.bakery: unresolved direction endpoint place.missing/],
  ['ambiguous place names', 'places.json', p => { p.places[1].name = p.places[0].name; }, /place.bakery: ambiguous place name/],
  ['bad position type', 'places.json', p => { p.places[0].pos.x = 0.5; }, /places.json.places\[0\].pos.x: expected integer/],
  ['unknown field', 'villagers.json', p => { p.villagers[0].secret = true; }, /unknown field secret/],
  ['missing required field', 'quests.json', p => { delete p.quests[0].states[0].hint; }, /missing hint/],
  ['empty villagers', 'villagers.json', p => { p.villagers = []; }, /array length out of bounds/],
  ['invalid fact id', 'places.json', p => { p.places[0].id = 'bad id'; }, /does not match/],
  ['unknown quest giver', 'quests.json', p => { p.quests[0].giver = 'villager.missing'; }, /quest.basket: unresolved quest giver/],
  ['unknown initial state', 'quests.json', p => { p.quests[0].initial_state = 'state.missing'; }, /quest.basket: unresolved initial quest state/],
  ['unknown next state', 'quests.json', p => { p.quests[0].states[0].next = ['state.missing']; }, /state.basket.offered: unresolved next quest state/],
  ['uncited directional hint', 'quests.json', p => { p.quests[0].states[0].hint.fact_ids = ['state.basket.offered']; }, /state.basket.offered.hint: direction/],
  ['hint cites wrong state', 'quests.json', p => { p.quests[0].states[0].hint.fact_ids = ['state.basket.done', 'direction.square.bakery']; }, /hint must cite its quest state state.basket.offered/],
  ['uncited small talk outside role', 'villagers.json', p => { p.villagers[2].scripted_line.text = 'The basket delivery is complete.'; }, /villager.tavi.script: uncited/],
];
for (const [name, file, mutate, error] of broken) {
  test(`rejects ${name}`, t => assert.throws(() => validatePack(fixture(t, file, mutate)), error));
}

test('CLI failure names bad fact and exits nonzero', t => {
  const dir = fixture(t, 'villagers.json', p => { p.villagers[0].place = 'place.missing'; });
  const result = spawnSync(process.execPath, [cli, dir], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /villager.mira: unresolved place place.missing/);
  assert.equal(result.stdout, '');
});
test('CLI usage exits 2', () => {
  const result = spawnSync(process.execPath, [cli], { encoding: 'utf8' });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Usage:/);
});
test('lore IDs share the global namespace', t => {
  const dir = fixture(t, 'places.json', () => {});
  writeFileSync(join(dir, 'lore.md'), '# Lore\n\n## place.square\n\nA paper lantern glows.\n');
  assert.throws(() => validatePack(dir), /place.square: duplicate id/);
});
test('lore requires stable headings and cannot smuggle directions', t => {
  const dir = fixture(t, 'places.json', () => {});
  writeFileSync(join(dir, 'lore.md'), '# Lore\n\n## lore.false\n\nThe bakery is west of the square.\n');
  assert.throws(() => validatePack(dir), /lore.false: lore must be/);
  writeFileSync(join(dir, 'lore.md'), '# Lore\n\nUnkeyed lore.\n');
  assert.throws(() => validatePack(dir), /lore.md: expected/);
});
test('malformed JSON and missing files report the source', t => {
  const dir = fixture(t, 'places.json', () => {});
  writeFileSync(join(dir, 'places.json'), '{');
  assert.throws(() => validatePack(dir), /places.json:/);
  rmSync(join(dir, 'quests.json'));
  cpSync(join(sample, 'places.json'), join(dir, 'places.json'));
  assert.throws(() => validatePack(dir), /quests.json:/);
});
test('reply schema distinguishes grounded lines and role-limited small talk', () => {
  const small = { kind: 'small_talk', text: 'I am the carpenter.', role: 'carpenter', fact_ids: [] };
  const grounded = { kind: 'grounded', text: 'Rain Garden is north of Lantern Square.', fact_ids: ['direction.square.garden'] };
  const reply = { villager_id: 'villager.tavi', lines: [small, grounded] };
  assert.doesNotThrow(() => validateStructure(reply, 'reply.json'));
  assert.throws(() => validateStructure({ ...reply, lines: [{ ...grounded, fact_ids: [] }] }, 'reply.json'), /allowed shape/);
  assert.throws(() => validateStructure({ ...reply, lines: [{ ...small, fact_ids: ['lore.lanterns'] }] }, 'reply.json'), /allowed shape/);
  assert.throws(() => validateStructure({ ...reply, lines: [small, small, small] }, 'reply.json'), /array length/);
  assert.throws(() => validateStructure({ ...reply, lines: [] }, 'reply.json'), /array length/);
});

test('all declared orientations use Minecraft coordinates', t => {
  const cases = [
    ['north', 0, 0, -1], ['south', 0, 0, 1], ['east', 1, 0, 0], ['west', -1, 0, 0],
    ['northeast', 1, 0, -1], ['northwest', -1, 0, -1], ['southeast', 1, 0, 1], ['southwest', -1, 0, 1],
    ['above', 0, 1, 0], ['below', 0, -1, 0],
  ];
  for (const [direction, x, y, z] of cases) {
    const dir = fixture(t, 'places.json', p => {
      p.places.push({ id: 'place.test', name: 'Test Place', pos: { x, y: 64 + y, z } });
      p.directions.push({ id: 'direction.test', from: 'place.square', to: 'place.test', direction });
    });
    assert.doesNotThrow(() => validatePack(dir), direction);
  }
});
