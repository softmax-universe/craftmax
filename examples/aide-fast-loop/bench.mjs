#!/usr/bin/env node
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { createSession, until } from './session.mjs';
import { fastPolicy } from './policy.mjs';
import { offlineEndpoint } from './offline.mjs';

export function p95(samples) {
  assert.ok(samples.length > 0 && samples.every(v => Number.isFinite(v) && v >= 0), 'Missing/invalid latency samples');
  return [...samples].sort((a, b) => a - b)[Math.ceil(samples.length * 0.95) - 1];
}
export function gates(report) {
  for (const command of ['follow', 'stop', 'dig']) {
    assert.equal(report.samples.filter(s => s.command === command).length, report.count);
    assert.ok(report.latency[command].p95_ms < 1000, `${command} p95 must be strictly <1000ms`);
  }
  assert.equal(report.builder_wakes, 0, 'Known commands must not wake builder');
  assert.equal(report.registration_changed, 0, 'Idle registration.changed flap');
  assert.equal(report.disconnects, 0, 'Transport disconnected during benchmark');
  assert.ok(report.idle_elapsed_ms >= report.idle_required_ms, 'Idle window incomplete');
}

export async function waitIdle(duration, { now = () => performance.now(), sleep = delay } = {}) {
  const start = now();
  while (now() - start < duration) await sleep(Math.ceil(duration - (now() - start)));
  return now() - start;
}

export async function benchmark({ offline = false, count = 20, output, live } = {}) {
  assert.ok(Number.isSafeInteger(count) && count >= 20 && count <= 1000, 'Use 20..1000 samples per command');
  let endpoint, session, current;
  const samples = [];
  const onWire = r => {
    if (r.direction !== 'to_adapter' || r.message.method === 'hello' || !current) return;
    assert.equal(r.message.method, `mc.${current.command}`);
    assert.equal(current.wire, undefined, 'A known command unexpectedly sent multiple actions');
    current.wire = { id: r.message.id, body: r.message.params.body, server: r.server, generation: r.generation };
  };
  try {
    if (offline) endpoint = await offlineEndpoint();
    session = await createSession({ offline, serverConfig: endpoint?.config ?? live.config, body: live?.body, player: live?.player, onWire });
    const policy = await fastPolicy(session);
    session.on('sense', p => {
      if (current?.command !== 'follow' || !current.wire || current.started_ms !== undefined) return;
      const wire = current.wire, route = session.connector.routes.get(wire.body);
      const state = p.value.bodies.find(s => s.body === wire.body && s.server === wire.server && s.data.task === wire.id);
      if (state && route?.generation === wire.generation && route.server === wire.server && session.healthy()) {
        current.started_ms = performance.now() - current.at;
        current.start_proof = { ...wire, task: state.data.task, seq: state.seq, at: state.at };
      }
    });

    const startup = { ...session.metrics };
    for (let i = 0; i < count; i++) {
      for (const command of ['follow', 'stop', 'dig']) {
        // Respect advertised pacing between independent intents, never retry a refusal.
        await delay(300);
        let args = {};
        if (command === 'dig') {
          const p = session.latest.get(session.selected.body).data.pos;
          args = { x: Math.floor(p.x) + 1, y: Math.floor(p.y) - 1, z: Math.floor(p.z), expectedBlock: 'minecraft:dirt' };
          await live?.prepareDig(args);
        }
        const receiptAt = session.receipts.length;
        current = { command, sample: i + 1, at: performance.now() };
        await policy.command(command, args);
        current.terminal_ms = performance.now() - current.at;
        assert.equal(session.receipts.length, receiptAt + 1);
        const receipt = session.receipts.at(-1);
        assert.ok(current.wire, 'No real wire dispatch');
        assert.equal(receipt.id, current.wire.id, 'Terminal receipt does not match sent request');
        assert.equal(receipt.result.status, 'done');
        assert.equal(receipt.result.code, { follow: 'deadline_reached', stop: 'stopped', dig: 'broken' }[command]);
        if (command === 'follow') assert.ok(current.start_proof, 'No exact-request subscribed task-start proof');
        if (command === 'dig') await live?.verifyDig(args);
        const { at, ...sample } = current; samples.push(sample); current = null;
      }
    }
    const beforeIdle = { ...session.metrics }, sensesBefore = session.metrics.senses;
    const idleRequired = offline ? 1200 : 300000;
    const applications = endpoint?.applications;
    const idleElapsed = await waitIdle(idleRequired);
    assert.ok(session.healthy() && session.latest.has(session.selected.body), 'Idle discovery/state lost');
    const idlePull = await session.call('pull', { sensor: 'mc_state', args: { body: session.selected.body } });
    assert.equal(idlePull.value.bodies.length, 1);
    if (offline) assert.equal(endpoint.applications, applications, 'Idle used an action as keepalive');
    const report = {
      mode: offline ? 'offline-protocol-fixture' : 'live-paper-protocol-stub', paper: offline ? null : '1.21.8 build 60',
      builder_observation: 'No builder exists in this protocol-only stub; zero is by construction, not full-harness telemetry.',
      registration_observation: 'Changes of the actual AIDE hello catalog digest, not full-harness registration.changed events.',
      count, boundary: 'Policy command entry through AIDE 2; follow=start, stop/dig=terminal. Model inference is excluded.',
      follow_completion: 'Reported separately, not subject to <1s: mc.follow requires integer seconds >=1.',
      latency: Object.fromEntries(['follow', 'stop', 'dig'].map(command => [command, {
        metric: command === 'follow' ? 'command-to-authenticated-task-start' : 'command-to-terminal-completion',
        p95_ms: p95(samples.filter(s => s.command === command).map(s => command === 'follow' ? s.started_ms : s.terminal_ms)),
      }])),
      follow_terminal_p95_ms: p95(samples.filter(s => s.command === 'follow').map(s => s.terminal_ms)),
      builder_wakes: session.metrics.builder_wakes - startup.builder_wakes,
      registration_changed: session.metrics.registration_changed - beforeIdle.registration_changed,
      disconnects: session.metrics.disconnects - startup.disconnects,
      idle_required_ms: idleRequired, idle_elapsed_ms: idleElapsed,
      idle_senses: session.metrics.senses - sensesBefore,
      startup, samples,
    };
    if (output) writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ ...report, samples: `${samples.length} exact-request samples${output ? ` saved to ${output}` : ' (use --output to retain)'}` }, null, 2));
    gates(report);
    return report;
  } finally { await session?.close(); await endpoint?.close(); }
}

async function main() {
  const { options, launch } = await import('./start.mjs');
  const opts = options(process.argv.slice(2));
  if (!opts.offline) return launch({ ...opts, benchmark: true });
  if (opts.offline) return benchmark({ offline: true, count: opts.count, output: opts.output });

}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) main().catch(e => { console.error(e.stack); process.exitCode = 1; });
