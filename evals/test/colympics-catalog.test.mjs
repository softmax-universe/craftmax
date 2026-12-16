import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { loadCatalog, validateCatalog, listEvents } from '../colympics/catalog.mjs';
const clone = () => structuredClone(loadCatalog());
const cli = args => spawnSync(process.execPath, [new URL('../colympics/run.mjs', import.meta.url).pathname, ...args], { encoding: 'utf8', cwd: '/' });

test('12 unique source events, definitions, 600-second source limit and closed references', () => {
  const catalog = loadCatalog();
  assert.equal(catalog.events.length, 12);
  assert.equal(new Set(catalog.events.map(e => e.id)).size, 12);
  assert.deepEqual(catalog.events.map(e => e.id), ['parkour', 'blueprint', 'gauntlet', 'deep_dive',
    'boat', 'kitchen', 'spleef', 'cargo_hold', 'nightwatch', 'maze', 'blind_vault', 'wool']);
  for (const event of catalog.events) {
    assert.equal(event.timeLimitSeconds, 600);
    assert.ok(event.brief.length > 20);
    assert.equal(Object.keys(event.earning).length, 5);
  }
});

test('shipped catalog is entirely deferred with concrete missing executor/grader/snapshot/capabilities', () => {
  for (const event of listEvents(loadCatalog())) {
    assert.equal(event.status, 'deferred');
    for (const term of ['executor', 'grader', 'snapshot', 'capability']) {
      assert.ok(event.missing.some(reason => reason.toLowerCase().includes(term)), `${event.id}: ${term}`);
    }
  }
});

test('each prerequisite independently gates readiness; schemas alone never provide capabilities', () => {
  const catalog = loadCatalog(), event = catalog.events[0];
  const executor = () => {};
  executor.supportedActs = new Set(event.requiredActs);
  const bindings = { executors: { [event.executor]: executor }, graders: { [event.grader]: () => {} },
    snapshots: { [event.snapshot]: () => {} }, capabilities: Object.fromEntries(event.requiredCapabilities.map(c => [c, () => {}])) };
  assert.equal(listEvents(catalog, bindings)[0].status, 'runnable');
  for (const kind of Object.keys(bindings)) {
    const partial = { ...bindings, [kind]: {} };
    assert.equal(listEvents(catalog, partial)[0].status, 'deferred', kind);
  }
  executor.supportedActs.delete(event.requiredActs[0]);
  assert.equal(listEvents(catalog, bindings)[0].status, 'deferred');
});

test('reject malformed definitions, unknown acts, duplicate events and dangling references', () => {
  const mutations = [
    c => c.events.pop(), c => c.events[1].id = c.events[0].id, c => c.events[0].id = 'unknown',
    c => c.events[0].timeLimitSeconds = 0, c => c.events[0].timeLimitSeconds = 1.5,
    c => c.events[0].brief = '', c => delete c.events[0].earning.XP,
    c => c.events[0].requiredActs.push('mc.jump'), c => c.events[0].requiredActs = [],
    c => c.events[0].requiredActs.push(c.events[0].requiredActs[0]),
    c => c.events[0].requiredCapabilities = ['unknown'],
    ...['executor', 'grader', 'snapshot'].map(field => c => c.events[0][field] = 'unknown'),
    c => delete c.prerequisites.graders.parkour,
    c => c.prerequisites.executors.parkour.missing = '',
    c => c.prerequisites.executors.parkour.implemented = true,
    c => c.events[0].status = 'runnable', c => c.schemaVersion = 2,
  ];
  for (const mutation of mutations) {
    const catalog = clone(); mutation(catalog);
    assert.throws(() => validateCatalog(catalog), /Invalid Colympics catalog/);
  }
});

test('reject dangling or data-only implementation bindings', () => {
  const bindings = { executors: { unknown: () => {} }, graders: {}, snapshots: {}, capabilities: {} };
  assert.throws(() => listEvents(loadCatalog(), bindings), /dangling/);
  bindings.executors = { parkour: true };
  assert.throws(() => listEvents(loadCatalog(), bindings), /implemented code/);
});

test('CLI lists exactly 12 deferred entries from any cwd, without scores or execution', () => {
  const result = cli(['--list']);
  assert.equal(result.status, 0, result.stderr);
  const lines = result.stdout.trim().split('\n');
  assert.equal(lines.length, 12);
  assert.equal(new Set(lines.map(line => line.split(' ')[0])).size, 12);
  assert.ok(lines.every(line => line.includes('— deferred — 600s')));
  assert.doesNotMatch(result.stdout, /\b(score|win|loss|tie)\b/i);
});

test('CLI rejects all execution options, positionals, repeated list and empty args', () => {
  for (const args of [[], ['parkour'], ['--game', 'parkour'], ['--list', '--seed', '1'],
    ['--list', '--list'], ['--list=true'], ['--server', '/tmp'], ['--list', '--out', 'result.json'],
    ['--list', '--'], ['--list', '--model', 'fake']]) {
    const result = cli(args);
    assert.notEqual(result.status, 0);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /Catalog only/);
  }
});
