import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COGLET_REVISION } from '../coglet-host.mjs';

test('native build, handshake, product and profiling pins stay on the WAL fix revision', () => {
  assert.equal(COGLET_REVISION, 'fc6b0efee9197585fbbe874d0f76a0a99ffbb951');
  const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
  assert.equal(read('../../coglet-companion/build.sh').match(/^revision=([0-9a-f]{40})$/m)?.[1], COGLET_REVISION);
  assert.equal(read('../../coglet-companion/src/main.rs').match(/const REVISION: &str = "([0-9a-f]{40})";/)?.[1], COGLET_REVISION);
  assert.equal(read('../../coglet-companion/profile_native.py').match(/^PIN = "([0-9a-f]{40})"$/m)?.[1], COGLET_REVISION);
  assert.equal(read('../../../coglets/minecraft-product/upstream.revision').trim(), COGLET_REVISION);
  for (const path of ['../../coglet-companion/README.md', '../fsf-intent.md']) {
    assert.ok(read(path).includes(COGLET_REVISION), `${path} must document the current pin`);
  }
});
