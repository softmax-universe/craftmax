import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';

function audit(d, count) {
  assert.equal(d.status, 'complete');
  assert.equal(d.count, count);
  assert.equal(d.error, undefined);
  assert.equal(d.mapping.length, count);
  for (const field of ['logical','body','player','uuid','username']) {
    assert.equal(new Set(d.mapping.map(m => m[field])).size, count, field);
    assert.ok(d.mapping.every(m => typeof m[field] === 'string' && m[field]));
  }
  for (const op of ['owner.logOn','owner.logOff']) {
    assert.equal(d.rows.filter(r => r.op === op && r.outcome === 'ok').length, count);
  }
  assert.equal(d.rows.filter(r => r.op === 'fixture.open' && r.outcome === 'ok').length, 1);
  assert.equal(d.instructions.length, count);
  assert.equal(new Set(d.instructions.map(i => i.logical)).size, count);
  for (const i of d.instructions) {
    const m = d.mapping.find(m => m.logical === i.logical);
    assert.ok(m);
    assert.equal(i.heard.method, 'mc.heard');
    assert.equal(i.heard.params.body, m.body);
    assert.equal(i.heard.params.data.player, m.player);
    assert.equal(i.reset.result.status, 'done');
    assert.equal(i.reset.result.code, 'arrived');
  }
  for (const name of ['setup','teardown']) {
    const stage = d.stages.find(s => s.name === name);
    assert.ok(stage && stage.ms > 0 && stage.ms < stage.budgetMs && !stage.error);
  }
  assert.ok(d.samples.length > 0);
}

for (const count of [100,300]) {
  test(`stationary fixture-only ${count}: complete actual-owner mapping and chat, not AIDE capacity`, () => {
    const data = JSON.parse(gunzipSync(readFileSync(new URL(`../../docs/evidence/aide-scale/stationary-fixture-profile/${count}-result.json.gz`, import.meta.url))));
    audit(data, count);
    for (const mutate of [d => d.mapping.pop(), d => d.instructions.pop(), d => d.rows = d.rows.filter(r => r.op !== 'owner.logOn'), d => d.status = 'failed', d => d.mapping[1].player = d.mapping[0].player]) {
      const bad = structuredClone(data); mutate(bad); assert.throws(() => audit(bad, count));
    }
  });
}
 test('stationary evidence raw hashes and measured source hashes are preserved', () => {
  const root = new URL('../../', import.meta.url);
  const dir = new URL('docs/evidence/aide-scale/stationary-fixture-profile/', root);
  const summary = JSON.parse(readFileSync(new URL('summary.json', dir)));
  const hash = b => createHash('sha256').update(b).digest('hex');
  for (const [path, expected] of Object.entries(summary.files)) {
    assert.equal(hash(gunzipSync(readFileSync(new URL(path, dir)))), expected, path);
  }
  for (const [path, expected] of Object.entries(summary.sourceHashes)) {
    assert.equal(hash(readFileSync(new URL(path, root))), expected, path);
  }
 });
