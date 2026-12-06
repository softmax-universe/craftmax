// Optional compatibility proof against an unmodified pinned aide-harness checkout.
// Hosting is stubbed, NOT inference/the real cogent: the actual relay and registration
// parser are upstream code; the backend here is a deterministic protocol peer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { Aide2Bridge, registration } from '../aide2.mjs';
import { Connector } from '../index.mjs';
import { opNames } from '../../driver/src/schema.mjs';
import { endpoint, until, bodyId } from './endpoint.mjs';

const harness = process.env.AIDE2_HARNESS;
test('unmodified aed968b relay + registration compiler accept CraftMax AIDE 2', { skip: !harness, timeout: 15000 }, async t => {
  const checkout = path.resolve(harness);
  const sha = spawnSync('git', ['-C', checkout, 'rev-parse', 'HEAD'], { encoding: 'utf8' });
  assert.equal(sha.status, 0);
  assert.equal(sha.stdout.trim(), 'aed968bd6d28cd81dd81c54accaff313a32beb89');
  const clean = spawnSync('git', ['-C', checkout, 'diff', '--exit-code', 'HEAD', '--', 'relay.js', 'registration.js', 'aide/contract.js']);
  assert.equal(clean.status, 0);
  const upstream = await import(pathToFileURL(path.join(checkout, 'registration.js')));
  const dir = mkdtempSync(path.join(tmpdir(), 'craftmax-aide2-relay-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, 'aide')); mkdirSync(path.join(dir, 'bin'));
  copyFileSync(path.join(checkout, 'relay.js'), path.join(dir, 'relay.js'));
  copyFileSync(path.join(checkout, 'aide/contract.js'), path.join(dir, 'aide/contract.js'));
  writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
  symlinkSync(fileURLToPath(new URL('../node_modules', import.meta.url)), path.join(dir, 'node_modules'));
  // No Docker engine, inference key or hosted workspace is exercised by this proof.
  writeFileSync(path.join(dir, 'bin/docker'), '#!/bin/sh\nexit 0\n', { mode: 0o700 });
  const reservation = createServer(); reservation.listen(0, '127.0.0.1'); await once(reservation, 'listening');
  const port = reservation.address().port; await new Promise(resolve => reservation.close(resolve));
  const child = spawn(process.execPath, [path.join(dir, 'relay.js')], { cwd: dir,
    env: { ...process.env, PORT: String(port), PATH: `${dir}/bin:${process.env.PATH}`, AIDE_STATE_DIR: `${dir}/state` }, stdio: ['ignore', 'pipe', 'pipe'] });
  let logs = ''; child.stdout.on('data', b => { logs += b; }); child.stderr.on('data', b => { logs += b; });
  t.after(async () => { if (child.exitCode === null) { child.kill(); await once(child, 'exit'); } });
  await until(() => logs.includes('Test client:'));
  const backend = new WebSocket(`ws://127.0.0.1:${port}/v2/workspaces/fixture/aide/2/backend`, 'aide.2');
  t.after(() => backend.terminate());
  const frames = [];
  let binding;
  backend.on('message', data => {
    const f = JSON.parse(data);
    if (f.binding) { binding = f.binding; return; }
    frames.push(f);
    if (f.message.method === 'hello') {
      const parsed = upstream.parseRegistration(f.message.params);
      assert.equal(parsed.problem, undefined);
      assert.deepEqual(upstream.compileRegistration(parsed.registration).uncompiled, []);
      backend.send(JSON.stringify({ frontend_id: f.frontend_id, message: { jsonrpc: '2.0', id: f.message.id, result: { chat: { thread: 'real-relay-thread', busy: false } } } }));
    }
  });
  await once(backend, 'open'); backend.send(JSON.stringify({ auth: { token: 'fixture-backend' } }));
  await until(() => binding);
  const e = await endpoint(t);
  const c = new Connector({ servers: [e.config], minIntervalMs: 1 });
  const b = new Aide2Bridge({ connector: c, platformURL: `http://127.0.0.1:${port}`, workspaceId: 'fixture', token: 'fixture-frontend' });
  t.after(() => b.stop()); b.start();
  await until(() => b.ready && c.routes.size === 1 && frames.filter(f => f.message.method === 'hello').at(-1)?.message.params.actuators.length > 0);
  const frontend = frames.find(f => f.message.method === 'hello').frontend_id;
  backend.send(JSON.stringify({ frontend_id: frontend, message: { jsonrpc: '2.0', id: 'actual-relay-act', method: 'act', params: { actuator: 'mc_stop', args: { body: bodyId(1), deadline_s: 10, args: {} } } } }));
  await until(() => frames.some(f => f.message.id === 'actual-relay-act'));
  assert.equal(frames.find(f => f.message.id === 'actual-relay-act').message.result.result.result.code, 'stopped');
  c.routes.get(bodyId(1)).capabilities.ops = opNames();
  const full = registration(c), parsed = upstream.parseRegistration(full);
  assert.equal(parsed.problem, undefined); assert.deepEqual(upstream.compileRegistration(parsed.registration).uncompiled, []);
  console.log(JSON.stringify({ harness: sha.stdout.trim(), relay: 'unmodified', actuators: full.actuators.length, sensors: full.sensors.length, hosting: 'stubbed', backend: 'protocol-peer' }));
});
