import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkWorkflows } from './check-ci-budget.mjs';

function withWorkflows(files, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'ci-budget-'));
  try {
    for (const [name, content] of Object.entries(files)) {
      writeFileSync(join(dir, name), content);
    }
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('accepts compliant fast PR workflow and post-merge heavy workflow', () => {
  const errors = withWorkflows({
    'fast.yml': `
name: fast
on: [pull_request, merge_group]
jobs:
  a:
    runs-on: blacksmith-4vcpu-ubuntu-2404
    timeout-minutes: 1
    steps: [{ run: echo ok }]
  gate:
    needs: [a]
    runs-on: blacksmith-4vcpu-ubuntu-2404
    timeout-minutes: 1
    steps: [{ run: echo ok }]
`,
    'post.yml': `
name: post
on:
  push:
    branches: [main]
jobs:
  heavy:
    runs-on: blacksmith-4vcpu-ubuntu-2404
    timeout-minutes: 30
    steps: [{ run: echo ok }]
`,
  }, checkWorkflows);
  assert.deepEqual(errors, []);
});

test('rejects timeout-minutes > 1, expression timeouts, non-Blacksmith runners, reusable workflows, pull_request_target, and DAG depth > 2', () => {
  const errors = withWorkflows({
    'bad.yml': `
name: bad
on:
  pull_request:
  pull_request_target:
jobs:
  slow:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps: [{ run: echo slow }]
  expr:
    runs-on: \${{ matrix.os }}
    timeout-minutes: \${{ 1 }}
    steps: [{ run: echo expr }]
  reusable:
    uses: ./.github/workflows/other.yml
  a:
    runs-on: blacksmith-4vcpu-ubuntu-2404
    timeout-minutes: 1
    steps: [{ run: echo a }]
  b:
    needs: a
    runs-on: blacksmith-4vcpu-ubuntu-2404
    timeout-minutes: 1
    steps: [{ run: echo b }]
  c:
    needs: b
    runs-on: blacksmith-4vcpu-ubuntu-2404
    timeout-minutes: 1
    steps: [{ run: echo c }]
`,
  }, checkWorkflows);
  assert.ok(errors.some(e => e.includes('bad.yml:slow: runs-on')));
  assert.ok(errors.some(e => e.includes('bad.yml:slow: PR/merge_group job timeout-minutes')));
  assert.ok(errors.some(e => e.includes('bad.yml:expr: runs-on')));
  assert.ok(errors.some(e => e.includes('bad.yml:expr: PR/merge_group job timeout-minutes')));
  assert.ok(errors.some(e => e.includes('bad.yml:reusable: reusable workflow')));
  assert.ok(errors.some(e => e.includes('bad.yml: PR/merge_group job DAG depth is 3')));
});

test('fails closed on tricky if: expressions and enforces step-level timeout on allowlisted cache-build jobs', () => {
  const errors = withWorkflows({
    'tricky.yml': `
name: tricky
on: [pull_request, merge_group]
jobs:
  bypass:
    if: github.event_name != 'pull_request' || true
    runs-on: blacksmith-4vcpu-ubuntu-2404
    timeout-minutes: 10
    steps: [{ run: echo sneaky }]
  only-excludes-pr:
    if: github.event_name != 'pull_request'
    runs-on: blacksmith-4vcpu-ubuntu-2404
    timeout-minutes: 10
    steps: [{ run: echo still-runs-on-merge-group }]
`,
    'demo.yml': `
name: demo
on: [pull_request, merge_group]
jobs:
  adapter-unit:
    runs-on: blacksmith-16vcpu-ubuntu-2404
    timeout-minutes: 2
    steps: [{ run: ./gradlew test }]
`,
    'macos-ptt.yml': `
name: macos-ptt
on: [pull_request]
jobs:
  macos-ptt:
    runs-on: blacksmith-12vcpu-macos-27
    timeout-minutes: 2
    steps: [{ run: "perl -e 'alarm 45; exec @ARGV' -- node --test" }]
`,
  }, checkWorkflows);
  assert.ok(errors.some(e => e.includes('tricky.yml:bypass')));
  assert.ok(errors.some(e => e.includes('tricky.yml:only-excludes-pr')));
  assert.ok(errors.some(e => e.includes('demo.yml:adapter-unit: cache-build allowlisted job must enforce a <=45s step-level timeout')));
  assert.ok(!errors.some(e => e.includes('macos-ptt.yml')));
});

test('switchable runs-on form is accepted only with the CI_RUNNER_<N>VCPU variable', () => {
  const ok = withWorkflows({
    'ok.yml': `on:
  pull_request:
jobs:
  a:
    runs-on: \${{ vars.CI_RUNNER_4VCPU || 'ubuntu-24.04' }}
    timeout-minutes: 1
    steps: [{ run: echo a }]
`,
  }, checkWorkflows);
  assert.deepEqual(ok, []);
  const bad = withWorkflows({
    'bad.yml': `on:
  pull_request:
jobs:
  a:
    runs-on: \${{ vars.OTHER || 'ubuntu-latest' }}
    timeout-minutes: 1
    steps: [{ run: echo a }]
`,
  }, checkWorkflows);
  assert.ok(bad.some(e => e.includes('bad.yml:a: runs-on')));
});

// behavior: ci.executed-job-cap
test('cross-workflow executed-job ceiling reserves the organization policy job', () => {
  const job = `    runs-on: ubuntu-24.04
    timeout-minutes: 1
    steps: [{ run: echo check }]
`;
  const workflow = count => `on: [pull_request, merge_group]
jobs:
` + Array.from({ length: count }, (_, i) => `  check-${i}:\n${job}`).join('');
  assert.deepEqual(withWorkflows({ 'one.yml': workflow(4), 'two.yml': workflow(3) }, checkWorkflows), []);
  const errors = withWorkflows({ 'one.yml': workflow(4), 'two.yml': workflow(4) }, checkWorkflows);
  for (const event of ['pull_request', 'merge_group']) {
    assert.ok(errors.some(e => e.startsWith(`${event}: 8 repo jobs exceed 7`)));
  }
  const matrix = workflow(1).replace('    runs-on:', '    strategy:\n      matrix:\n        shard: [a, b, c, d, e, f, g, h]\n    runs-on:');
  assert.ok(withWorkflows({ 'matrix.yml': matrix }, checkWorkflows).some(e => e.includes('8 repo jobs exceed 7')));
  const dynamic = matrix.replace('[a, b, c, d, e, f, g, h]', "\${{ fromJSON(needs.plan.outputs.shards) }}");
  assert.ok(withWorkflows({ 'dynamic.yml': dynamic }, checkWorkflows).some(e => e.includes('automatic matrix must')));
  assert.deepEqual(withWorkflows({ 'manual.yml': matrix.replace('[pull_request, merge_group]', '[workflow_dispatch]') }, checkWorkflows), []);
});
