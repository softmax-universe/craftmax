import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, statSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { randomBytes } from 'node:crypto';
import { Connector } from '../index.mjs';
import { WireLog } from '../wire-log.mjs';
import { WorldTape, validateWorldTapeRow, WORLD_TAPE_MAX_BYTES } from '../world-tape.mjs';
import { endpoint, bodyId, until } from './endpoint.mjs';

const rows = path => gunzipSync(readFileSync(path)).toString().trim().split('\n').filter(Boolean).map(JSON.parse);
function files(t) {
  const dir = mkdtempSync(join(tmpdir(), 'world-tape-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return { tapePath: join(dir, 'world.jsonl.gz'), logPath: join(dir, 'wire.jsonl') };
}
async function setup(t, options = {}) {
  const paths = files(t), wireLog = new WireLog(paths.logPath), worldTape = new WorldTape(paths.tapePath, options);
  const e = await endpoint(t, { hold: true });
  const c = new Connector({ servers: [e.config], wireLog, worldTape, minIntervalMs: 1 });
  t.after(() => { c.stop(); worldTape.close(); wireLog.close(); });
  const status = []; c.on('status', s => status.push(s)); c.start();
  await until(() => c.routes.size);
  return { ...paths, c, e, wireLog, worldTape, status };
}
function state(e) {
  const event = JSON.parse(readFileSync(new URL('../../spec/v0.1/examples/valid/event.mc.state.json', import.meta.url))).message;
  Object.assign(event.params, { body: bodyId(1), seq: ++e.latest.seq });
  Object.assign(event.params.data, {
    pos: { x: 1, y: 64, z: 2 },
    owner: { online: true, player: 'p_ownerHash', pos: { x: 3, y: 64, z: 2 } },
    near: [{ pos: { x: 2, y: 64, z: 2 }, block: 'minecraft:stone' }], scan: [],
    entities: [{ kind: 'minecraft:player', player: 'p_visitorHash', pos: { x: 4, y: 64, z: 2 }, name: 'PrivateVisitorName' }],
  });
  return event;
}

test('opt-in sockets: observation projection, exact scoped action/receipt joins, no names/chat or extra requests', async t => {
  const { c, e, tapePath, logPath } = await setup(t);
  const event = state(e);
  e.latest.send(JSON.stringify(event));
  await until(() => statSync(tapePath).size > 0);
  const pending = c.act('mc.dig', bodyId(1), { x: 2, y: 64, z: 2 });
  await until(() => e.applications.length === 1);
  const request = e.applications[0];
  e.latest.send(JSON.stringify({ jsonrpc: '2.0', id: request.id, result: {
    status: 'done', code: 'broken', note: 'PrivateOwnerName PrivateChatText',
    evidence: { held: null, changed: [{ pos: { x: 2, y: 64, z: 2 }, from: 'minecraft:stone', to: 'minecraft:air' }] },
  } }));
  assert.equal((await pending).source, 'adapter');
  const tape = rows(tapePath), wire = readFileSync(logPath, 'utf8').trim().split('\n').map(JSON.parse);
  assert.ok(tape.every(validateWorldTapeRow));
  assert.deepEqual(new Set(tape.map(r => r.kind)), new Set(['poses', 'snapshot', 'action', 'block']));
  for (const r of tape) {
    const matches = wire.filter(w => w.session === r.session && w.seq === r.seq && w.server === r.server && w.generation === r.generation);
    assert.equal(matches.length, 1);
    if (r.kind === 'action') assert.equal(matches[0].payload.message.id, r.trace);
  }
  const actions = tape.filter(r => r.kind === 'action');
  assert.deepEqual(actions.map(r => r.data.phase), ['attempt', 'receipt']);
  assert.ok(actions.every(r => r.trace === request.id));
  assert.equal(tape.find(r => r.kind === 'block').data.block, 'minecraft:air');
  assert.deepEqual(tape.find(r => r.kind === 'poses').data.poses.map(p => p.actor), [bodyId(1), 'p_ownerHash', 'p_visitorHash']);
  const text = gunzipSync(readFileSync(tapePath)).toString();
  for (const secret of ['PrivateVisitorName', 'PrivateOwnerName', 'PrivateChatText', 'fixture-token']) assert.ok(!text.includes(secret));
  assert.equal(statSync(tapePath).mode & 0o777, 0o600);
  assert.equal(e.applications.length, 1);
  assert.throws(() => new WorldTape(tapePath), /EEXIST/);
});

test('rejected, protocol and uncertain outcomes never become successful world changes', async t => {
  for (const mode of ['rejected', 'protocol', 'disconnect']) {
    const { c, e, tapePath } = await setup(t);
    const pending = c.act('mc.stop', bodyId(1));
    await until(() => e.applications.length);
    const id = e.applications[0].id;
    if (mode === 'disconnect') c.stop();
    else e.latest.send(JSON.stringify({ jsonrpc: '2.0', id, ...(mode === 'protocol' ?
      { error: { code: -32602, message: 'PrivateErrorChat', data: { code: 'bad_args' } } } :
      { result: { status: 'rejected', code: 'not_in_claim', note: 'PrivateErrorChat', evidence: {} } }) }));
    await pending;
    const tape = rows(tapePath);
    assert.equal(tape.length, mode === 'disconnect' ? 1 : 2);
    assert.ok(tape.every(r => r.kind === 'action'));
    if (mode !== 'disconnect') assert.equal(tape[1].data.outcome, mode === 'protocol' ? 'protocol_error' : 'rejected');
    assert.ok(!JSON.stringify(tape).includes('PrivateErrorChat'));
  }
});

test('default connector creates no tape and tape requires a paired wire log', async t => {
  const e = await endpoint(t), c = new Connector({ servers: [e.config] });
  t.after(() => c.stop()); c.start(); await until(() => c.routes.size);
  assert.equal(c.worldTape, undefined);
  const { tapePath } = files(t), tape = new WorldTape(tapePath);
  t.after(() => tape.close());
  assert.throws(() => new Connector({ servers: [], worldTape: tape }), /requires WireLog/);
});

test('size cap refuses by name before batch write; no partial row or replay', async t => {
  const { c, e, tapePath, status } = await setup(t, { maxBytes: 1 });
  e.latest.send(JSON.stringify(state(e)));
  await until(() => status.some(s => s.state === 'world-tape-refused'));
  assert.equal(status.find(s => s.state === 'world-tape-refused').reason, 'world_tape_size_limit');
  assert.equal(statSync(tapePath).size, 0);
  assert.equal(c.health()[0].disabled, true);
  assert.equal(e.applications.length, 0);
  assert.throws(() => new WorldTape(tapePath + '.bad', { maxBytes: WORLD_TAPE_MAX_BYTES + 1 }), /world_tape_invalid_limit/);
});

test('actual 25 MiB gzip boundary refuses a whole batch and preserves readable prefix', t => {
  const { tapePath, logPath } = files(t), wireLog = new WireLog(logPath), tape = new WorldTape(tapePath);
  t.after(() => { tape.close(); wireLog.close(); });
  const blocks = Array.from({ length: 4096 }, (_, x) => ({ pos: { x, y: 64, z: 0 }, block: `minecraft:${randomBytes(48).toString('hex')}` }));
  const message = { jsonrpc: '2.0', method: 'mc.state', params: { body: bodyId(1), data: {
    pos: { x: 0, y: 64, z: 0 }, near: blocks, scan: [], entities: [] } } };
  let accepted = 0, before = 0;
  for (;;) {
    const context = wireLog.wire({ server: 'a', generation: 1, direction: 'to_runtime', message });
    before = statSync(tapePath).size;
    try { tape.record(wireLog, context, message, []); accepted++; }
    catch (e) { assert.equal(e.code, 'world_tape_size_limit'); break; }
    assert.ok(accepted < 300, 'must reach actual compressed cap');
  }
  assert.ok(before > 24 * 1024 * 1024);
  assert.equal(statSync(tapePath).size, before);
  assert.ok(before <= WORLD_TAPE_MAX_BYTES);
  assert.equal(rows(tapePath).length, accepted * 2);
});

test('schema excludes free-form fields and malformed actors/blocks', async t => {
  const { c, e, tapePath } = await setup(t);
  e.latest.send(JSON.stringify(state(e)));
  await until(() => statSync(tapePath).size);
  const r = rows(tapePath)[0];
  assert.equal(validateWorldTapeRow({ ...r, chat: 'text' }), false);
  const bad = structuredClone(r); bad.data.poses[0].actor = 'PlayerName';
  assert.equal(validateWorldTapeRow(bad), false);
  c.stop();
});
