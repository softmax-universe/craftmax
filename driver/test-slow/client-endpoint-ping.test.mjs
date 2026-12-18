import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startEndpoint } from '../../client-adapter/endpoint.mjs';

const token = 'transport-test-secret';
const unknown = () => ({ status: 'rejected', code: 'unknown_body', note: '', evidence: {} });
const noBody = () => ({ act: unknown, close() {} });

test('shared real connection suite against transport-only no-body session', { timeout: 60_000 }, async t => {
  const endpoint = await startEndpoint({ token, createSession: noBody });
  t.after(() => endpoint.close().catch(() => {}));
  const env = { ...process.env, ADAPTER_TOKEN: token, CRAFTMAX_PROXY_URL: endpoint.url };
  delete env.NODE_TEST_CONTEXT; // Child must run its suite, not inherit the runner's child marker.
  // A transport-only config must not impersonate the live player configuration.
  const directory = mkdtempSync(join(tmpdir(), 'craftmax-transport-subset-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const config = join(directory, 'transport-only.json');
  writeFileSync(config, JSON.stringify({ suite_policy: fileURLToPath(new URL('../conformance/client-skips.json', import.meta.url)) }));
  const child = spawn(process.execPath, [fileURLToPath(new URL('../conformance/run.mjs', import.meta.url)),
    '--config', config, '--suite', 'connection'], {
    env, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', b => { output += b; });
  child.stderr.on('data', b => { output += b; });
  t.after(() => { if (child.exitCode === null) child.kill(); });
  const [code] = await once(child, 'exit');
  t.diagnostic(output);
  assert.equal(code, 0, output);
  assert.match(output, /# tests 9/);
  assert.match(output, /# pass 9/);
  assert.match(output, /selected suites \(1\): connection/);
  assert.match(output, /policy skips \(20\):/);
  assert.match(output, /SKIP build: Optional typed-mind build fixtures/);
  assert.match(output, /SKIP mine: Optional typed-mind mining fixtures/);
  assert.match(output, /SUBSET RUN - does not establish full configured conformance/);
  assert.doesNotMatch(output, /skipping running files/);
});
