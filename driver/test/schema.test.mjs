import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SPEC_DIR, codes, index, schemas, opNames, eventNames, actionSchema, eventSchema, opKind,
  validateMessage, validateResult,
} from '../src/schema.mjs';

const WIRE_MD = readFileSync(fileURLToPath(new URL('../../docs/demo/wire.md', import.meta.url)), 'utf8');
const EXAMPLE_KEYS = new Set(['direction', 'kind', 'op', 'why', 'expect_code', 'message']);
const KIND_DIRECTION = {
  hello: 'to_adapter', action: 'to_adapter',
  hello_result: 'to_runtime', result: 'to_runtime', error: 'to_runtime', event: 'to_runtime',
};

function loadExamples(which) {
  const dir = join(SPEC_DIR, 'examples', which);
  return readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
    .map((f) => ({ file: f, ...JSON.parse(readFileSync(join(dir, f), 'utf8')) }));
}
const valid = loadExamples('valid');
const invalid = loadExamples('invalid');

// Rows of the first markdown table after a line starting with `marker`: arrays of cell strings.
function tableUnder(marker) {
  const start = WIRE_MD.indexOf(`\n${marker}`);
  assert.ok(start >= 0, `wire.md has no "${marker}"`);
  const rest = WIRE_MD.slice(WIRE_MD.indexOf('\n', start + 1) + 1);
  const lines = rest.split('\n');
  const first = lines.findIndex((l) => l.startsWith('|'));
  const rows = [];
  for (const l of lines.slice(first)) {
    if (!l.startsWith('|')) break;
    rows.push(l.split('|').slice(1, -1).map((c) => c.trim()));
  }
  return rows.slice(2); // drop header and separator
}
const ticks = (cell) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);

test('examples are wrapped as {direction, kind, message}', () => {
  for (const ex of [...valid, ...invalid]) {
    for (const k of Object.keys(ex)) if (k !== 'file') assert.ok(EXAMPLE_KEYS.has(k), `${ex.file}: unknown key ${k}`);
    assert.ok(['to_adapter', 'to_runtime'].includes(ex.direction), `${ex.file}: direction`);
    assert.ok('message' in ex, `${ex.file}: message`);
  }
});

for (const ex of valid) {
  test(`valid/${ex.file} is accepted as ${ex.kind}`, () => {
    assert.equal(KIND_DIRECTION[ex.kind], ex.direction, 'kind and direction agree');
    const r = validateMessage(ex.direction, ex.message, { op: ex.op });
    assert.deepEqual(r.errors, []);
    assert.equal(r.ok, true);
    assert.equal(r.kind, ex.kind);
  });
}

for (const ex of invalid) {
  test(`invalid/${ex.file} is refused`, () => {
    const r = validateMessage(ex.direction, ex.message, { op: ex.op });
    assert.equal(r.ok, false, `accepted: ${ex.why ?? ''}`);
    assert.ok(r.errors.length > 0, 'refusal gives a reason');
    if (ex.expect_code) assert.equal(r.code, ex.expect_code);
  });
}

test('examples cover every message kind', () => {
  const has = (pred) => valid.some(pred);
  assert.ok(has((e) => e.kind === 'hello'), 'hello request');
  assert.ok(has((e) => e.kind === 'hello_result'), 'hello result');
  for (const op of opNames()) {
    assert.ok(has((e) => e.kind === 'action' && e.message.method === op), `action ${op}`);
    assert.ok(has((e) => e.kind === 'result' && e.op === op && e.message.result.status === 'done'), `done result ${op}`);
  }
  for (const ev of eventNames()) assert.ok(has((e) => e.kind === 'event' && e.message.method === ev), `event ${ev}`);
  for (const [status, list] of Object.entries(codes.status)) {
    for (const code of list) {
      assert.ok(has((e) => e.kind === 'result' && e.message.result.status === status && e.message.result.code === code),
        `result ${status}/${code}`);
    }
  }
  for (const { data_code } of codes.jsonrpc_errors) {
    assert.ok(has((e) => e.kind === 'error' && e.message.error.data.code === data_code), `error ${data_code}`);
  }
  for (const code of ['bad_message', 'unknown_op', 'bad_args']) {
    assert.ok(invalid.some((e) => e.expect_code === code), `an invalid example refused with ${code}`);
  }
});

