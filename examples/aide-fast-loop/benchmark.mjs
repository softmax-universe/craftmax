// Real Paper proof. RCON only scaffolds/grades an owned disposable world;
// commands enter through the owner client and subscribed harness fast-loop daemon.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve, join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Connector } from '../../connector/index.mjs';
import { Aide2Bridge } from '../../connector/aide2.mjs';
import { joinOwner } from '../../driver/src/owner.mjs';
import { Rcon } from '../../driver/src/rcon.mjs';
import { localPolicyRelay } from './relay.mjs';
import { assess } from './report.mjs';

export const HARNESS_PIN = 'd9473946eee39fbe59abaea057bb14d0b4f45618';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, ms = 10_000) {
  const end = performance.now() + ms;
  while (!await fn()) {
    if (performance.now() >= end) throw Error('observation timed out; no action is retried');
    await sleep(5);
  }
}
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');

export async function benchmark({ stateDir, harnessDir, mcPort, rconPort, adapterPort, output, idleMs = 301_000 }) {
  const controller = new AbortController();
  let owner, rcon, relay, bridge, daemon;
  let daemonFailure;
  const report = { version: 1, startedAt: new Date().toISOString(),
    scope: 'Real Paper 1.21.8 + Connector + Aide2Bridge + unmodified aide-harness FL-2 daemon policy. Local AIDE transport adapter; not the full harness server/speaker or live inference.',
    latencyBoundary: 'owner Mineflayer chat send to policy pass after real follow task-start observation or terminal stop/dig receipt; includes Paper chat ingress and both WebSocket hops. Follow start is not completion.',
    workload: { commandsPerOperation: 20, digBlock: 'minecraft:glass', normalBreakMs: 450,
      note: 'Fixed in-reach glass workload at the default break multiplier, not a promise for harder blocks. Dirt alone takes 750ms; stone and many other blocks intrinsically exceed one second.' },
    samples: [], errors: [], builderWakes: 0, modelCalls: 0, idle: null };
  const abort = () => controller.abort();
  process.once('SIGINT', abort); process.once('SIGTERM', abort);
  try {
    assert.equal(execFileSync('git', ['-C', harnessDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), HARNESS_PIN, 'use the pinned FL-2 harness checkout');
    const policyPath = join(harnessDir, 'policies/minecraft-fast-loop.js');
    assert.equal(execFileSync('git', ['-C', harnessDir, 'diff', 'HEAD', '--', 'policies/minecraft-fast-loop.js'], { encoding: 'utf8' }), '', 'policy must be unmodified');
    const { runFastLoop } = await import(pathToFileURL(policyPath));
    report.sources = { harnessCommit: HARNESS_PIN, policySha256: hash(policyPath),
      benchmarkSha256: hash(new URL('./benchmark.mjs', import.meta.url)),
      relaySha256: hash(new URL('./relay.mjs', import.meta.url)),
      reportSha256: hash(new URL('./report.mjs', import.meta.url)),
      launchSha256: hash(new URL('./launch.mjs', import.meta.url)),
      processesSha256: hash(new URL('./processes.mjs', import.meta.url)),
      craftmaxCommit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
      bridgeSha256: hash(new URL('../../connector/aide2.mjs', import.meta.url)),
      connectorSha256: hash(new URL('../../connector/index.mjs', import.meta.url)) };
    report.sources.adapterJarSha256 = hash(new URL('../../adapter/build/libs/craftmax-adapter.jar', import.meta.url));
    rcon = await Rcon.connect({ host: '127.0.0.1', port: rconPort, password: readFileSync(join(stateDir, 'rcon.secret'), 'utf8').trim() });
    report.paperVersion = readFileSync(join(stateDir, 'paper.log'), 'utf8').match(/Starting minecraft server version ([^\r\n]+)/)?.[1];
    assert.equal(report.paperVersion, '1.21.8', 'owned Paper startup must confirm the pinned version');
    owner = await joinOwner({ port: mcPort });
    owner.bot.on('end', () => { if (!controller.signal.aborted) report.errors.push('owner disconnected'); });
    await rcon.run('gamemode creative Owner');
    await rcon.run('gamerule doMobSpawning false');
    await rcon.run('fill -16 77 -16 16 77 16 stone');
    await rcon.run('fill -16 78 -16 16 88 16 air');
    await rcon.run('tp Owner 0 78 0');
    await until(() => Math.abs(owner.bot.entity.position.y - 78) < 0.1);
    const messages = [];
    owner.bot.on('messagestr', text => messages.push(text));
    owner.bot.chat('/helper claim');
    await until(() => messages.some(text => /claimed/.test(text)));
    relay = await localPolicyRelay();
    let disconnects = 0, pongs = 0;
    const wire = [];
    const connector = new Connector({ servers: [{ id: 'fast-loop', url: `ws://127.0.0.1:${adapterPort}`,
      token: readFileSync(join(stateDir, 'adapter.token'), 'utf8').trim() }],
      log: row => {
        if (['mc.follow', 'mc.stop', 'mc.dig'].includes(row.message.method)) wire.push(row);
      } });
    connector.on('status', status => { if (status.state === 'backoff' || status.state === 'refused') disconnects++; });
    bridge = new Aide2Bridge({ connector, platformURL: relay.platformURL, workspaceId: relay.workspaceId, token: relay.token });
    bridge.start();
    await until(() => bridge.ready);
    connector.servers.get('fast-loop').ws.on('pong', () => pongs++);
    owner.bot.chat('/helper spawn Pip');
    await until(() => bridge.bodies.size === 1 && bridge.ready && !bridge.registering);
    const body = [...bridge.bodies.values()][0];
    assert.equal(body.kind, 'allay');
    bridge.chatBody = body.body; bridge.chatOwner = body.owner.player;
    report.body = body;
    daemon = runFastLoop({ io: relay.io, config: { app: 'craftmax', body: body.body, owner: body.owner.player,
      onError: error => report.errors.push(String(error)) }, signal: controller.signal })
      .catch(error => { daemonFailure = error; });
    await until(() => relay.listening() && bridge.states.get(body.body)?.data.owner.online);
    await sleep(150); // let the first subscription snapshot arrive before the first command
    async function command(text, name) {
      controller.signal.throwIfAborted();
      if (daemonFailure) throw daemonFailure;
      const before = relay.passes.size, actionsBefore = relay.actions.length, wiresBefore = wire.length;
      const start = performance.now();
      owner.bot.chat(`Pip, ${text}`);
      await until(() => relay.passes.size > before || daemonFailure, 5000);
      const latencyMs = performance.now() - start;
      if (daemonFailure) throw daemonFailure;
      assert.equal(relay.passes.size, before + 1, 'exactly one policy pass');
      assert.equal(relay.actions.length, actionsBefore + 1, [...relay.passes.values()].at(-1));
      assert.equal(wire.length, wiresBefore + 1, 'one wire action, no replay');
      const action = relay.actions.at(-1), request = wire.at(-1).message;
      assert.equal(action.name, name);
      const result = action.result;
      const confirmed = name === 'mc_follow'
        ? result.source === 'observation' && result.status === 'started' && request.id === result.id
          && result.body === body.body && result.state?.data.task === request.id
        : result.source === 'adapter' && result.result?.status === 'done' && request.id === result.id
          && result.result.code === (name === 'mc_stop' ? 'stopped' : 'broken');
      if (name === 'mc_dig' && confirmed) {
        const changed = result.result.evidence.changed;
        assert.equal(changed.length, 1);
        assert.equal(changed[0].from, 'minecraft:glass'); assert.equal(changed[0].to, 'minecraft:air');
        for (const axis of ['x', 'y', 'z']) assert.equal(changed[0].pos[axis], request.params.args[axis]);
      }
      const sample = { name, text, latencyMs, confirmed, request, receipt: result };
      report.samples.push(sample);
      assert.ok(confirmed, JSON.stringify(sample));
      await sleep(1100); // distinct commands; respect vanilla owner-chat spam decay (20 ticks/message)
    }
    for (let i = 0; i < 20; i++) {
      await command('follow me', 'mc_follow');
      await command('stop', 'mc_stop');
      const pos = bridge.states.get(body.body).data.pos;
      const target = { x: Math.floor(pos.x) + 1, y: 78, z: Math.floor(pos.z) };
      assert.ok(Math.abs(target.x) < 15 && Math.abs(target.z) < 15, 'owned plot only');
      await rcon.run(`setblock ${target.x} ${target.y} ${target.z} glass`);
      await command(`dig ${target.x} ${target.y} ${target.z}`, 'mc_dig');
      assert.match(await rcon.run(`execute if block ${target.x} ${target.y} ${target.z} air`), /Test passed/, 'independent Paper block verification');
      await until(() => owner.blockAt(target.x, target.y, target.z) === 'air');
    }
    console.log('60 commands confirmed; starting idle heartbeat/registration window.');
    const base = { disconnects, pongs, registrations: relay.stats.registrations, changes: relay.stats.registrationChanges,
      actions: wire.length, connections: relay.stats.connections };
    const start = performance.now();
    while (performance.now() - start < idleMs) {
      controller.signal.throwIfAborted();
      if (daemonFailure) throw daemonFailure;
      await sleep(Math.min(1000, idleMs - (performance.now() - start)));
    }
    report.idle = { durationMs: performance.now() - start, disconnects: disconnects - base.disconnects,
      pongs: pongs - base.pongs, registrations: relay.stats.registrations - base.registrations,
      registrationChanges: relay.stats.registrationChanges - base.changes,
      actions: wire.length - base.actions, relayReconnects: relay.stats.connections - base.connections };
    assert.equal(report.idle.relayReconnects, 0);
    assert.ok(bridge.ready && connector.health().every(s => s.ready), 'still live after idle');
    report.errors.push(...relay.stats.errors);
    if (disconnects) report.errors.push(`transport disconnects during measured run: ${disconnects}`);
  } catch (error) { report.errors.push(String(error.stack ?? error)); }
  finally {
    if (relay) {
      report.builderWakes = relay.stats.builderWakes; report.modelCalls = relay.stats.modelCalls;
      for (const error of relay.stats.errors) if (!report.errors.includes(error)) report.errors.push(error);
    }
    controller.abort();
    if (daemon) await daemon;
    bridge?.stop();
    if (relay) await relay.close();
    owner?.quit(); rcon?.close();
    process.removeListener('SIGINT', abort); process.removeListener('SIGTERM', abort);
    report.finishedAt = new Date().toISOString();
    report.acceptance = assess(report);
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  }
  console.log(JSON.stringify({ output, ...report.acceptance }));
  return report;
}
