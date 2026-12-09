import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateMessage, validateResult } from '../src/schema.mjs';

// Native GhostPreviews responses: page geometry is common to rendered previews,
// approval belongs only to confirmed, and lease/context belong only to leased.
const page = {
  id: 'preview-example', digest: 'a'.repeat(64), revision: 'r1',
  source: { x: -6, y: 78, z: 7 }, count: 1,
  cells: [{ x: 0, y: 78, z: 0, block: 'minecraft:stone' }],
  cursor: 0, next_cursor: null,
};
const previews = {
  uploading: { state: 'uploading', upload: 'upload-example', revision: 'r1', source: page.source, count: 1, received: 0 },
  draft: { state: 'draft', ...page },
  confirmed: { state: 'confirmed', ...page, approval: 'approval-example' },
  leased: { state: 'leased', ...page, lease: 'lease-example', context: {} },
  cancelled: { state: 'cancelled' },
};
const allFields = { ...Object.assign({}, ...Object.values(previews)), unexpected: true };
function check(preview, expected, label) {
  const result = { status: 'done', code: 'previewed', note: '', evidence: { preview } };
  const response = { jsonrpc: '2.0', id: 'preview-schema', result };
  assert.equal(validateResult('mc.preview', result).ok, expected, label);
  assert.equal(validateMessage('to_runtime', response, { op: 'mc.preview' }).ok, expected, label);
}

for (const [state, preview] of Object.entries(previews)) {
  test(`mc.preview ${state} requires exactly its native evidence fields`, () => {
    check(preview, true, `${state} native shape`);
    for (const field of Object.keys(preview)) {
      const missing = { ...preview };
      delete missing[field];
      check(missing, false, `${state} missing ${field}`);
    }
    for (const [field, value] of Object.entries(allFields)) {
      if (!(field in preview)) check({ ...preview, [field]: value }, false, `${state} with ${field}`);
    }
    if (state !== 'cancelled') check({ state }, false, `${state} state alone`);
  });
}

test('mc.preview paged geometry retains its field constraints', () => {
  for (const state of ['draft', 'confirmed', 'leased']) {
    const preview = previews[state];
    check({ ...preview, count: 4096, next_cursor: 64 }, true, `${state} first page`);
    check({ ...preview, cursor: 1, cells: [] }, true, `${state} terminal empty page`);
    for (const [field, value] of Object.entries({
      digest: 'not-a-digest', revision: '', source: { x: 0, y: 0 }, count: 0,
      cells: Array(65).fill(page.cells[0]), cursor: -1, next_cursor: '64',
    })) check({ ...preview, [field]: value }, false, `${state} invalid ${field}`);
  }
  check({ ...previews.uploading, received: -1 }, false, 'negative received');
  check({ ...previews.leased, context: null }, false, 'null context');
});
