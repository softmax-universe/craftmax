import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { endpoint, bodyId, until } from '../../../connector/test/endpoint.mjs';
import { launch } from '../run-v4.mjs';

const harness = process.env.AIDE2_HARNESS_V4;

test('a settled CraftMax job enters the real Router and schedules one Speaker system input', {
  timeout: 30_000
}, async t => {
  assert.ok(harness, 'Set AIDE2_HARNESS_V4 to run the private terminal-wake integration suite');
  const root = resolve(harness);
  const { workspace } = await import(pathToFileURL(join(root, 'controller/test/workspace.mjs')));
  const directory = workspace(['message-router', 'memory', 'speaker']);
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const config = join(directory, 'models.json');
  const registryPath = join(directory, 'registry.json');
  const registry = JSON.parse(readFileSync(registryPath));
  registry.speaker.environment.push('NODE_OPTIONS', 'SPEAKER_TEST_LAUNCHES');
  writeFileSync(registryPath, JSON.stringify(registry));
  writeFileSync(config, '{}');
  // The harness replaces only the Pi transport. The Speaker scheduler and its
  // inbox, the Controller relay, and the Router's durable admission are real.
  const env = {
    NODE_OPTIONS: '--import=' + join(root, 'controller/test/speaker-spawn.mjs'),
    SPEAKER_TEST_LAUNCHES: join(directory, 'launches.jsonl'),
    AIDE_SPEAKER_MODEL: 'fixture/fast',
    AIDE_SPEAKER_THINKING: 'off',
    AIDE_SPEAKER_MODEL_CONFIG: config,
  };
  const before = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  t.after(() => {
    for (const [key, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const body = bodyId(1), point = { x: 0, y: 77, z: 0 };
  const appeared = JSON.parse(readFileSync(new URL('../../../spec/v0.1/examples/valid/event.body.appeared.json', import.meta.url))).message;
  const owner = appeared.params.data.owner.player;
  const adapter = await endpoint(t, { hold: true });
  // Fresh owner grounding is read-only; keep physical work held below.
  adapter.wss.on('connection', ws => ws.on('message', data => {
    const message = JSON.parse(data);
    if (message.method !== 'mc.query' || message.params.args.what !== 'owner') return;
    ws.send(JSON.stringify({ jsonrpc: '2.0', id: message.id, result: {
      status: 'done', code: 'queried', note: '', evidence: { what: 'owner', owner_snapshot: null }
    } }));
  }));
  adapter.announce = (ws, id) => {
    const message = structuredClone(appeared);
    Object.assign(message.params, { body: id, seq: ++ws.seq, at: Date.now() });
    message.params.data.owner.stop_epoch = 'fixture-epoch';
    message.params.data.capabilities.ops = ['mc.clear_area', 'mc.stop', 'mc.query'];
    ws.send(JSON.stringify(message));
  };
  const tokenFile = join(directory, 'adapter.token');
  writeFileSync(tokenFile, adapter.config.token, { mode: 0o600 });
  const deck = await launch({
    AIDE2_HARNESS_V4: root, AIDE_WORKSPACE: directory, CRAFTMAX_BODY: body, CRAFTMAX_OWNER: owner,
    ADAPTER_TOKEN_FILE: tokenFile, ADAPTER_URL: adapter.config.url, COMMAND_DECK_PORT: '0'
  });
  t.after(() => deck.close());
  const speakerPath = join(directory, 'data/speaker/speaker.sqlite');
  await until(() => deck.bridge.ready && !deck.bridge.registering && deck.bridge.bodies.has(body) &&
    existsSync(speakerPath) && deck.relay.notices.some(n => n.method === 'chat.state' && n.params.busy === false), 12_000);

  const speaker = new DatabaseSync(speakerPath, { readOnly: true });
  const router = new DatabaseSync(join(directory, 'data/message-router/router.sqlite'), { readOnly: true });
  t.after(() => { speaker.close(); router.close(); });
  const inputs = () => speaker.prepare("SELECT * FROM inbox WHERE json_extract(payload,'$.metadata.source')='controller.job.ended'").all();
  const records = () => router.prepare("SELECT * FROM turns WHERE json_extract(metadata,'$.source')='controller.job.ended'").all();
  const text = JSON.stringify([{ name: 'aide_act', args: {
    actuator: 'mc_clear', args: { body, min: point, max: point, floor: 76, blocks: ['minecraft:dirt'] }
  }}]);
  const response = await fetch(deck.origin + '/api/chat', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text })
  });
  assert.equal((await response.json()).accepted, true);
  await until(() => adapter.applications.some(m => m.method === 'mc.clear_area') &&
    deck.relay.notices.some(n => n.method === 'chat.message' && n.params.message.role === 'cogent'), 10_000);
  assert.deepEqual(inputs(), []);
  assert.deepEqual(records(), []);

  // Drop the first Router receipt at the app socket after real admission.
  // The retry must hit the same durable receipt without scheduling a new run.
  deck.bridge.timeoutMs = 500;
  const ws = deck.bridge.ws, send = ws.send, emit = ws.emit;
  const attempts = [];
  let dropped = false;
  ws.send = function (data, ...args) {
    const frame = JSON.parse(data);
    if (frame.method === 'controller.job.ended') attempts.push(frame);
    return send.call(this, data, ...args);
  };
  ws.emit = function (event, ...args) {
    if (event === 'message' && attempts.length && !dropped) {
      const frame = JSON.parse(args[0]);
      if (frame.id === attempts[0].id && frame.result?.message_id) {
        dropped = true;
        return true;
      }
    }
    return emit.call(this, event, ...args);
  };

  const [action] = adapter.applications.filter(m => m.method === 'mc.clear_area');
  adapter.latest.send(JSON.stringify({ jsonrpc: '2.0', id: action.id, result: {
    status: 'done', code: 'area_cleared', note: '',
    evidence: { changed: [], skipped: [{ pos: point, code: 'already_air' }], completed: 0 }
  }}));
  await until(() => inputs().some(row => row.stage === 'done' && row.completed === 1), 10_000);
  await until(() => deck.sidecar.snapshot().recent_events.some(e => e.type === 'controller.job.ended'));
  assert.ok(dropped);
  assert.equal(attempts.length, 2);
  assert.deepEqual(attempts[0].params, attempts[1].params);
  const [row] = inputs();
  assert.equal(inputs().length, 1);
  assert.equal(records().length, 1);
  assert.equal(row.id, records()[0].id);
  assert.ok(row.run);
  const input = JSON.parse(row.payload);
  const job = input.metadata.job;
  assert.equal(row.conversation, deck.bridge.thread);
  assert.equal(input.origin.author, 'controller');
  assert.equal(input.messages[0].role, 'system');
  assert.equal(input.metadata.app.id, 'craftmax');
  assert.deepEqual(job, { job_id: job.job_id, status: 'done', kind: 'clear', code: 'done' });
  assert.ok(job.job_id);
  await until(() => deck.relay.notices.some(n => n.method === 'chat.message' &&
    n.params.message.text === `Job ${job.job_id}: done`));
  const history = await deck.relay.request('chat.history');
  assert.deepEqual(history.messages.filter(m => m.role !== 'cogent').map(m => m.text), [text]);
  assert.ok(history.messages.some(m => m.role === 'cogent' && m.text.startsWith('[') && m.text.includes(job.job_id)),
    'the scheduled system input refers to the job returned by the actual actuator');
  assert.deepEqual(deck.sidecar.snapshot().recent_events.filter(e => e.type === 'controller.job.ended').map(e => e.data), [job]);
  assert.equal(adapter.applications.filter(m => m.method === 'mc.clear_area').length, 1);
  assert.equal(adapter.applications.filter(m => m.method === 'mc.reply').length, 0);
});
