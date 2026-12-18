import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { ACT_KINDS, BASE_KINDS, SKILL_KINDS, UPSTREAM_SHA } from './fixtures/coworld-act-kinds.mjs';

const root = new URL('../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
// CraftMax-only owner-only chat, not an upstream act (align-wire-names, #23).
const CK_ONLY_NON_ACTS = Object.freeze(['reply']);
// Every omitted action has a concrete owner, not a namespace-wide exemption.
const LATER_IDEAS = Object.freeze({});
// Narrow optional profiles owned by an idea can ship without widening the public minimum.
const OPTIONAL_PROFILES = Object.freeze(Object.fromEntries(
  ['seal_liquid','escape_liquid','dig_down','to_surface','flee'].map(name=>[`mc.${name}`,'coworld-act-parity'])));
const sorted = (values) => [...new Set(values)].sort();
const names = (cell) => [...cell.matchAll(/`([a-z_]+\.[a-z_]+)`/g)].map((m) => m[1]);

// A pipe inside inline code (or an escaped pipe) is not a cell boundary.
function cells(line) {
  const result = [];
  let cell = '', ticks = '', escaped = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (escaped) { cell += char; escaped = false; continue; }
    if (char === '\\') { cell += char; escaped = true; continue; }
    if (char === '`') {
      let run = '`';
      while (line[i + 1] === '`') { run += '`'; i++; }
      if (!ticks) ticks = run;
      else if (ticks === run) ticks = '';
      cell += run;
    } else if (char === '|' && !ticks) { result.push(cell.trim()); cell = ''; }
    else cell += char;
  }
  result.push(cell.trim());
  if (!result[0]) result.shift();
  if (!result.at(-1)) result.pop();
  return result;
}

function interfaceNames(markdown) {
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex((line) => /^##\s+Operations\s*$/.test(line));
  assert.ok(start >= 0, 'interface.md must have an Operations section');
  const actions = new Set(), events = new Set(), detailed = new Set(), required = new Set();
  let requiredTable = false, groupTables = 0, actionTables = 0;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^##\s/.test(lines[i])) break;
    if (/^\*\*Actions every helper supports\./.test(lines[i])) requiredTable = true;
    if (/^\*\*Optional actions\./.test(lines[i])) requiredTable = false;
    if (!/^\s*\|/.test(lines[i])) continue;
    const header = cells(lines[i]);
    if (!/^\s*\|/.test(lines[i + 1] ?? '') ||
        !cells(lines[i + 1]).every((c) => /^:?-{3,}:?$/.test(c))) continue;
    const actionColumn = header.findIndex((c) => /^Actions(?:\s|$)/.test(c));
    const eventColumn = header.findIndex((c) => /^Events(?:\s|$)/.test(c));
    const detailColumn = header.indexOf('Action');
    if (actionColumn >= 0) groupTables++;
    if (detailColumn >= 0) actionTables++;
    i += 2;
    for (; i < lines.length && /^\s*\|/.test(lines[i]); i++) {
      const row = cells(lines[i]);
      assert.equal(row.length, header.length, `malformed Operations table row: ${lines[i]}`);
      if (actionColumn >= 0) for (const name of names(row[actionColumn])) actions.add(name);
      if (eventColumn >= 0) for (const name of names(row[eventColumn])) events.add(name);
      if (detailColumn >= 0) for (const name of names(row[detailColumn])) {
        detailed.add(name);
        if (requiredTable) required.add(name);
      }
    }
    i--;
  }
  assert.equal(groupTables, 1, 'expected one Operations group table');
  assert.ok(actionTables >= 2, 'expected required and optional Action tables');
  assert.ok(required.size > 0, 'required action table must not be empty');
  assert.deepEqual(sorted([...actions].filter((name) => name.startsWith('mc.'))), sorted(detailed),
    'Operations summary and detailed mc action tables drifted');
  return { actions, events, required };
}

function checkSpecNames(actual, documented, later = LATER_IDEAS) {
  for (const [name, owner] of Object.entries(later)) {
    assert.ok(documented.has(name), `stale later-idea exception: ${name}`);
    assert.match(owner, /^[a-z][a-z0-9-]+$/, `${name}: owning idea slug`);
    assert.ok(existsSync(new URL(`docs/ideas/${owner}.md`, root)), `${name}: missing owning idea ${owner}`);
    assert.ok(!actual.includes(name), `${name} is implemented; remove its later-idea exception`);
  }
  for(const [name,owner] of Object.entries(OPTIONAL_PROFILES)) {
    assert.ok(!documented.has(name),`${name}: public documentation now owns this operation; remove profile exception`);
    assert.ok(existsSync(new URL(`docs/ideas/${owner}.md`,root)),`${name}: missing profile owner`);
  }
  assert.deepEqual(sorted(actual), sorted([...documented,...Object.keys(OPTIONAL_PROFILES)].filter((name) => !Object.hasOwn(later, name))),
    'spec operations must equal interface Operations actions minus explicitly owned later ideas');
}

function checkRequiredActs(required, acts, exceptions = CK_ONLY_NON_ACTS) {
  assert.deepEqual(exceptions, ['reply'], 'only owner-only reply is a CraftMax non-act');
  for (const name of exceptions) {
    assert.ok(required.has(`mc.${name}`), `stale CraftMax-only non-act: ${name}`);
    assert.ok(!acts.includes(name), `${name} is now upstream; reconsider CraftMax-only exception`);
  }
  for (const name of required) {
    assert.match(name, /^mc\.[a-z_]+$/);
    const kind = name.slice(3);
    if (!exceptions.includes(kind)) assert.ok(acts.includes(kind), `${name} is not an upstream act at ${UPSTREAM_SHA}`);
  }
}

