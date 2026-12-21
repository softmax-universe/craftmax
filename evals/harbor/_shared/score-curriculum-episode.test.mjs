import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, symlinkSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { scoreCurriculumEpisode } from './score-curriculum-episode.mjs';

function makeTmp() {
  return mkdtempSync(join(tmpdir(), 'craftmax-harbor-scorer-'));
}

test('writes reward=1 for passing pip-episode-scorecard/v1 with coverage.missing', () => {
  const dir = makeTmp();
  try {
    const scorecardPath = join(dir, 'scorecard.json');
    const outputDir = join(dir, 'out');
    writeFileSync(scorecardPath, JSON.stringify({
      version: 1,
      schema: 'pip-episode-scorecard/v1',
      episode: { id: 'come-here', level: 'L0' },
      passed: true,
      status: 'pass',
      defects: [],
      coverage: { events: 12, missing: [] },
    }));
    const { verdict, writtenPath } = scoreCurriculumEpisode({
      episodeId: 'come-here',
      scorecardPath,
      outputDir,
    });
    assert.equal(verdict.passed, true);
    assert.equal(verdict.reward, 1);
    const saved = JSON.parse(readFileSync(writtenPath, 'utf8'));
    assert.equal(saved.task_id, 'come-here');
    assert.equal(saved.reward, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('writes reward=0 for failing or incomplete pip-episode-scorecard/v1', () => {
  const dir = makeTmp();
  try {
    const scorecardPath = join(dir, 'scorecard.json');
    const outFail = join(dir, 'fail', 'reward.json');
    writeFileSync(scorecardPath, JSON.stringify({
      episodes: [
        {
          version: 1,
          schema: 'pip-episode-scorecard/v1',
          episode: { id: 'park-bench', level: 'L1' },
          passed: false,
          status: 'fail',
          defects: [{ code: 'build-defect' }],
          coverage: { events: 5, missing: [] },
        },
        {
          version: 1,
          schema: 'pip-episode-scorecard/v1',
          episode: { id: 'stone-fountain', level: 'L1' },
          passed: false,
          status: 'incomplete',
          defects: [],
          coverage: { events: 2, missing: ['world_capture'] },
        },
      ],
    }));
    const r1 = scoreCurriculumEpisode({ episodeId: 'park-bench', scorecardPath, outputPath: outFail });
    assert.equal(r1.verdict.passed, false);
    assert.equal(r1.verdict.reward, 0);
    assert.equal(r1.verdict.defect_count, 1);

    const outInc = join(dir, 'inc', 'reward.json');
    const r2 = scoreCurriculumEpisode({ episodeId: 'stone-fountain', scorecardPath, outputPath: outInc });
    assert.equal(r2.verdict.passed, false);
    assert.equal(r2.verdict.reward, 0);
    assert.equal(r2.verdict.status, 'incomplete');
    assert.equal(r2.verdict.missing_count, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('fails closed on missing scorecard, missing episode, symlink scorecard, or existing output', () => {
  const dir = makeTmp();
  try {
    const outPath = join(dir, 'reward.json');
    assert.throws(() => scoreCurriculumEpisode({
      episodeId: 'come-here',
      scorecardPath: '',
      outputPath: outPath,
    }), /required/i);
    assert.equal(existsSync(outPath), false);

    const scorecardPath = join(dir, 'scorecard.json');
    writeFileSync(scorecardPath, JSON.stringify({
      version: 1,
      schema: 'pip-episode-scorecard/v1',
      episode: { id: 'other-episode', level: 'L0' },
      passed: true,
      status: 'pass',
      defects: [],
      missing: [],
    }));
    assert.throws(() => scoreCurriculumEpisode({
      episodeId: 'come-here',
      scorecardPath,
      outputPath: outPath,
    }), /not found/i);
    assert.equal(existsSync(outPath), false);

    const symlinkPath = join(dir, 'link.json');
    symlinkSync(scorecardPath, symlinkPath);
    assert.throws(() => scoreCurriculumEpisode({
      episodeId: 'other-episode',
      scorecardPath: symlinkPath,
      outputPath: outPath,
    }), /symlink/i);
    assert.equal(existsSync(outPath), false);

    // Unknown schema must fail closed
    const badSchemaPath = join(dir, 'bad-schema.json');
    writeFileSync(badSchemaPath, JSON.stringify({
      version: 2,
      schema: 'pip-episode-scorecard/v2',
      episode: { id: 'come-here', level: 'L0' },
      passed: true,
      defects: [{ code: 'should-not-pass' }],
    }));
    assert.throws(() => scoreCurriculumEpisode({
      episodeId: 'come-here',
      scorecardPath: badSchemaPath,
      outputPath: outPath,
    }), /unsupported scorecard schema/i);
    assert.equal(existsSync(outPath), false);

    // Pre-existing output file must be refused
    writeFileSync(outPath, '{}');
    assert.throws(() => scoreCurriculumEpisode({
      episodeId: 'other-episode',
      scorecardPath,
      outputPath: outPath,
    }), /overwrite/i);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('task tests/test.sh runs end-to-end and fails closed without CRAFTMAX_CURRICULUM_SCORECARD', () => {
  const dir = makeTmp();
  try {
    const repoRoot = resolve(import.meta.dirname, '../../..');
    const testSh = join(repoRoot, 'evals/harbor/come-here/tests/test.sh');
    const outDir = join(dir, 'verifier');

    // Missing env var -> non-zero exit and no reward.json
    const missing = spawnSync('bash', [testSh], {
      cwd: repoRoot,
      env: { PATH: process.env.PATH, HARBOR_VERIFIER_LOG_DIR: outDir },
      encoding: 'utf8',
    });
    assert.notEqual(missing.status, 0);
    assert.equal(existsSync(join(outDir, 'reward.json')), false);

    // Valid passing scorecard -> exit 0 and reward.json written
    const scorecardPath = join(dir, 'scorecard.json');
    writeFileSync(scorecardPath, JSON.stringify({
      version: 1,
      schema: 'pip-episode-scorecard/v1',
      episode: { id: 'come-here', level: 'L0' },
      passed: true,
      status: 'pass',
      defects: [],
      coverage: { events: 9, missing: [] },
    }));
    const ok = spawnSync('bash', [testSh], {
      cwd: repoRoot,
      env: {
        PATH: process.env.PATH,
        CRAFTMAX_CURRICULUM_SCORECARD: scorecardPath,
        HARBOR_VERIFIER_LOG_DIR: outDir,
      },
      encoding: 'utf8',
    });
    assert.equal(ok.status, 0, ok.stderr);
    const reward = JSON.parse(readFileSync(join(outDir, 'reward.json'), 'utf8'));
    assert.equal(reward.task_id, 'come-here');
    assert.equal(reward.passed, true);
    assert.equal(reward.reward, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
