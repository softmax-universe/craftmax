import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

// Keep the patched CommonJS branch: MSAL and yggdrasil both require('uuid').
// https://github.com/advisories/GHSA-w5hq-g745-h8pq
const require = createRequire(import.meta.url);
const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url)));

test('all production uuid resolutions use the patched CommonJS release', () => {
  const entries = Object.entries(lock.packages).filter(([path, pkg]) =>
    path.endsWith('node_modules/uuid') && !pkg.dev);
  assert.ok(entries.length > 0);
  for (const [path, pkg] of entries) assert.equal(pkg.version, '11.1.1', path);
  for (const consumer of ['@azure/msal-node', 'yggdrasil']) {
    const fromConsumer = createRequire(require.resolve(consumer));
    assert.equal(fromConsumer('uuid/package.json').version, '11.1.1', consumer);
    const uuid = fromConsumer('uuid');
    assert.equal(uuid.version(uuid.v4()), 4);
    assert.equal(uuid.validate(uuid.v4()), true);
    assert.equal(uuid.v5('www.example.com', uuid.v5.DNS),
      '2ed6657d-e927-568b-95e1-2665a8aea6a2');
    for (const method of [uuid.v3, uuid.v5]) {
      assert.throws(() => method('name', uuid.v5.DNS, new Uint8Array(15)), RangeError);
      assert.throws(() => method('name', uuid.v5.DNS, new Uint8Array(16), 1), RangeError);
    }
  }
});

test('MSAL and Minecraft authentication consumers load with patched uuid', async () => {
  const { CryptoProvider } = require('@azure/msal-node');
  const uuid = require('uuid');
  assert.equal(uuid.validate(new CryptoProvider().createNewGuid()), true);
  assert.equal(typeof require('yggdrasil')().auth, 'function');
  assert.equal(typeof require('minecraft-protocol').createClient, 'function');
  assert.equal(typeof require('mineflayer').createBot, 'function');
});