test('every action and event in wire.md has a schema, and nothing else does', () => {
  const ops = tableUnder('## Actions').map((r) => ticks(r[0])[0]).sort();
  const events = tableUnder('## Events').map((r) => ticks(r[0])[0]).sort();
  assert.deepEqual(opNames(), ops);
  assert.deepEqual(eventNames(), events);
  assert.equal(ops.length, 42);
  assert.equal(events.length, 12);
  for (const op of ops) assert.ok(actionSchema(op)?.properties?.args, `${op} has args`);
  for (const ev of events) assert.ok(eventSchema(ev)?.properties?.[ev === 'server.health' ? 'mspt' : 'data'], `${ev} has payload`);
});

test('index.json matches the files', () => {
  assert.deepEqual(Object.keys(index.ops).sort(), opNames());
  assert.deepEqual(Object.keys(index.events).sort(), eventNames());
  for (const [op, e] of Object.entries(index.ops)) {
    assert.equal(e.file, `ops/${op}.json`);
    assert.equal(e.done_code, codes.done_code_by_op[op]);
  }
  for (const [ev, e] of Object.entries(index.events)) assert.equal(e.file, `events/${ev}.json`);
  for (const f of [...Object.values(index.hello), ...Object.values(index.framing), index.result]) {
    assert.ok(schemas.has(f), f);
  }
});

test('tasks and instant actions follow wire.md', () => {
  const tasks = opNames().filter((op) => opKind(op) === 'task');
  const instant = opNames().filter((op) => opKind(op) === 'instant');
  assert.deepEqual(tasks, ['mc.attack', 'mc.blueprint', 'mc.breed', 'mc.clear_area', 'mc.collect', 'mc.craft', 'mc.dig', 'mc.dig_down', 'mc.eat', 'mc.escape_liquid', 'mc.explore', 'mc.feed', 'mc.fill_area', 'mc.follow', 'mc.give', 'mc.goto', 'mc.harvest', 'mc.ignite', 'mc.interact', 'mc.pickup', 'mc.place', 'mc.seal_liquid', 'mc.sleep', 'mc.smelt', 'mc.store', 'mc.take', 'mc.till_sow', 'mc.torch', 'mc.trade', 'mc.vein_mine', 'mc.view_container', 'villager.move']);
  assert.deepEqual(instant, ['mc.claim_subzone', 'mc.preview', 'mc.query', 'mc.reply', 'mc.spawn_entity', 'mc.stop', 'menu.open', 'villager.look', 'villager.say', 'villager.say_local']);
});

test('arg ranges and defaults follow wire.md', () => {
  const arg = (op, a) => actionSchema(op).properties.args.properties[a];
  assert.deepEqual([arg('mc.goto', 'r').minimum, arg('mc.goto', 'r').maximum, arg('mc.goto', 'r').default], [1, 8, 1]);
  assert.deepEqual([arg('mc.follow', 'dist').minimum, arg('mc.follow', 'dist').maximum, arg('mc.follow', 'dist').default], [2, 8, 3]);
  assert.deepEqual(arg('mc.query', 'what').enum, ['nearest_blocks', 'inventory', 'entities', 'clear_path', 'ground', 'owner', 'structure', 'heightmap', 'can_reach', 'voxel_projection', 'blocks', 'nearest_open']);
  assert.deepEqual(Object.keys(actionSchema('mc.stop').properties.args.properties), ['owner_stop_epoch']);
  assert.equal(arg('mc.stop', 'owner_stop_epoch').type, 'string');
  assert.deepEqual(actionSchema('mc.stop').properties.args.required, undefined);
  const defs = schemas.get('defs.json').$defs;
  assert.deepEqual([defs.deadline_s.minimum, defs.deadline_s.maximum], [1, 60]);
  assert.equal(defs.action_id.maxLength, 128);
});

