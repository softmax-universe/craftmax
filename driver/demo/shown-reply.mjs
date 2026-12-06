// Observation-only demo assertion. Never supplies text authority or sends work.
import assert from 'node:assert/strict';

export function shownOwnerLine(response, name) {
  assert.equal(response.result?.status, 'done');
  assert.equal(response.result?.code, 'shown');
  const shown = response.result?.evidence?.shown;
  assert.equal(typeof shown, 'string');
  assert.ok(shown.length > 0, 'shown receipt must contain displayed text');
  return `${name}: ${shown}`;
}

export function ownerSawShown(lines, response, name) {
  return lines.includes(shownOwnerLine(response, name));
}
