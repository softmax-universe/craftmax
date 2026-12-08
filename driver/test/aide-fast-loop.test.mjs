import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { spawn } from 'node:child_process';
import { commandRunner } from '../../examples/aide-fast-loop/processes.mjs';
import { percentile95, assess } from '../../examples/aide-fast-loop/report.mjs';
import { localPolicyRelay } from '../../examples/aide-fast-loop/relay.mjs';
import { Connector } from '../../connector/index.mjs';
import { Aide2Bridge } from '../../connector/aide2.mjs';
import { endpoint, until, bodyId } from '../../connector/test/endpoint.mjs';

function proof() {
  return { samples: ['mc_follow', 'mc_stop', 'mc_dig'].flatMap(name =>
    Array.from({ length: 20 }, () => ({ name, confirmed: true, latencyMs: 99 }))),
    idle: { durationMs: 300_000, disconnects: 0, registrationChanges: 0, registrations: 0, actions: 0, pongs: 30 },
    errors: [], modelCalls: 0, builderWakes: 0 };
}

test('SIGINT/SIGTERM interrupt work but never kill owned teardown, including the first signal during down', async () => {
  for (const firstDuringCleanup of [false, true]) {
    const signals = new EventEmitter(), children = [];
    const runner = commandRunner({ signals, spawn() {
      const child = new EventEmitter(); child.kills = [];
      child.kill = signal => { child.kills.push(signal); queueMicrotask(() => child.emit('exit', null, signal)); };
      children.push(child); return child;
    } });
    try {
      if (!firstDuringCleanup) {
        const work = runner.run('build', []);
        signals.emit('SIGTERM'); await assert.rejects(work, /SIGTERM/);
        assert.deepEqual(children[0].kills, ['SIGTERM']);
        await assert.rejects(runner.run('more-work', []), /interrupted/);
      }
      const cleanup = runner.run('bash', ['demo/server.sh', 'down'], { cleanup: true });
      const child = children.at(-1);
      signals.emit('SIGTERM'); signals.emit('SIGINT'); signals.emit('SIGTERM');
      assert.deepEqual(child.kills, [], 'even repeated signals must not terminate down');
      child.emit('exit', 1); await assert.rejects(cleanup, /exited 1/);
      const retry = runner.run('bash', ['demo/server.sh', 'down'], { cleanup: true });
      children.at(-1).emit('exit', 0); await retry;
    } finally { runner.dispose(); }
    assert.equal(signals.listenerCount('SIGTERM'), 0); assert.equal(signals.listenerCount('SIGINT'), 0);
  }
});

test('real foreground process-group signals cannot terminate detached owned cleanup', { skip: process.platform === 'win32', timeout: 8000 }, async t => {
  const moduleURL = new URL('../../examples/aide-fast-loop/processes.mjs', import.meta.url).href;
  const script = `import {commandRunner} from ${JSON.stringify(moduleURL)};
    const runner=commandRunner({cwd:process.cwd(),env:process.env});
    try { await runner.run(process.execPath,['-e', 'console.log("cleanup-ready");setTimeout(()=>process.exit(0),800)'],{cleanup:true});
      console.log('cleanup-complete'); } finally { runner.dispose(); }`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], { detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); });
  let output = '', errors = '', signalled = false;
  child.stderr.on('data', chunk => { errors += chunk; });
  child.stdout.on('data', chunk => {
    output += chunk;
    if (!signalled && output.includes('cleanup-ready')) {
      signalled = true;
      process.kill(-child.pid, 'SIGTERM');
      process.kill(-child.pid, 'SIGINT');
    }
  });
  const [code, signal] = await once(child, 'exit');
  assert.equal(signalled, true); assert.equal(signal, null, errors);
  assert.equal(code, 0, errors); assert.match(output, /cleanup-complete/);
});

test('nearest-rank p95 is per-operation and never drops invalid or slow samples', () => {
  assert.equal(percentile95([20, 10, 30]), 30);
  assert.equal(percentile95(Array.from({ length: 20 }, (_, i) => i + 1)), 19);
  for (const values of [[], [NaN], [-1], [Infinity]]) assert.throws(() => percentile95(values));
  assert.equal(assess(proof()).passed, true);
  const r = proof();
  r.samples[18].latencyMs = 1000; r.samples[19].latencyMs = 2000;
  assert.equal(assess(r).passed, false, '1000ms is not below one second');
});

test('smoke, refusal, incomplete sample sets and idle flaps fail closed', () => {
  const changes = [
    r => { r.idle.durationMs = 299_999; },
    r => { r.idle.durationMs = NaN; },
    r => { r.idle.pongs = 0; },
    r => { delete r.idle.pongs; },
    r => { r.idle.disconnects++; },
    r => { r.idle.registrationChanges++; },
    r => { r.idle.registrations++; },
    r => { r.idle.actions++; },
    r => { r.samples.pop(); },
    r => { r.samples[0].confirmed = false; },
    r => { r.samples[0].latencyMs = NaN; },
    r => { r.builderWakes++; },
    r => { r.modelCalls++; },
    r => { r.errors.push('transport failure'); },
  ];
  for (const change of changes) { const r = proof(); change(r); assert.equal(assess(r).passed, false, String(change)); }
});

test('local relay uses real bridge pull/subscribe/act and observes forbidden builder calls', { timeout: 15_000 }, async t => {
  const e = await endpoint(t);
  const relay = await localPolicyRelay();
  const c = new Connector({ servers: [e.config], minIntervalMs: 1 });
  const b = new Aide2Bridge({ connector: c, platformURL: relay.platformURL, workspaceId: relay.workspaceId, token: relay.token });
  const controller = new AbortController();
  t.after(async () => { controller.abort(); b.stop(); await relay.close(); });
  b.start();
  await until(() => b.ready && b.bodies.size === 1 && !b.registering);
  assert.equal((await relay.io.call({ command: 'pull', name: 'mc_bodies', args: {} })).bodies[0].body, bodyId(1));
  const readings = [], messages = [];
  const streams = [relay.io.stream({ command: 'subscribe', name: 'mc_state', interval_ms: 50 }, x => readings.push(x), controller.signal),
    relay.io.stream({ command: 'listen' }, x => messages.push(x), controller.signal)];
  await until(() => readings.length);
  const result = await relay.io.call({ command: 'act', name: 'mc_stop', args: { body: bodyId(1) } });
  assert.equal(result.source, 'adapter'); assert.equal(result.result.code, 'stopped');
  assert.equal(relay.actions.length, 1); assert.equal(e.applications.length, 1);
  // Simulate adapter chat ingress only; no direct policy call substitutes for this WebSocket hop.
  b.ws.send(JSON.stringify({ jsonrpc: '2.0', id: 'test-chat', method: 'chat.send', params: { text: 'stop' } }));
  await until(() => messages.length === 1);
  assert.equal(messages[0].text, 'stop');
  await relay.io.call({ command: 'pass', id: messages[0].id, text: 'receipt' });
  assert.equal(relay.passes.get(messages[0].id), 'receipt');
  assert.equal(relay.stats.registrationChanges, 0);
  assert.equal(relay.stats.modelCalls, 0);
  await assert.rejects(relay.io.call({ command: 'prompt', agent: 'builder' }), /forbidden/);
  assert.equal(relay.stats.builderWakes, 1); assert.equal(relay.stats.modelCalls, 1);
  controller.abort(); await Promise.all(streams);
});
