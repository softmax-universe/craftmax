// Real pinned native execution through the Node JSONL facade. No body dispatch.
// Independent trial homes keep a Fast failure from hiding Face/Memory evidence.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CogletHost } from '../aide-command-deck/coglet-host.mjs';

const bin = process.env.COGLET_BIN ?? fileURLToPath(new URL('target/release/craftmax-coglet-companion', import.meta.url));
const user = 'hub:' + 'e'.repeat(64), fast = 'coglet:' + 'c'.repeat(64), slow = 'coglet:' + 'b'.repeat(64);

async function trial(t) {
  const tmp = mkdtempSync(join(tmpdir(), 'coglet-host-'));
  const root = join(tmp, 'state');
  const outputs = [];
  let host;
  t.after(async () => {
    await close();
    rmSync(tmp, { recursive: true, force: true });
  });
  async function close() {
    if (!host) return;
    const child = host.process.child;
    // Install before close; an already exited child emits no further exit event.
    const exited = child.exitCode !== null || child.signalCode !== null
      ? Promise.resolve() : new Promise(resolve => child.once('exit', resolve));
    host.close();
    await exited;
  }
  async function open() {
    host = new CogletHost({ bin, stateRoot: root, timeoutMs: 30000, onOutput: o => outputs.push(o) });
    await host.boot();
    return host;
  }
  execFileSync(bin, ['--init', '--approve-bootstrap', root], { timeout: 60000 });
  let seq = 0;
  const event = (source, kind, payload) => ({ source, kind, seq: ++seq, logical_time: seq,
    correlation_id: seq.toString(16).padStart(32, '0'), payload });
  return { host: await open(), outputs, event, close, open };
}

test('native Fast/Slow routing and lease emit a committed reference body action (no dispatch)', async t => {
  const { host, outputs, event } = await trial(t);
  await host.deliver(event(user, 'user.request', { intent: 'a novel bounded mission' }));
  assert.equal(outputs.at(-1).type, 'slow.route');
  // Explicit authored plan, not an LLM or product-planner acceptance claim.
  await host.event('slow', event(user, 'slow.intent', { request: 'request-1', reconciliation: 'replace',
    mission: 'mission-1', intent: 'advance', total: 1, unit: 'steps', phase: 'moving', evidence: 'changed',
    tasks: [{ id: 'task-1', skill: 'advance' }] }));
  const start = outputs.find(o => o.type === 'slow.start');
  assert.ok(start);
  await host.event('fast', event(slow, 'slow.start', start.action.args));
  const control = outputs.find(o => o.type === 'slow.control');
  assert.ok(control);
  await host.event('slow', event(fast, 'slow.control', control.action.args));
  const step = outputs.find(o => o.type === 'slow.step');
  assert.ok(step);
  await host.event('fast', event(slow, 'slow.step', step.action.args));
  assert.equal(outputs.at(-1).type, 'body.advance');
  assert.ok(host.trace().every(entry => /^[a-f0-9]{64}$/.test(entry.record_hash)));
});

test('native recurring Face/Memory preserve speech replay fences across process restart', async t => {
  const fixture = await trial(t);
  let { host } = fixture;
  const { outputs, event } = fixture;
  const firstSay = event(user, 'face.say', { text: 'The native mission is moving.' });
  await host.event('face', firstSay);
  assert.equal(outputs.at(-1).type, 'speech.speak_chunk');
  assert.equal(outputs.at(-1).action.args.text, firstSay.payload.text);
  const firstHash = outputs.at(-1).record_hash;
  const beforeDuplicate = outputs.length;
  assert.equal((await host.event('face', firstSay)).replayed, true);
  assert.equal(outputs.length, beforeDuplicate, 'same session repeated speech');
  await host.event('face', event(user, 'face.say', { text: 'Still the same native guest.' }));
  assert.equal(outputs.at(-1).action.args.text, 'Still the same native guest.');
  assert.notEqual(outputs.at(-1).record_hash, firstHash);
  await host.event('memory', event(user, 'memory.command', { version: 1, command: { op: 'query', text: 'mission', limit: 1 } }));
  const lastMemory = host.trace().at(-1).record_hash;
  await fixture.close();
  host = await fixture.open();
  const afterRestart = outputs.length;
  assert.equal((await host.event('face', firstSay)).replayed, true);
  assert.equal(outputs.length, afterRestart, 'restart repeated speech');
  await host.event('face', event(user, 'face.say', { text: 'Reopened without resetting guest step.' }));
  assert.equal(outputs.at(-1).action.args.text, 'Reopened without resetting guest step.');
  await host.event('memory', event(user, 'memory.command', { version: 1, command: { op: 'query', text: 'reopened mission', limit: 1 } }));
  assert.notEqual(host.trace().at(-1).record_hash, lastMemory);
});