test('every code in codes.json appears in wire.md under the same status', () => {
  const rows = tableUnder('## Status and reason codes');
  const byStatus = {};
  for (const r of rows) {
    const [status] = ticks(r[0]);
    (byStatus[status] ??= new Set());
    for (const c of ticks(r[1])) byStatus[status].add(c);
  }
  assert.deepEqual(Object.keys(codes.status).sort(), Object.keys(byStatus).sort());
  for (const [status, list] of Object.entries(codes.status)) {
    assert.deepEqual([...list].sort(), [...byStatus[status]].sort(), status);
  }
  // done codes are exactly the per-op done codes
  assert.deepEqual([...codes.status.done].sort(), [...new Set(Object.values(codes.done_code_by_op))].sort());
});

test('JSON-RPC errors and close codes in codes.json match wire.md', () => {
  const rows = tableUnder('- **An error** means');
  const fromMd = rows.map((r) => ({
    code: Number(r[0]), data_code: ticks(r[1])[0],
    close: /`(\d{4})`/.exec(r[3]) ? Number(/`(\d{4})`/.exec(r[3])[1]) : null,
  }));
  assert.deepEqual(codes.jsonrpc_errors.map(({ code, data_code, close }) => ({ code, data_code, close })), fromMd);
  for (const [cc, name] of Object.entries(codes.close_codes)) {
    assert.match(WIRE_MD, new RegExp(`\`${cc}\` ${name.split('_')[0]}`), `close code ${cc}`);
  }
});

test('schemas encode codes.json', () => {
  const result = schemas.get('result.schema.json');
  assert.deepEqual(result.properties.status.enum, Object.keys(codes.status));
  assert.deepEqual(
    Object.fromEntries(result.oneOf.map((b) => [b.properties.status.const, b.properties.code.enum])),
    codes.status,
  );
  const error = schemas.get('jsonrpc/error.json');
  assert.deepEqual(
    error.properties.error.oneOf.map((b) => [b.properties.code.const, b.properties.data.properties.code.const]),
    codes.jsonrpc_errors.map((e) => [e.code, e.data_code]),
  );
  for (const op of opNames()) {
    assert.equal(actionSchema(op).$defs.done.properties.code.const, codes.done_code_by_op[op], op);
  }
});

test('every schema has a $id matching its path and only relative $refs', () => {
  const base = schemas.get('defs.json').$id.replace(/defs\.json$/, '');
  for (const [path, s] of schemas) {
    assert.equal(s.$id, base + path, path);
    assert.equal(s.$schema, 'https://json-schema.org/draft/2020-12/schema', path);
    JSON.stringify(s, (k, v) => {
      if (k === '$ref') assert.ok(!/^[a-z]+:/.test(v), `${path}: absolute $ref ${v}`);
      if (k === '$dynamicRef' || k === 'format') assert.fail(`${path}: ${k} is not allowed`);
      return v;
    });
  }
});

test('validateResult checks a done result against its op', () => {
  const r = { status: 'done', code: 'arrived', note: '', evidence: { pos: { x: 1, y: 2, z: 3 } } };
  assert.equal(validateResult('mc.goto', r).ok, true);
  assert.equal(validateResult(undefined, r).ok, true);
  assert.equal(validateResult('mc.place', r).ok, false);
  assert.equal(validateResult('mc.nope', r).ok, false);
  // Non-done evidence is not held to the op's done shape.
  assert.equal(validateResult('mc.place', { status: 'rejected', code: 'busy', note: '', evidence: {} }).ok, true);
});

test('mc.place accepts an optional expected block only as a resource ID', () => {
  const message = structuredClone(valid.find(ex => ex.file === 'action.mc.place.json').message);
  message.params.args.expectedBlock = 'minecraft:air';
  assert.equal(validateMessage('to_adapter', message).ok, true);
  message.params.args.expectedBlock = 42;
  assert.equal(validateMessage('to_adapter', message).ok, false);
});

test('validateMessage rejects an unknown direction', () => {
  assert.throws(() => validateMessage('sideways', {}), /direction/);
});