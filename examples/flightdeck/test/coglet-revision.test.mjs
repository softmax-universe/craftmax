import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COGLET_REVISION } from '../coglet-host.mjs';

test('native build, handshake, product and profiling pins stay on the WAL fix revision', () => {
  assert.equal(COGLET_REVISION, 'f91bf295ada3e4b2dcb470e4bbfc6e5c36c16ec6');
  const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
  assert.equal(read('../../coglet-companion/build.sh').match(/^revision=([0-9a-f]{40})$/m)?.[1], COGLET_REVISION);
  assert.equal(read('../../coglet-companion/src/main.rs').match(/const REVISION: &str = "([0-9a-f]{40})";/)?.[1], COGLET_REVISION);
  assert.equal(read('../../coglet-companion/profile_native.py').match(/^PIN = "([0-9a-f]{40})"$/m)?.[1], COGLET_REVISION);
  assert.equal(read('../../../coglets/minecraft-product/upstream.revision').trim(), COGLET_REVISION);
  for (const path of ['../../coglet-companion/README.md', '../fsf-intent.md']) {
    assert.ok(read(path).includes(COGLET_REVISION), `${path} must document the current pin`);
  }
});
