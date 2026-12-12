// Real reference Paper audit, actual Connector, and recorded model port. No live model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Connector } from '../../connector/index.mjs';
import { WireLog, validateSession, compareActions, traceRecords, privatePayload } from '../../connector/wire-log.mjs';
import { endpointConfig } from '../src/client.mjs';
import { createModelPort } from '../../minds/model-port/index.js';
import { fixture, until, sleep } from './fixture.mjs';
import { setHand, handViews, blockViews } from './blocks-fixture.mjs';
const config = JSON.parse(readFileSync(process.env.CRAFTMAX_CONFIG ?? new URL('./config.demo.json', import.meta.url), 'utf8'));
const auditPath = (process.env.CRAFTMAX_ACTION_LOG ?? (process.env.CRAFTMAX_STATE ? `${process.env.CRAFTMAX_STATE}/paper/plugins/CraftmaxAdapter/actions.jsonl` : null) ?? config.action_log ?? '~/.cache/craftmax/server/paper/plugins/CraftmaxAdapter/actions.jsonl').replace(/^~(?=\/)/, homedir());
const auditRows = () => readFileSync(auditPath, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);

test('T-LOG-schema / T-LOG-complete: recorded Paper session exactly matches authoritative actions and traces recorded model stop', { timeout: 45000 }, async t => {
  const f = await fixture(t);
  const old = f.c; old.close(); await old.whenClosed();
  const dir = mkdtempSync(join(tmpdir(), 'craftmax-wire-log-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'wire.jsonl'), wireLog = new WireLog(path);
  const ep = endpointConfig(config);
  const {connectorEndpoint}=await import('./connector-endpoint.mjs');
  const {url}=await connectorEndpoint(t,ep);
  const c = new Connector({ servers: [{ id: 'reference', url, token: ep.token }], minIntervalMs: 1, wireLog });
  t.after(() => { c.stop(); wireLog.close(); });
  const events = []; c.on('notification', n => events.push(n));
  const baseline = auditRows().length;
  c.start(); await until(() => events.some(n => n.message.method === 'mc.state' && n.message.params.body === f.body));
  const trigger = events.find(n => n.message.method === 'mc.state' && n.message.params.body === f.body);
  const send = async (op, args, trace) => { await sleep(150); const out = await c.act(op, f.body, args, { trace }); assert.equal(out.source, 'adapter'); return out; };
  const decision = wireLog.decision(trigger.trace, { operation: 'inspect then stop', fixture: true });
  const query = await send('mc.query', { what: 'inventory' }, decision);
  assert.equal(query.result.status, 'done');
  // A true server refusal is included, not silently filtered out of completeness.
  const refused = await send('mc.place', { x: 4, y: 78, z: 0, block: 'minecraft:dirt' }, decision);
  assert.equal(refused.result.status, 'rejected'); assert.equal(refused.result.code, 'no_item');
  assert.match(await f.r.run('execute if block 4 78 0 minecraft:air'), /Test passed/);
  await until(() => f.o.blockAt(4, 78, 0) === 'air');
  await setHand(f, 'minecraft:dirt', 1);
  const placed = await send('mc.place', { x: 4, y: 78, z: 0, block: 'minecraft:dirt' }, decision);
  assert.equal(placed.result.status, 'done'); assert.equal(placed.result.code, 'placed');
  await blockViews(f, { x: 4, y: 78, z: 0 }, 'minecraft:dirt');
  await handViews(f, null);
  const recording = JSON.parse(readFileSync(new URL('../../evals/recordings/12f94cf929ca757a3018601c29674ecae0f81441f6f3b9a2ba278a8071d6bdac.json', import.meta.url), 'utf8'));
  const modelDecision = wireLog.decision(trigger.trace, { operation: 'recorded stop', fixture: true });
  const modelAction = { kind: 'llm.complete', correlation_id: modelDecision.correlation_id, payload: recording.request };
  const reply = await createModelPort().dispatch(modelAction);
  assert.deepEqual(reply.payload.reply, { kind: 'stop' });
  wireLog.modelCall(modelDecision, { request: modelAction, response: reply, backend: 'recorded' });
  const stop = await send('mc.stop', {}, modelDecision);
  assert.equal(stop.result.code, 'stopped');
  await until(() => auditRows().slice(baseline).filter(r => r.result).length === 4);
  c.stop(); wireLog.close();
  const rows = readFileSync(path, 'utf8').trim().split('\n').map(JSON.parse);
  validateSession(rows);
  const audit = auditRows().slice(baseline);
  const counts = compareActions(rows, audit, { credentials: [ep.token] });
  assert.deepEqual(counts, { actions: 4, results: 4, audit: 4 });
  // Received outcomes equal the raw server audit; stored evidence must equal
  // the privacy projection (opaque evidence strings are intentionally hashed).
  for (const out of [query, refused, placed, stop]) {
    const authoritative = audit.find(r => (r.id ?? r.action?.id) === out.id).result;
    assert.deepEqual(authoritative, out.result);
    assert.deepEqual(rows.find(r => r.direction === 'to_runtime' && r.payload.message?.id === out.id).payload.message.result, privatePayload(authoritative));
  }
  const chain = traceRecords(rows, stop.id);
  assert.ok(chain.some(r => r.kind === 'model_call'));
  assert.ok(chain.some(r => r.kind === 'decision'));
  assert.ok(chain.some(r => r.payload.message?.method === 'mc.state'));
  assert.ok(chain.some(r => r.payload.message?.id === stop.id && r.direction === 'to_runtime'));
  const cli = spawnSync(process.execPath, [fileURLToPath(new URL('../../connector/bin/trace.mjs', import.meta.url)), path, stop.id], { encoding: 'utf8' });
  assert.equal(cli.status, 0, cli.stderr);
  assert.equal(cli.stdout.trim().split('\n').length, chain.length);
  t.diagnostic(`T-LOG-schema: ${rows.length}/${rows.length} lines valid; T-LOG-complete: ${counts.actions} actions / ${counts.results} results / ${counts.audit} audit rows; trace CLI ${chain.length} records (trigger, decisions, recorded model, action, result)`);
});
