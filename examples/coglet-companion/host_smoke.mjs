// Real pinned native execution through the Node JSONL facade. No body dispatch.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CogletHost } from '../aide-command-deck/coglet-host.mjs';

const bin = process.env.COGLET_BIN ?? fileURLToPath(new URL('target/release/craftmax-coglet-companion', import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), 'coglet-host-'));
const root = join(tmp, 'state');
const outputs = [];
let host;
try {
  execFileSync(bin, ['--init', '--approve-bootstrap', root], { timeout: 60000 });
  host = new CogletHost({ bin, stateRoot: root, timeoutMs: 30000, onOutput: o => outputs.push(o) });
  await host.boot();
  let seq = 0;
  const event = (source, kind, payload) => ({ source, kind, seq: ++seq, logical_time: seq,
    correlation_id: seq.toString(16).padStart(32, '0'), payload });
  const user = 'hub:' + 'e'.repeat(64), fast = 'coglet:' + 'c'.repeat(64), slow = 'coglet:' + 'b'.repeat(64);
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
  assert.ok(host.trace().every(t => /^[a-f0-9]{64}$/.test(t.record_hash)));
  console.log('PASS: real Node -> Fast route -> authored Slow intent -> Fast lease -> Slow step -> committed body.advance; no physical dispatch or completion claim');
} finally {
  host?.close();
  // Let the child release WAL/DB handles before deleting its isolated trial home.
  if (host && host.process.child.exitCode === null && host.process.child.signalCode === null) {
    await new Promise(resolve => host.process.child.once('exit', resolve));
  }
  rmSync(tmp, { recursive: true, force: true });
}
