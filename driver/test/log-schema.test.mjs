import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SPEC_DIR, validateLogRecord } from '../src/schema.mjs';
for (const [group, expected] of [['valid', true], ['invalid', false]]) {
  const dir = join(SPEC_DIR, 'examples/log', group);
  for (const file of readdirSync(dir).sort()) test(`T-LOG-schema ${group}/${file}`, () => {
    const row = JSON.parse(readFileSync(join(dir, file), 'utf8'));
    assert.equal(validateLogRecord(row).ok, expected);
  });
}
