import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const run = (...args) => spawnSync(process.execPath, [fileURLToPath(new URL('../conformance/run.mjs', import.meta.url)), '--plan', ...args], { encoding: 'utf8', env: { ...process.env, CRAFTMAX_TRANSPORT: 'ws', ADAPTER_AUTH: 'token' } });
for (const transport of ['tls', 'wss']) test(`${transport} default plan reports unsupported Connector integration without selecting it`, () => {
  const out = run('--transport', transport);
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /SKIP wire-log: Connector file-log integration uses the owned loopback ws\/token/);
  assert.ok(!out.stdout.split('\n').find(line => line.startsWith('selected suites')).includes('wire-log'));
});
for (const transport of ['tls', 'wss']) test(`explicit ${transport} wire-log selection fails before launching fixtures`, () => {
  const out = run('--transport', transport, '--suite', 'wire-log');
  assert.equal(out.status, 2);
  assert.match(out.stderr, /wire-log requires the ws\/token reference fixture/);
});
test('WebSocket plan selects wire-log integration normally', () => {
  const out = run('--transport', 'ws', '--suite', 'wire-log');
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /selected suites \(1\): wire-log/);
});
