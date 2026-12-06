// Actual disposable Paper story, recorded replies only. No model or production host.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { Connector } from '../../connector/index.mjs';
import { createModelPort } from '../../minds/model-port/index.js';
import { WireLog, compareActions } from '../../connector/wire-log.mjs';
import { endpointConfig } from '../../driver/src/client.mjs';
import { fixture, until, sleep } from '../../driver/conformance/fixture.mjs';
import { ReportSnapshot, LookupAudit, serveReports, readNDJSON } from './report.mjs';
const enabled = process.env.CRAFTMAX_REPORT_PAPER === '1';
test('T-OPS-report: real recorded Paper story matches every audit action and actual owner-visible line via HTTP', { skip: !enabled, timeout: 60000 }, async t => {
  const f = await fixture(t); f.c.close(); await f.c.whenClosed();
  const dir = mkdtempSync(join(tmpdir(), 'report-paper-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const config = JSON.parse(readFileSync(new URL('../../driver/conformance/config.demo.json', import.meta.url), 'utf8'));
  const ep = endpointConfig(config), path = join(dir, 'wire'), log = new WireLog(path);
  const auditPath = process.env.CRAFTMAX_ACTION_LOG ?? `${process.env.CRAFTMAX_STATE ?? join(homedir(), '.cache/craftmax/server')}/paper/plugins/CraftmaxAdapter/actions.jsonl`;
  const auditRows = () => readNDJSON(auditPath), baseline = auditRows().length;
  let announcement;
  const c = new Connector({ servers: [{ id: 'reference', url: ep.url, token: ep.token }], wireLog: log, minIntervalMs: 1,
    textSafety: { root: join(dir, 'owner-ledger'), context: (body, route) => ({
      owner: f.data.owner.player,
      available: body === f.body && announcement?.server === route.server && announcement?.generation === route.generation && announcement?.owner.player === f.data.owner.player,
      policy: { data_class: announcement?.owner.data_class, owner_online: announcement?.owner.online === true && !f.o.bot._client.ended, reply_allowed: true },
    }) } });
  t.after(() => { c.stop(); log.close(); });
  let trigger; c.on('notification', n => {
    if (n.message.params.body !== f.body) return;
    if (n.message.method === 'body.appeared') announcement = { server: n.server, generation: c.routes.get(f.body)?.generation, owner: n.message.params.data.owner };
    if (n.message.method === 'mc.state') trigger = n;
  });
  const ownerMessages = []; f.o.bot.on('messagestr', text => ownerMessages.push(text));
  c.start(); await until(() => trigger && announcement);
  const decision = log.decision(trigger.trace, { story: 'recorded report lookup' });
  const recording = JSON.parse(readFileSync(new URL('../../evals/recordings/12f94cf929ca757a3018601c29674ecae0f81441f6f3b9a2ba278a8071d6bdac.json', import.meta.url), 'utf8'));
  const modelAction = { kind: 'llm.complete', correlation_id: decision.correlation_id, payload: recording.request };
  const reply = await createModelPort().dispatch(modelAction);
  assert.deepEqual(reply.payload.reply, { kind: 'stop' });
  log.modelCall(decision, { request: modelAction, response: reply, backend: 'recorded' });
  const outcomes = [], journal = [];
  for (const [op, args] of [['mc.query', { what: 'inventory' }], ['mc.place', { x: 4, y: 78, z: 0, block: 'minecraft:dirt' }], ['mc.reply', { text: 'I can help with Minecraft jobs inside your claim.' }], ['mc.stop', {}]]) {
    await sleep(150); const before = ownerMessages.length;
    const out = await c.act(op, f.body, args, { trace: decision });
    assert.equal(out.source, 'adapter'); outcomes.push(out);
    if (op === 'mc.place') assert.equal(out.result.code, 'no_item');
    if (op === 'mc.reply') {
      assert.equal(out.result.code, 'shown'); const text = out.result.evidence.shown;
      await until(() => ownerMessages.slice(before).includes(`${f.data.name}: ${text}`));
      const request = readNDJSON(path).find(r => r.direction === 'to_adapter' && r.payload.message.id === out.id);
      journal.push({ kind: 'owner-confirmed', session: request.session, server: request.server, generation: request.generation, body: f.body, id: out.id, at: Date.now(), text });
    }
  }
  await until(() => auditRows().slice(baseline).length === 4);
  c.stop(); log.close();
  const wire = readNDJSON(path), audit = auditRows().slice(baseline);
  assert.deepEqual(compareActions(wire, audit, { credentials: [ep.token] }), { actions: 4, results: 4, audit: 4 });
  const snapshot = new ReportSnapshot(wire, journal), lookupAudit = new LookupAudit(join(dir, 'lookups'));
  t.after(() => lookupAudit.close());
  const credential = randomBytes(32).toString('base64url'), server = await serveReports({ snapshot, credential, audit: lookupAudit });
  t.after(() => new Promise(r => server.close(r)));
  const url = `http://127.0.0.1:${server.address().port}/lookup`;
  const query = { body: f.body, from: wire[0].at, to: wire[0].at + 3600000 };
  assert.equal((await fetch(url, { method: 'POST', body: JSON.stringify(query) })).status, 401);
  const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${credential}` }, body: JSON.stringify(query) });
  assert.equal(res.status, 200); const report = await res.json();
  assert.equal(report.complete, true);
  assert.deepEqual(report.actions.map(a => a.id), audit.map(a => a.id));
  assert.deepEqual(report.actions.map(a => a.result), wire.filter(r => r.direction === 'to_runtime' && outcomes.some(o => o.id === r.payload.message.id)).map(r => r.payload.message.result));
  assert.deepEqual(report.actions.filter(a => a.shown !== null).map(a => a.shown), journal.map(j => j.text));
  assert.ok(report.records.some(r => r.kind === 'decision')); assert.ok(report.records.some(r => r.kind === 'model_call'));
  const samples = [];
  for (let i = 0; i < 5; i++) {
    const started = performance.now();
    const page = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${credential}`, Accept: 'text/html' }, body: JSON.stringify(query) });
    assert.equal(page.status, 200); assert.ok((await page.text()).includes(journal[0].text));
    samples.push(performance.now() - started);
  }
  samples.sort((a,b) => a-b); assert.ok(samples[2] < 2000);
  assert.deepEqual(readNDJSON(join(dir, 'lookups')).map(r => r.outcome), ['refused', ...Array(6).fill('returned')]);
  t.diagnostic(`One-hour-window end-to-end HTTP + durable audit + full HTML: 5 samples, median ${samples[2].toFixed(1)} ms (actual recorded four-action Paper story)`);
  t.diagnostic('T-OPS-report: 4/4 adapter actions in order (including no_item refusal), 4/4 received results, 1/1 actual owner-confirmed line; unauthenticated401 durably logged; recorded decision/model included');
});
