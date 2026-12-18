import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parse} from 'yaml';

const demo = parse(readFileSync(new URL('../../.github/workflows/demo.yml', import.meta.url), 'utf8'));
const soak = readFileSync(new URL('../../.github/workflows/paper-soak.yml', import.meta.url), 'utf8');

test('PR and merge_group demo workflow stays fast and free of heavy Paper story shards', () => {
  assert.ok('pull_request' in demo.on);
  assert.ok('merge_group' in demo.on);
  for (const heavy of ['story-shard', 'story-comparison', 'regression-gate-physical', 'paper-smoke', 'paper-conformance-shard']) {
    assert.equal(demo.jobs[heavy], undefined, `demo.yml must not run heavy job ${heavy}`);
  }
});

test('post-merge story producer, dependency and artifact consumer share complete-story-baseline', () => {
  const physical = soak.slice(soak.indexOf('  regression-gate-physical:'), soak.indexOf('  paper-smoke:'));
  assert.match(physical, /needs: story-comparison/);
  assert.match(physical, /if: steps\.scope\.outputs\.physical == 'true'\s+with:\s+name: complete-story-baseline/);
  assert.match(physical, /CRAFTMAX_STORY_RESULTS=evals\/out\/sharded\/baseline\.json CRAFTMAX_JOBS_DISPOSABLE=yes bash scripts\/check\.sh full/);
});