const documented = interfaceNames(read('docs/interface.md'));
// coworld-act-parity deliberately extends the wire without editing the frozen interface.
// Keep the extension explicit and require its public wire documentation and owning idea.
const hazardExtensions = ['mc.seal_liquid', 'mc.escape_liquid', 'mc.dig_down'];
for (const name of hazardExtensions) {
  assert.ok(read('docs/demo/wire.md').includes(`\`${name}\``), `${name}: missing wire documentation`);
  assert.ok(read('docs/ideas/coworld-act-parity.md').includes(`\`${name}`), `${name}: missing owning idea`);
  documented.actions.add(name);
}

test('T-SCHEMA-names: spec ops exactly match interface tables, with owned later ideas', () => {
  const index = JSON.parse(read('spec/v0.1/index.json'));
  for (const name of [...Object.keys(index.ops), ...Object.keys(index.events), ...documented.actions]) {
    assert.doesNotMatch(name, /currency|money|coins?|payment|purchase|balance/i, 'no currency operation');
  }
  // hello is the separately indexed connection handshake, not a body operation.
  assert.ok(index.hello?.params && index.hello?.result, 'hello remains a separate handshake');
  checkSpecNames(Object.keys(index.ops), documented.actions);
  const files = readdirSync(new URL('spec/v0.1/ops/', root))
    .filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5));
  assert.deepEqual(sorted(files), sorted(Object.keys(index.ops)), 'ops directory and index must agree');
});

test('T-SCHEMA-names: required mc actions are true pinned upstream acts except reply', () => {
  assert.equal(UPSTREAM_SHA, 'f4af93966fa0dd5254a7bec93654a860419f3905');
  assert.deepEqual(ACT_KINDS, [...BASE_KINDS, ...SKILL_KINDS]);
  assert.equal(new Set(ACT_KINDS).size, ACT_KINDS.length, 'upstream fixture has no duplicate acts');
  checkRequiredActs(documented.required, ACT_KINDS);
});

test('names checker distinguishes events and actions across all Operations groups', () => {
  assert.ok(documented.actions.has('villager.say'));
  assert.ok(documented.actions.has('menu.open'));
  assert.ok(documented.events.has('body.appeared'));
  assert.ok(documented.events.has('body.gone'));
  assert.ok(documented.events.has('body.arrived'));
  assert.ok(documented.events.has('body.departed'));
  for (const name of documented.events) assert.ok(!documented.actions.has(name), `${name} is not an action`);
  const changed = interfaceNames(read('docs/interface.md')
    .replaceAll('\n|', '\n  |').replaceAll('\n', '\r\n')
    .replace('`mc.take`, `mc.store` | `item`', '`mc.take`, `mc.store` | `item|count`'));
  assert.deepEqual(sorted([...changed.actions, ...hazardExtensions]), sorted(documented.actions));
  assert.deepEqual(sorted(changed.required), sorted(documented.required));
  assert.deepEqual(cells('| `x|y` | escaped \\| pipe |'), ['`x|y`', 'escaped \\| pipe']);
});

test('names checker catches missing, added, deferred and unowned operation drift', () => {
  const expected = [...documented.actions,...Object.keys(OPTIONAL_PROFILES)].filter((name) => !Object.hasOwn(LATER_IDEAS, name));
  checkSpecNames(expected, documented.actions);
  assert.throws(() => checkSpecNames(expected.filter(name=>name!=="mc.flee"),documented.actions));
  for(const name of Object.keys(OPTIONAL_PROFILES)) assert.ok(!documented.required.has(name));
  assert.throws(() => checkSpecNames(expected.filter((name) => name !== 'mc.goto'), documented.actions));
  assert.throws(() => checkSpecNames([...expected, 'mc.teleport'], documented.actions));
  assert.throws(() => checkSpecNames(expected, documented.actions, {'mc.give':'owner-transfer-primitive'}), /remove its later-idea exception/);
  assert.throws(() => checkSpecNames(expected, new Set([...documented.actions, 'menu.close'])));
  assert.throws(() => checkSpecNames(expected, documented.actions, { ...LATER_IDEAS, 'mc.teleport': 'optional-acts' }), /stale later-idea/);
  assert.throws(() => checkSpecNames(expected, documented.actions, { ...LATER_IDEAS, 'mc.give': 'missing-owner-idea' }), /missing owning idea/);
});

test('names checker catches upstream drift and widening the CraftMax-only exemption', () => {
  assert.throws(() => checkRequiredActs(documented.required, ACT_KINDS.filter((name) => name !== 'goto')), /mc.goto is not an upstream act/);
  assert.throws(() => checkRequiredActs(new Set([...documented.required, 'mc.teleport']), ACT_KINDS), /mc.teleport is not an upstream act/);
  assert.throws(() => checkRequiredActs(documented.required, ACT_KINDS, ['reply', 'teleport']), /only owner-only reply/);
  assert.throws(() => checkRequiredActs(documented.required, [...ACT_KINDS, 'reply']), /reconsider CraftMax-only exception/);
});
