#!/usr/bin/env node
/**
 * Pip feedback loop (Node 22+).
 *   node evals/pip-e2e/loop.mjs --fixture --output-dir /absolute/private/output
 *   node evals/pip-e2e/loop.mjs --output-dir /absolute/private/output [--file-issues]
 *
 * Live runs fetch origin/main and use a detached, disposable git worktree. They
 * install driver/connector deps there; never reset or run the caller's checkout.
 * Fixture runs explicitly use the current source (including uncommitted edits),
 * never file issues and never read/write the live baseline. run.mjs must write
 * evidence JSON at --output; judge.mjs reads --input and writes --output.
 *
 * compareScorecards(current, prior|null) returns one record per failing
 * scenario/class, comparing scores only within that exact pair. A decrease in
 * any dimension is a regression; changed reasons/evidence are new evidence.
 * reconcileFeedback(current, prior, {issueApi, repo}) accepts an injected API:
 *   list(): all issues including CLOSED, across all pages
 *   create({title,body}), comment(number,body), reopen(number), get(number)
 * get() returns {number,state,body,comments:[{body}]}; mutations are read back.
 * With no injection, gh CLI implements this interface. Closed issues are reused,
 * not duplicated: only a regression/new evidence reopens them. Unchanged failures
 * and already-posted evidence do not produce daily comments.
 *
 * live-previous.json is atomically replaced only after the entire run succeeds.
 * It retains scores and evidence DIGESTS, not private reasons/transcripts/model
 * config. sanitized-summary.json is the only Actions-uploadable artifact; raw
 * evidence/scorecards stay private. The baseline is safe to cache, not a recording.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { requireCompleteSuite, SCENARIO_IDS } from './suite.mjs';
const execFileAsync = promisify(execFile);
export const FAILURE_CLASSES = Object.freeze([
  'spatial_planning', 'creative_support', 'ws_disconnect', 'hud_latency',
  'goal_reconciliation', 'missing_skill',
]);
export const SCORE_KEYS = Object.freeze([
  'structural_coherence', 'groundedness', 'responsiveness', 'zero_disconnects', 'goal_adherence',
]);
const DIGEST_REASON = 'Private evidence omitted; digest only.';
const stable = value => JSON.stringify(value, function (_key, item) {
  return item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item;
});
const digest = value => createHash('sha256').update(stable(value)).digest('hex');
const markerFor = (id, failureClass) => `<!-- pip-e2e:${failureClass}:${Buffer.from(id).toString('base64url')} -->`;
const evidenceMarker = hash => `<!-- pip-e2e-evidence:${hash} -->`;

export function validateScorecard(card) {
  if (card?.version !== 1 || !['live', 'fixture'].includes(card.mode)
    || !/^[0-9a-f]{40,64}$/.test(card.commit ?? '')
    || typeof card.judge?.provider !== 'string' || typeof card.judge?.model !== 'string'
    || typeof card.passed !== 'boolean' || !Array.isArray(card.scenarios) || !card.scenarios.length) {
    throw new Error('Invalid Pip scorecard header');
  }
  const ids = new Set();
  for (const scenario of card.scenarios) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(scenario.id ?? '') || ids.has(scenario.id)
      || typeof scenario.passed !== 'boolean' || !Array.isArray(scenario.failures)) {
      throw new Error('Invalid or duplicate Pip scenario');
    }
    ids.add(scenario.id);
    if (SCORE_KEYS.some(key => !Number.isFinite(scenario.scores?.[key]) || scenario.scores[key] < 0)) {
      throw new Error(`Invalid scores for ${scenario.id}`);
    }
    for (const failure of scenario.failures) {
      if (!FAILURE_CLASSES.includes(failure.class) || typeof failure.reason !== 'string'
        || failure.evidence === undefined) throw new Error(`Invalid failure for ${scenario.id}`);
    }
    if (scenario.passed !== (scenario.failures.length === 0)) throw new Error('Inconsistent scenario verdict');
  }
  if (card.passed !== card.scenarios.every(s => s.passed)) throw new Error('Inconsistent scorecard verdict');
  requireCompleteSuite(card.scenarios);
  return card;
}

function classEvidence(scenario, failureClass) {
  if(scenario.evidenceDigests?.[failureClass])return scenario.evidenceDigests[failureClass];
  const failures = scenario.failures.filter(f => f.class === failureClass);
  if (failures.length === 1 && failures[0].reason === DIGEST_REASON
    && /^sha256:[0-9a-f]{64}$/.test(failures[0].evidence)) return failures[0].evidence.slice(7);
  return digest(failures.map(({ reason, evidence }) => ({ reason, evidence }))
    .sort((a, b) => stable(a).localeCompare(stable(b))));
}

// Resolve citations before digesting: pointer text/model paraphrases are not observations.
export function bindEvidence(card,evidence) {
  // Canonicalize each fresh scenario's FULL trace before resolving citations:
  // preserve causal relationships without coupling independently owned worlds.
  const names=new Map();
  const canonical=(value,key='')=>{
    if(typeof value==='string'){
      const family=['id','task','requestId'].includes(key)?'request'
        :['owner','player'].includes(key)?'player'
        :['body','thread','workspaceId'].includes(key)?key:null;
      if(!family||SCENARIO_IDS.includes(value))return value;
      if(!names.has(family))names.set(family,new Map());
      const table=names.get(family);
      if(!table.has(value))table.set(value,`${family}:${table.size+1}`);
      return table.get(value);
    }
    if(Array.isArray(value))return value.map(item=>canonical(item));
    if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value)
      .map(([field,item])=>[field,
        // Notification seq is connection-local, not a task/request identity.
        // Preserve trace order and all domain data (including data.seq).
        ['at','startedAt','finishedAt'].includes(field) || (key==='params'&&field==='seq')
          ? null:canonical(item,field)]));
    return value;
  };
  const observationsByRun=canonical(Array.isArray(evidence.scenarios)?{...evidence,scenarios:[]}:evidence);
  if(Array.isArray(evidence.scenarios))observationsByRun.scenarios=evidence.scenarios.map(scenario=>{
    names.clear();
    return canonical(scenario);
  });
  for(const scenario of card.scenarios){
    scenario.evidenceDigests={};
    for(const failureClass of new Set(scenario.failures.map(f=>f.class))){
      const pointers=[...new Set(scenario.failures.filter(f=>f.class===failureClass).flatMap(f=>f.evidence))].sort();
      // Preserve relative order among cited events, not absolute trace offsets:
      // unrelated inserted notifications must not change the failure identity.
      const eventKey=pointer=>pointer.match(/^(\/scenarios\/\d+\/trace)\/(\d+)(?=\/|$)/);
      const citedEvents=new Map();
      for(const pointer of pointers){
        const match=typeof pointer==='string'&&eventKey(pointer);
        if(!match)continue;
        if(!citedEvents.has(match[1]))citedEvents.set(match[1],new Set());
        citedEvents.get(match[1]).add(Number(match[2]));
      }
      const eventRanks=new Map([...citedEvents].map(([path,indices])=>[path,[...indices].sort((a,b)=>a-b)]));
      const observations=pointers.map(pointer=>{
        if(typeof pointer!=='string'||!pointer.startsWith('/'))throw Error('Invalid evidence citation');
        let value=observationsByRun;
        for(const segment of pointer.slice(1).split('/')){
          const key=segment.replaceAll('~1','/').replaceAll('~0','~');
          if(!value||typeof value!=='object'||!Object.hasOwn(value,key))throw Error('Dangling evidence citation');
          value=value[key];
        }
        const location=pointer.replace(/^\/scenarios\/\d+/,`/scenario/${scenario.id}`).replace(/(\/trace)\/\d+(?=\/|$)/g,'$1/event');
        const match=eventKey(pointer);
        return {location,value,...(match?{order:eventRanks.get(match[1]).indexOf(Number(match[2]))}:{})};
      });
      // Rebase identities on the cited graph, in event/location order. The full
      // trace pass preserves relationships, but unrelated earlier requests must
      // not renumber the identities retained in this failure's observations.
      names.clear();
      observations.sort((a,b)=>a.location.localeCompare(b.location)||(a.order??-1)-(b.order??-1));
      for(const observation of observations){
        const field=observation.location.split('/').at(-1).replaceAll('~1','/').replaceAll('~0','~');
        observation.value=canonical(observation.value,field);
      }
      scenario.evidenceDigests[failureClass]=digest(observations.sort((a,b)=>stable(a).localeCompare(stable(b))));
    }
  }
  return card;
}
export function compareScorecards(current, prior = null) {
  validateScorecard(current);
  if (prior) {
    validateScorecard(prior);
    if (prior.mode !== current.mode) throw new Error('Cannot compare fixture and live scorecards');
  }
  const before = new Map((prior?.scenarios ?? []).map(s => [s.id, s]));
  return current.scenarios.flatMap(scenario => [...new Set(scenario.failures.map(f => f.class))].sort().map(failureClass => {
    const previous = before.get(scenario.id);
    const existed = previous?.failures.some(f => f.class === failureClass) ?? false;
    const regressedScores = previous ? SCORE_KEYS.filter(key => scenario.scores[key] < previous.scores[key]) : [];
    return {
      scenario: scenario.id, class: failureClass,
      marker: markerFor(scenario.id, failureClass),
      scores: scenario.scores,
      newFailure: !existed,
      regression: Boolean(previous && (!existed || regressedScores.length)),
      regressedScores,
      newEvidence: !existed || classEvidence(scenario, failureClass) !== classEvidence(previous, failureClass),
      evidenceDigest: classEvidence(scenario, failureClass),
      // Include scores, but not commit: a new main SHA alone is not new evidence.
      fingerprint: digest({ evidence: classEvidence(scenario, failureClass), scores: scenario.scores }),
    };
  }));
}

async function command(file, args, options = {}) {
  // Never stream provider output or environment to Actions. Errors intentionally
  // omit stdout/stderr, which may contain private runtime configuration.
  try {
    return await execFileAsync(file, args, { maxBuffer: 16 * 1024 * 1024, timeout: 35 * 60_000, ...options });
  } catch (error) {
    throw Object.assign(new Error(`${file} ${args[0] ?? ''} failed (${error.code ?? error.signal ?? 'unknown'})`), { exitCode: error.code });
  }
}

export function githubIssueApi({ repo, exec = command } = {}) {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo ?? '')) throw new Error('Expected GitHub owner/repo');
  const api = async args => JSON.parse((await exec('gh', ['api', ...args])).stdout);
  return {
    async list() {
      // REST pagination includes CLOSED issues. Search API/--limit can silently
      // truncate old markers and create duplicate repair tickets.
      const pages = await api([`repos/${repo}/issues?state=all&per_page=100`, '--paginate', '--slurp']);
      return pages.flat().filter(issue => !issue.pull_request);
    },
    async get(number) {
      const [issue, pages] = await Promise.all([
        api([`repos/${repo}/issues/${number}`]),
        api([`repos/${repo}/issues/${number}/comments?per_page=100`, '--paginate', '--slurp']),
      ]);
      return { ...issue, comments: pages.flat() };
    },
    async create({ title, body }) {
      return api([`repos/${repo}/issues`, '--method', 'POST', '-f', `title=${title}`, '-f', `body=${body}`]);
    },
    async comment(number, body) {
      return api([`repos/${repo}/issues/${number}/comments`, '--method', 'POST', '-f', `body=${body}`]);
    },
    async reopen(number) {
      return api([`repos/${repo}/issues/${number}`, '--method', 'PATCH', '-f', 'state=open']);
    },
  };
}

/** No private reason/evidence content is published to GitHub. */
export async function reconcileFeedback(current, prior = null, { issueApi, repo } = {}) {
  validateScorecard(current);
  if (current.mode !== 'live') throw new Error('Fixture feedback cannot file repair issues');
  const changes = compareScorecards(current, prior);
  const api = issueApi ?? githubIssueApi({ repo });
  const issues = await api.list();
  const results = [];
  for (const change of changes) {
    const matches = issues.filter(issue => (issue.body ?? '').includes(change.marker));
    // Prefer an existing OPEN ticket, then the oldest closed one. Never create
    // another ticket if old installations already contain duplicate markers.
    matches.sort((a, b) => Number(b.state.toLowerCase() === 'open') - Number(a.state.toLowerCase() === 'open') || a.number - b.number);
    let issue = matches[0];
    const stamp = evidenceMarker(change.fingerprint);
    if (issue) {
      issue = await api.get(issue.number);
      const alreadyPosted = [issue.body, ...(issue.comments ?? []).map(c => c.body)].some(body => body?.includes(stamp));
      if (alreadyPosted && issue.state.toLowerCase() === 'closed' && change.regression) {
        // A recurrence after a passing baseline may reproduce the same evidence.
        // Reopen the old ticket, without reposting its identical evidence body.
        await api.reopen(issue.number);
        if ((await api.get(issue.number)).state.toLowerCase() !== 'open') throw new Error('Reopen was not verified');
        results.push({ ...change, action: 'reopened', issue: issue.number });
        continue;
      }
      if (alreadyPosted || (!change.newFailure && !change.regression && !change.newEvidence)) {
        results.push({ ...change, action: 'unchanged', issue: issue.number });
        continue;
      }
    }
    const body = [change.marker, stamp,
      `Pip E2E live failure: **${change.class}** / **${change.scenario}**`,
      `Commit: ${current.commit}`,
      `Scores: ${stable(change.scores)}`,
      `Regression: ${change.regression}; decreased dimensions: ${change.regressedScores.join(', ') || 'none'}.`,
      `Evidence SHA-256: ${change.evidenceDigest}`,
      'Private evidence is retained on the opted-in runner; no transcript/configuration is attached.',
    ].join('\n\n');
    let action;
    if (issue) {
      if (issue.state.toLowerCase() === 'closed') await api.reopen(issue.number);
      await api.comment(issue.number, body);
      action = 'commented';
    } else {
      issue = await api.create({ title: `Pip E2E: ${change.class} / ${change.scenario}`, body });
      issues.push(issue);
      action = 'created';
    }
    const verified = await api.get(issue.number);
    if (verified.state.toLowerCase() !== 'open'
      || ![verified.body, ...(verified.comments ?? []).map(c => c.body)].some(text => text?.includes(stamp))) {
      throw new Error(`Issue #${issue.number} mutation was not verified`);
    }
    results.push({ ...change, action, issue: issue.number });
  }
  return results;
}

