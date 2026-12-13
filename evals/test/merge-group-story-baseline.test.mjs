import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';

const workflow = readFileSync(new URL('../../.github/workflows/demo.yml', import.meta.url), 'utf8');
const filter = workflow.match(/          all_true\(\) \{[\s\S]*?(?=      - uses: actions\/setup-node)/)?.[0];
assert.ok(filter, 'changes.filter shell must remain discoverable');
const shell = filter.split('\n').map(line => line.replace(/^          /, '')).join('\n');

for (const event of ['pull_request', 'merge_group', 'push', 'schedule', 'workflow_dispatch']) {
  test(`story artifact producer selection for ${event}`, () => {
    const dir = mkdtempSync(join(tmpdir(), 'story-filter-'));
    try {
      const output = join(dir, 'output');
      // Real empty diff isolates event policy from scheduling-file changes.
      const result = spawnSync('bash', ['-e', '-o', 'pipefail', '-c', shell], {
        cwd: new URL('../../', import.meta.url), encoding: 'utf8',
        env: {...process.env, EVENT_NAME: event, BASE_SHA: 'HEAD', HEAD_SHA: 'HEAD', GITHUB_OUTPUT: output},
      });
      assert.equal(result.status, 0, result.stderr);
      const values = Object.fromEntries(readFileSync(output, 'utf8').trim().split('\n').map(line => line.split('=')));
      assert.equal(values.full_suite, event === 'pull_request' ? 'false' : 'true');
    } finally { rmSync(dir, {recursive: true, force: true}); }
  });
}

test('full story producer, dependency and artifact consumer share full_suite policy', () => {
  const physical = workflow.slice(workflow.indexOf('  regression-gate-physical:'), workflow.indexOf('  driver-unit:'));
  assert.match(physical, /needs: \[changes, story-comparison\]/);
  assert.match(physical, /needs\.changes\.outputs\.full_suite != 'true' \|\| needs\.story-comparison\.result == 'success'/);
  assert.match(physical, /if: steps\.scope\.outputs\.physical == 'true' && needs\.changes\.outputs\.full_suite == 'true'\s+with:\s+name: complete-story-baseline/);
  assert.match(physical, /if \[ "\$\{\{ github.event_name \}\}" = "pull_request" \]; then\s+CRAFTMAX_JOBS_DISPOSABLE=yes bash scripts\/check.sh full --story-scope pr-smoke\s+else\s+CRAFTMAX_STORY_RESULTS=evals\/out\/sharded\/baseline.json CRAFTMAX_JOBS_DISPOSABLE=yes bash scripts\/check.sh full/);
  assert.match(workflow, /  story-comparison:\s+needs: [^\n]+\s+if: always\(\) && !cancelled\(\) && needs\.changes\.outputs\.full_suite == 'true'/);
});
