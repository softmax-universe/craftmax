import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';

// Native CraftMax has no legacy gateway lifecycle or archive-recovery caller.
test('retired AIDE gateway and its private recovery helper stay absent', () => {
  for (const file of ['connector/gateway', 'connector/wire-log-recovery.mjs', 'ops/aide-scale']) {
    assert.equal(existsSync(new URL(`../../${file}`, import.meta.url)), false, file);
  }
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)));
  assert.equal(manifest.dependencies?.['@softmax-universe/aide'], undefined);
  assert.equal(manifest.bin, undefined);
  assert.equal(manifest.exports?.['./gateway'], undefined);
  assert.equal(manifest.exports?.['./cogent'], undefined);
});
