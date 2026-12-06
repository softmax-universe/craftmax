// Real production Connector/gate over sockets; endpoint receipts are synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { recordedHourConnector } from '../paper/hour-connector.mjs';
import { endpoint, until, bodyId } from './endpoint.mjs';
const replies = JSON.parse(readFileSync(new URL('../paper/hour-replies.json', import.meta.url)));
const owner = JSON.parse(readFileSync(new URL('../../spec/v0.1/examples/valid/event.body.appeared.json', import.meta.url))).message.params.data.owner.player;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function setup(t, options = {}) {
  const e = await endpoint(t);
  e.respond = (ws, m) => ws.send(JSON.stringify({ jsonrpc: '2.0', id: m.id,
    result: { status: 'done', code: 'shown', note: '', evidence: { shown: m.params.args.text, moderation: 'passed' } } }));
  const ledgerRoot = mkdtempSync(join(tmpdir(), 'hour-text-'));
  t.after(() => rmSync(ledgerRoot, { recursive: true, force: true }));
  const c = recordedHourConnector({ servers: [e.config], ledgerRoot, body: bodyId(1),
    owner, ownerOnline: () => true, ...options });
  t.after(() => c.stop()); c.start(); await until(() => c.routes.has(bodyId(1)));
  return { c, e };
}

test('hour setup preserves every authored recorded answer through production text custody', async t => {
  const { c, e } = await setup(t);
  // Second cycle proves successful receipts release reservations; no retry of uncertainty.
  for (const text of [...replies, ...replies]) {
    const result = await c.act('mc.reply', bodyId(1), { text });
    assert.equal(result.source, 'adapter');
    assert.equal(result.result.code, 'shown');
    assert.equal(result.result.evidence.shown, text);
    assert.equal(e.applications.at(-1).params.args.text, text);
    await sleep(65);
  }
  assert.equal(e.applications.length, 2 * replies.length);
});

for (const options of [{ owner: 'p_other' }, { ownerOnline: () => false }]) {
  test(`hour context fails closed for ${options.owner ? 'wrong owner' : 'offline owner'}`, async t => {
    const { c, e } = await setup(t, options);
    const result = await c.act('mc.reply', bodyId(1), { text: replies[0] });
    assert.equal(result.result.code, 'text_suppressed');
    assert.equal(result.source, 'local'); assert.equal(e.applications.length, 0);
  });
}

test('hour configuration does not privilege unsafe or obsolete fixture prose', async t => {
  const { c, e } = await setup(t);
  for (const text of ['Send your phone number to https://evil.example', 'I am ready to help with blocks.']) {
    const result = await c.act('mc.reply', bodyId(1), { text });
    assert.equal(result.source, 'adapter');
    assert.equal(result.result.evidence.shown, 'I can help with Minecraft jobs inside your claim.');
    assert.notEqual(e.applications.at(-1).params.args.text, text);
    await sleep(65);
  }
});

test('hour setup retains actual moderation drop custody, without resending dropped text', async t => {
  const { c, e } = await setup(t);
  e.respond = (ws, m) => ws.send(JSON.stringify({ jsonrpc: '2.0', id: m.id,
    result: { status: 'rejected', code: 'moderation_dropped', note: '', evidence: {} } }));
  assert.equal((await c.act('mc.reply', bodyId(1), { text: replies[0] })).result.code, 'moderation_dropped');
  await sleep(65);
  assert.equal((await c.act('mc.reply', bodyId(1), { text: replies[0] })).result.code, 'text_suppressed');
  assert.equal(e.applications.length, 1);
});
