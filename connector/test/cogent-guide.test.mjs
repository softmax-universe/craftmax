import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cogentGuides, typedBuildGuide, registration } from '../aide2.mjs';

test('the cogent guide contains every operational guide string verbatim', () => {
  const guide = readFileSync(new URL('../../docs/cogent-guide.md', import.meta.url), 'utf8');
  assert.ok(cogentGuides.length >= 5);
  assert.ok(guide.includes(typedBuildGuide));
  assert.ok(registration({ routes: new Map() }, undefined, { builds: true }).guide.includes(typedBuildGuide));
  assert.ok(!registration({ routes: new Map() }).guide.includes(typedBuildGuide));
  for (const text of cogentGuides) assert.ok(guide.includes(text), `Missing guide: ${text}`);
  assert.equal(registration({ routes: new Map() }).guide, cogentGuides.join('\n\n'));
});
