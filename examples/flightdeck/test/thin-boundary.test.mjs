import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

// Exact allowlist ratchets deletion: legacy orchestration cannot return as an
// unreferenced module while only the active launcher is tested.
test('Flightdeck contains only daemon HTTP, SSE rendering and voice I/O', () => {
  const root = new URL('../', import.meta.url);
  const modules = readdirSync(root).filter(name => name.endsWith('.mjs')).sort();
  assert.deepEqual(modules, ['coglet-host.mjs', 'coglet-router.mjs', 'duplex-ui.mjs', 'run.mjs']);
  for (const name of modules) {
    const source = readFileSync(new URL(name, root), 'utf8');
    assert.doesNotMatch(source, /node:child_process|modelPort|AgentSession|new Connector|setInterval\s*\(/, name);
  }
});
