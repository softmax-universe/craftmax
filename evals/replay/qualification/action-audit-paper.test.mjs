// Opt-in owned Paper qualification, not an authored tape or a live-model eval.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, writeFileSync, statSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {requireDisposable, acquireDisposableLease} from '../../jobs/safety.mjs';
import {capturePath} from '../capture-path.mjs';
import {StoryCapture} from '../story-capture.mjs';
import {isDeepStrictEqual} from 'node:util';
import {readTape} from '../mind.mjs';
import {auditActions, auditMindTape} from '../action-audit.mjs';

const enabled = process.env.CRAFTMAX_ACTION_AUDIT_PAPER === 'yes';
const cli = fileURLToPath(new URL('../action-audit.mjs', import.meta.url));
const sha = path => createHash('sha256').update(readFileSync(path)).digest('hex');

test('real helper-core Paper blocked and normal captures through actual audit CLI', {
  skip: !enabled, timeout: 180000,
}, async t => {
  requireDisposable(process.env);
  assert.ok(process.env.ADAPTER_TOKEN_FILE, 'explicit token-file custody required');
  const token = statSync(process.env.ADAPTER_TOKEN_FILE);
  assert.equal(token.isFile(), true);
  assert.equal(token.mode & 0o077, 0);
  const release = acquireDisposableLease(process.env);
  t.after(release);
  // Never overwrite or delete a prior run. Failure prefixes and raw observations
  // remain private outside Git; the caller owns fixture shutdown in a finally trap.
  const directory = mkdtempSync(join(tmpdir(), 'action-audit-paper-'));
  capturePath(join(directory, 'blocked.jsonl'));
  const report = {scope: 'owned-Paper-helper-core', runs: {}, controls: {}};
  t.after(() => writeFileSync(join(directory, 'report.json'), JSON.stringify(report, null, 2) + '\n', {mode: 0o600}));
  const {productFixture} = await import('../../stories/product-fixture.mjs');
  const signal = AbortSignal.timeout(120000);
  let f = await productFixture(t, {signal});
  // Non-axis-aligned owned pose avoids negative-zero look components, which
  // strict lossless tape JSON deliberately rejects. Never rewrite observations.
  await f.r.run('tp Owner 0 78 0 45 20');
  await new Promise(resolve => setTimeout(resolve, 1000));
  const run = async (name, job, replan) => {
    const path = join(directory, name + '.jsonl');
    let capture;
    const host = await f.session.createMindHost(f.body, {
      observeTransition(event, before, actual) {
        try {
          capture ??= new StoryCapture(path, {body: event.body, initialMemory: before, mind: 'helper-core'});
          assert.ok(isDeepStrictEqual(capture.advance(event), actual), 'capture parity');
        } catch {
          capture?.invalidate();
          throw Error('private capture failed; retained incomplete prefix');
        }
      }, ...(replan ? {replan} : {}),
    });
    let settled;
    try { settled = await host.start(job); }
    catch (error) { capture?.invalidate(); throw error; }
    finally { host.close(); }
    capture?.finish();
    const tape = readTape(path);
    assert.equal(tape.header.mind, 'helper-core');
    const before = sha(path);
    const result = spawnSync(process.execPath, [cli, path], {
      encoding: 'utf8', timeout: 10000, maxBuffer: 65536,
      env: {...process.env, NODE_OPTIONS: '--require=' + resolve('minds/test-support/no-network.cjs')},
    });
    assert.equal(result.status, 0, 'offline audit CLI must succeed');
    assert.equal(result.stderr, '');
    assert.equal(sha(path), before, 'audit cannot rewrite capture');
    const audit = JSON.parse(result.stdout);
    assert.deepEqual(audit, auditMindTape(tape));
    report.runs[name] = {sha256: before, steps: tape.steps.length, status: settled.status, audit};
    // No paths, body IDs, text, coordinates or raw values in TAP/report.
    return tape;
  };
  // Existing product stuck profile: two distinct authentic not_in_claim refusals,
  // a real Stop after each, and the actual product help reply. No host guard edits.
  const from = {x: 32, y: 78, z: 0}, to = {x: 4, y: 79, z: 2};
  await run('blocked', {id: 'audit-blocked', kind: 'move-block', params: {
    from, to, block: 'minecraft:dirt',
  }}, async () => ({plan: [
    {kind: 'mc.goto', payload: {x: 33, y: 78, z: 0, r: 1}},
    {kind: 'mc.dig', payload: {...from, expectedBlock: 'minecraft:dirt'}},
    {kind: 'mc.goto', payload: {...to, r: 1}},
    {kind: 'mc.place', payload: {...to, block: 'minecraft:dirt'}},
  ]}));
  // A closed host stays bound for its session; use a fresh authenticated session
  // rather than bypassing the one-controller guard for the normal control.
  f.session.close();
  const {AgentSession} = await import('../../../driver/src/agent-session.mjs');
  f.session = new AgentSession();
  t.after(() => f.session.close());
  await f.session.connect();
  await new Promise(resolve => setTimeout(resolve, 1000));
  const source = {x: 4, y: 78, z: 0}, target = {x: 4, y: 79, z: 2};
  await f.r.run('setblock 4 78 0 dirt');
  await f.r.run('setblock 4 78 2 stone');
  const normal = await run('normal', {id: 'audit-normal', kind: 'move-block', params: {
    from: source, to: target, block: 'minecraft:dirt',
  }});
  const actions = normal.steps.flatMap(s => s.actions);
  const results = normal.steps.filter(s => s.event.kind === 'mc.result').map(s => s.event);
  assert.ok(results.length > 0);
  // Explicit derived accounting controls, NOT altered recordings or Paper claims.
  // Drop one receipt; then conflict only its note, preserving authentic outcomes.
  report.controls.missing = auditActions({actions, results: results.slice(1)});
  const conflict = structuredClone(results[0]); conflict.payload.note += ' derived conflict control';
  report.controls.conflicting = auditActions({actions, results: [...results, conflict]});
  for (const control of Object.values(report.controls)) {
    assert.equal(control.counts.unknown, 1);
    assert.equal(control.denominators.actions, report.runs.normal.audit.denominators.actions);
    assert.equal(control.counts.noop, 0);
  }
  assert.equal(report.runs.normal.status, 'done');
  assert.equal(report.runs.normal.audit.stuck, false);
  assert.equal(report.runs.normal.audit.counts.blocked, 0);
  assert.equal(report.runs.normal.audit.counts.unknown, 0);
  assert.equal(report.runs.blocked.status, 'needs-help');
  assert.ok(report.runs.blocked.audit.counts.blocked > 0, 'real blocked outcomes required');
  assert.equal(report.runs.blocked.audit.stuck, true,
    'qualification requires >50% blocked across ALL original mc actions; Stops/replies cannot be removed');
});
