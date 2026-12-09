import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cogentGuides, registration } from '../aide2.mjs';

test('the cogent guide contains every operational guide string verbatim', () => {
  const guide = readFileSync(new URL('../../docs/cogent-guide.md', import.meta.url), 'utf8');
  assert.ok(cogentGuides.length >= 5);
  for (const text of cogentGuides) assert.ok(guide.includes(text), `Missing guide: ${text}`);
  assert.equal(registration({ routes: new Map() }).guide, cogentGuides.join('\n\n'));
});