function baselineProjection(card) {
  return { version: 1, mode: card.mode, commit: card.commit, passed: card.passed,
    judge: { provider: 'withheld', model: 'withheld' }, scenarios: card.scenarios.map(s => ({
    id: s.id, passed: s.passed, scores: Object.fromEntries(SCORE_KEYS.map(key => [key, s.scores[key]])),
    evidenceDigests: s.evidenceDigests,
    failures: [...new Set(s.failures.map(f => f.class))].sort().map(failureClass => ({
      class: failureClass, reason: DIGEST_REASON, evidence: `sha256:${classEvidence(s, failureClass)}`,
    })),
  })) };
}
async function atomicJson(path, data) {
  const temp = `${path}.${randomUUID()}.tmp`;
  try { await writeFile(temp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 }); await rename(temp, path); }
  finally { await rm(temp, { force: true }); }
}
async function optionalJson(path) {
  try { return JSON.parse(await readFile(path, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

/** exec(file,args,{cwd}) is injectable for subprocess-error and isolation tests. */
export async function runLoop({ fixture = false, outputDir, fileIssues = false,
  repoDir = resolve(fileURLToPath(new URL('../..', import.meta.url))),
  repo = process.env.GITHUB_REPOSITORY ?? 'softmax-universe/craftmax', issueApi, exec = command } = {}) {
  if (!outputDir || !isAbsolute(outputDir)) throw new Error('--output-dir must be absolute');
  if (fixture && fileIssues) throw new Error('--fixture cannot be combined with --file-issues');
  await mkdir(outputDir, { recursive: true, mode: 0o700 });
  const lock = join(outputDir, '.loop-lock');
  await mkdir(lock); // Fail closed on concurrent invocations; never steal a lock.
  let temporary, worktree;
  const baseline = join(outputDir, 'live-previous.json');
  try {
    let source = repoDir;
    let commit;
    if (!fixture) {
      await exec('git', ['fetch', '--no-tags', 'origin', 'main'], { cwd: repoDir });
      commit = (await exec('git', ['rev-parse', 'FETCH_HEAD'], { cwd: repoDir })).stdout.trim();
      temporary = await mkdtemp(join(tmpdir(), 'pip-e2e-loop-'));
      worktree = join(temporary, 'source');
      await exec('git', ['worktree', 'add', '--detach', worktree, commit], { cwd: repoDir });
      source = worktree;
      for (const prefix of ['driver', 'connector']) {
        await exec('npm', ['--prefix', prefix, 'ci', '--no-audit', '--no-fund'], { cwd: source });
      }
    } else {
      commit = (await exec('git', ['rev-parse', 'HEAD'], { cwd: repoDir })).stdout.trim();
    }
    const prior = fixture ? null : await optionalJson(baseline);
    if (prior) { validateScorecard(prior); if (prior.mode !== 'live') throw new Error('Baseline must be live'); }
    const runDir = join(outputDir, 'runs', `${fixture ? 'fixture' : 'live'}-${randomUUID()}`);
    await mkdir(runDir, { recursive: true, mode: 0o700 });
    const evidencePath = join(runDir, 'evidence.json');
    const scorecardPath = join(runDir, 'scorecard.json');
    await exec(process.execPath, ['evals/pip-e2e/run.mjs', ...(fixture ? ['--fixture'] : []), '--output', evidencePath], { cwd: source });
    let judgeVerdictFailure = false;
    try {
      await exec(process.execPath, ['evals/pip-e2e/judge.mjs', '--input', evidencePath, '--output', scorecardPath], { cwd: source });
    } catch (error) {
      // judge.mjs reserves 1 for a written, valid failing scorecard; 2 (or a
      // signal/other nonzero) is an operational error. Never treat missing or
      // malformed output as a verdict simply because the process returned 1.
      if ((error.exitCode ?? error.code) !== 1) throw error;
      judgeVerdictFailure = true;
    }
    const card = bindEvidence(validateScorecard(JSON.parse(await readFile(scorecardPath, 'utf8'))),JSON.parse(await readFile(evidencePath,'utf8')));
    if (judgeVerdictFailure && card.passed) throw new Error('Judge exit 1 contradicts passing scorecard');
    if (card.mode !== (fixture ? 'fixture' : 'live') || card.commit !== commit) throw new Error('Scorecard mode/commit does not match executed source');
    const changes = compareScorecards(card, prior);
    const feedback = fileIssues ? await reconcileFeedback(card, prior, { issueApi, repo }) : [];
    const sanitized = baselineProjection(card);
    await atomicJson(join(outputDir, 'sanitized-summary.json'), sanitized);
    // Worktree cleanup is part of success. A cleanup/process error must not
    // overwrite a previous valid baseline either.
    if (worktree) {
      await exec('git', ['worktree', 'remove', '--force', worktree], { cwd: repoDir });
      worktree = null;
    }
    if (!fixture) await atomicJson(baseline, sanitized);
    return { mode: card.mode, commit, passed: card.passed, evidencePath, scorecardPath, changes, feedback };
  } finally {
    try {
      if (worktree) await exec('git', ['worktree', 'remove', '--force', worktree], { cwd: repoDir });
    } finally {
      if (temporary) await rm(temporary, { recursive: true, force: true });
      await rm(lock, { recursive: true, force: true });
    }
  }
}

async function main(args) {
  const options = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--fixture') options.fixture = true;
    else if (args[i] === '--file-issues') options.fileIssues = true;
    else if (args[i] === '--output-dir' && args[i + 1]) options.outputDir = args[++i];
    else if (args[i] === '--help') {
      console.log('node evals/pip-e2e/loop.mjs [--fixture] --output-dir ABS [--file-issues]\nFixture: current source, no tickets/baseline. Live: isolated latest origin/main.');
      return;
    } else throw new Error(`Unknown or incomplete argument: ${args[i]}`);
  }
  const result = await runLoop(options);
  console.log(JSON.stringify(result));
  if (!result.passed) process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
}
