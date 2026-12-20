#!/usr/bin/env node
/**
 * Fail-closed offline evidence scorer for CraftMax L0-L7 Harbor curriculum tasks.
 *
 * Reads a trusted observer scorecard (`CRAFTMAX_CURRICULUM_SCORECARD` or `--scorecard`),
 * locates the exact requested episode ID, and atomically writes `reward.json` to
 * `--output` or `<HARBOR_VERIFIER_LOG_DIR|/logs/verifier>/reward.json`.
 *
 * Refuses (exits non-zero without writing reward.json) on missing/symlink/oversized/malformed
 * input, missing episode ID, invalid schema, or pre-existing/symlink output path.
 */
import { lstatSync, mkdirSync, openSync, readFileSync, realpathSync, writeFileSync, closeSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

const MAX_SCORECARD_BYTES = 4 * 1024 * 1024;
const EPISODE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

function assertRegularFile(filePath, label) {
  let stat;
  try {
    stat = lstatSync(filePath);
  } catch (err) {
    throw new Error(`${label} not found: ${filePath} (${err.code || err.message})`);
  }
  if (stat.isSymbolicLink()) {
    throw new Error(`${label} must not be a symlink: ${filePath}`);
  }
  if (!stat.isFile()) {
    throw new Error(`${label} must be a regular file: ${filePath}`);
  }
  if (stat.size > MAX_SCORECARD_BYTES) {
    throw new Error(`${label} exceeds ${MAX_SCORECARD_BYTES} bytes: ${stat.size}`);
  }
  return stat;
}

function extractEpisodeEntry(data, episodeId) {
  if (!data || typeof data !== 'object') {
    throw new Error('Scorecard JSON must be an object or array');
  }
  if (Array.isArray(data)) {
    return data.find((row) => (row?.episode?.id ?? row?.id) === episodeId) ?? null;
  }
  if (Array.isArray(data.episodes)) {
    return data.episodes.find((row) => (row?.episode?.id ?? row?.id) === episodeId) ?? null;
  }
  if ((data.episode?.id ?? data.id) === episodeId) {
    return data;
  }
  return null;
}

function normalizeEpisodeVerdict(entry, episodeId) {
  if (!entry || typeof entry !== 'object') {
    throw new Error(`Episode "${episodeId}" not found in scorecard`);
  }

  if (entry.schema !== undefined && entry.schema !== 'pip-episode-scorecard/v1') {
    throw new Error(`Unsupported scorecard schema for "${episodeId}": ${entry.schema}`);
  }

  if (entry.schema === 'pip-episode-scorecard/v1') {
    if (entry.version !== 1) {
      throw new Error(`Unsupported pip-episode-scorecard version: ${entry.version}`);
    }
    if (typeof entry.passed !== 'boolean') {
      throw new Error(`Episode "${episodeId}" missing boolean "passed" field`);
    }
    const missing = Array.isArray(entry.coverage?.missing)
      ? entry.coverage.missing
      : (Array.isArray(entry.missing) ? entry.missing : null);
    if (!Array.isArray(entry.defects) || !Array.isArray(missing)) {
      throw new Error(`Episode "${episodeId}" missing defects or coverage.missing arrays`);
    }
    const status = typeof entry.status === 'string' ? entry.status : (entry.passed ? 'pass' : 'fail');
    const passed = entry.passed === true && entry.defects.length === 0 && missing.length === 0 && status === 'pass';
    const reward = passed ? 1 : 0;
    return {
      version: 1,
      schema: 'craftmax-harbor-reward/v1',
      task_id: episodeId,
      level: entry.episode?.level ?? null,
      passed,
      reward,
      status,
      defect_count: entry.defects.length,
      missing_count: missing.length,
      sub_rewards: {
        no_defects: entry.defects.length === 0 ? 1 : 0,
        complete_evidence: missing.length === 0 ? 1 : 0,
        passed: passed ? 1 : 0,
      },
    };
  }

  if (typeof entry.passed !== 'boolean') {
    throw new Error(`Episode "${episodeId}" missing boolean "passed" field`);
  }
  const rawScore = entry.reward ?? entry.score;
  let reward;
  if (rawScore !== undefined) {
    if (typeof rawScore !== 'number' || !Number.isFinite(rawScore) || rawScore < 0 || rawScore > 1) {
      throw new Error(`Episode "${episodeId}" has invalid numeric reward/score: ${rawScore}`);
    }
    reward = entry.passed ? rawScore : Math.min(rawScore, 0);
  } else {
    reward = entry.passed ? 1 : 0;
  }
  const status = typeof entry.status === 'string' ? entry.status : (entry.passed ? 'pass' : 'fail');
  return {
    version: 1,
    schema: 'craftmax-harbor-reward/v1',
    task_id: episodeId,
    level: entry.level ?? entry.episode?.level ?? null,
    passed: entry.passed,
    reward,
    status,
    defect_count: Array.isArray(entry.defects) ? entry.defects.length : 0,
    missing_count: Array.isArray(entry.missing) ? entry.missing.length : 0,
    sub_rewards: {
      passed: entry.passed ? 1 : 0,
    },
  };
}

function writeExclusiveJson(outputPath, payload) {
  const absOut = resolve(outputPath);
  const parentDir = dirname(absOut);
  mkdirSync(parentDir, { recursive: true });

  const parentStat = lstatSync(parentDir);
  if (parentStat.isSymbolicLink() || !parentStat.isDirectory()) {
    throw new Error(`Output directory must be a real directory: ${parentDir}`);
  }
  try {
    const existing = lstatSync(absOut);
    if (existing) {
      throw new Error(`Refusing to overwrite existing output path: ${absOut}`);
    }
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }

  const fd = openSync(absOut, 'wx', 0o600);
  try {
    writeFileSync(fd, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  } finally {
    closeSync(fd);
  }
  return absOut;
}

export function scoreCurriculumEpisode({ episodeId, scorecardPath, outputPath, outputDir }) {
  if (!episodeId || !EPISODE_ID_RE.test(episodeId)) {
    throw new Error(`Invalid episode ID: "${episodeId ?? ''}"`);
  }
  if (!scorecardPath || typeof scorecardPath !== 'string' || !scorecardPath.trim()) {
    throw new Error('CRAFTMAX_CURRICULUM_SCORECARD (or --scorecard) is required');
  }
  const resolvedScorecard = resolve(scorecardPath);
  assertRegularFile(resolvedScorecard, 'Scorecard');

  let parsed;
  try {
    parsed = JSON.parse(readFileSync(resolvedScorecard, 'utf8'));
  } catch (err) {
    throw new Error(`Invalid scorecard JSON at ${resolvedScorecard}: ${err.message}`);
  }

  const entry = extractEpisodeEntry(parsed, episodeId);
  const verdict = normalizeEpisodeVerdict(entry, episodeId);
  const targetOutput = outputPath
    ? resolve(outputPath)
    : join(resolve(outputDir || process.env.HARBOR_VERIFIER_LOG_DIR || '/logs/verifier'), 'reward.json');

  const writtenPath = writeExclusiveJson(targetOutput, verdict);
  return { verdict, writtenPath };
}

function main(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      episode: { type: 'string' },
      scorecard: { type: 'string' },
      output: { type: 'string' },
      'output-dir': { type: 'string' },
    },
  });
  const scorecardPath = values.scorecard || process.env.CRAFTMAX_CURRICULUM_SCORECARD || '';
  const { verdict, writtenPath } = scoreCurriculumEpisode({
    episodeId: values.episode,
    scorecardPath,
    outputPath: values.output,
    outputDir: values['output-dir'],
  });
  console.log(`${verdict.task_id}: ${verdict.status} (reward=${verdict.reward}) -> ${writtenPath}`);
}

if (process.argv[1] && pathToFileURL(realpathSync(resolve(process.argv[1]))).href === import.meta.url) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`score-curriculum-episode: ${err.message}`);
    process.exitCode = 1;
  }
}
