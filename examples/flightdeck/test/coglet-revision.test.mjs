import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { COGLET_REVISION } from '../coglet-host.mjs';

test('native build, handshake, product and profiling pins stay on the central revision', () => {
  const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
  const pin = execFileSync('python3', [new URL('../../../scripts/coglet_pin.py', import.meta.url).pathname], { encoding: 'utf8' }).trim();
  assert.equal(COGLET_REVISION, pin);
  const build = read('../../coglet-companion/build.sh');
  assert.match(build, /CARGO_PROFILE_RELEASE_OPT_LEVEL=3 cargo build[^\n]+minecraft-product\/Cargo.toml/);
  assert.ok(read('../../coglet-companion/src/guests.rs').includes(
    'CraftMax product; pinned upstream library; locked wasm32-wasip1 release opt-level=3 lto=true codegen-units=1'));
  assert.ok(read('../../coglet-companion/build.sh').includes('python3 ../../scripts/coglet_pin.py'));
  assert.equal(read('../../coglet-companion/src/main.rs').match(/const REVISION: &str = "([0-9a-f]{40})";/)?.[1], pin);
  assert.equal(read('../../coglet-companion/profile_native.py').match(/^PIN = "([0-9a-f]{40})"$/m)?.[1], pin);
  assert.equal(read('../../../coglets/minecraft-product/upstream.revision').trim(), pin);
  for (const path of ['../../coglet-companion/README.md']) {
    assert.ok(read(path).includes(pin), `${path} must document the current pin`);
  }
});