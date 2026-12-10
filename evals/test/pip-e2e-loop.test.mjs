import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm, access } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  bindEvidence, compareScorecards, reconcileFeedback, githubIssueApi, runLoop, SCORE_KEYS, FAILURE_CLASSES,
} from '../pip-e2e/loop.mjs';

import { SCENARIO_IDS } from '../pip-e2e/suite.mjs';
const exec = promisify(execFile);
const scores = value => Object.fromEntries(SCORE_KEYS.map(key => [key, value]));
function card({ id = SCENARIO_IDS[0], failureClass = 'spatial_planning', score = 1,
  evidence = ['/source'], reason = 'failed roof', mode = 'live', passed = false } = {}) {
  return {
    version: 1, mode, commit: 'a'.repeat(40), judge: { provider: 'test', model: 'test' },
    scenarios: SCENARIO_IDS.map(sid=>({ id:sid, passed: sid===id?passed:true, scores: scores(sid===id?score:5),
      failures: sid===id&&!passed ? [{ class: failureClass, reason, evidence }] : [] })), passed,
  };
}
function issueStore(initial = []) {
  const issues = structuredClone(initial);
  const calls = [];
  return {
    issues, calls,
    async list() { calls.push('list'); return structuredClone(issues); },
    async get(number) { calls.push(['get', number]); return structuredClone(issues.find(i => i.number === number)); },
    async create({ title, body }) {
      calls.push('create');
      const issue = { number: issues.length + 1, title, body, state: 'open', comments: [] };
      issues.push(issue); return structuredClone(issue);
    },
    async comment(number, body) { calls.push('comment'); issues.find(i => i.number === number).comments.push({ body }); },
    async reopen(number) { calls.push('reopen'); issues.find(i => i.number === number).state = 'open'; },
  };
}

test('notification envelope sequence noise does not reopen or comment unchanged failures',async()=>{
  const captured=seq=>({scenarios:[{id:SCENARIO_IDS[0],trace:[{type:'body_state',
    params:{seq,body:'h_one',data:{pos:{x:1,y:78,z:1},task:'request-1',seq:7}}}]}]});
  const make=evidence=>bindEvidence(card({evidence:['/scenarios/0/trace/0']}),evidence);
  const before=make(captured(51)), now=make(captured(52));
  assert.equal(compareScorecards(now,before)[0].newEvidence,false);
  const api=issueStore();await reconcileFeedback(before,null,{issueApi:api});
  api.issues[0].state='closed';
  assert.equal((await reconcileFeedback(now,before,{issueApi:api}))[0].action,'unchanged');
  assert.equal(api.issues[0].state,'closed');
  assert.equal(api.issues[0].comments.length,0);
  const changed=captured(53);changed.scenarios[0].trace[0].params.data.pos.x=2;
  assert.equal(compareScorecards(make(changed),before)[0].newEvidence,true);
  const domain=captured(53);domain.scenarios[0].trace[0].params.data.seq=8;
  assert.equal(compareScorecards(make(domain),before)[0].newEvidence,true);
});

test('earlier scenario activity cannot renumber unchanged later failure evidence',async()=>{
  const evidence={scenarios:SCENARIO_IDS.map(id=>({id,trace:[
    {type:'action_request',id:`request-${id}`,params:{body:`body-${id}`}},
    {type:'action_receipt',id:`request-${id}`,result:{code:'stuck'}},
  ]}))};
  const make=e=>bindEvidence(card({id:SCENARIO_IDS[1],evidence:['/scenarios/1/trace']}),e);
  const before=make(evidence),changed=structuredClone(evidence);
  changed.scenarios[0].trace.unshift({type:'action_request',id:'unrelated',params:{body:'unrelated-body'}});
  const after=make(changed);
  assert.equal(compareScorecards(after,before)[0].newEvidence,false);
  const api=issueStore();await reconcileFeedback(before,null,{issueApi:api});api.issues[0].state='closed';
  assert.equal((await reconcileFeedback(after,before,{issueApi:api}))[0].action,'unchanged');
  assert.equal(api.issues[0].state,'closed');assert.equal(api.issues[0].comments.length,0);
  changed.scenarios[1].trace[1].id='foreign-request';
  assert.equal(compareScorecards(make(changed),before)[0].newEvidence,true);
});

test('uncited same-scenario actions cannot renumber cited request/receipt identities',async()=>{
  const id=SCENARIO_IDS[0];
  const request={type:'action_request',id:'A',params:{body:'pip'}};
  const receipt={type:'action_receipt',id:'A',result:{code:'stuck'}};
  const make=(trace,indices,scalar=false)=>bindEvidence(card({id,evidence:indices.map(n=>
    `/scenarios/0/trace/${n}${scalar?'/id':''}`)}),{scenarios:[{id,trace}]});
  for(const scalar of [false,true]){
    const before=make([request,receipt],[0,1],scalar);
    const trace=[{type:'action_request',id:'X',params:{body:'unrelated'}},
      {...request,id:'B'},{...receipt,id:'B'}];
    const after=make(trace,[1,2],scalar);
    assert.equal(compareScorecards(after,before)[0].newEvidence,false);
    const api=issueStore();await reconcileFeedback(before,null,{issueApi:api});api.issues[0].state='closed';
    assert.equal((await reconcileFeedback(after,before,{issueApi:api}))[0].action,'unchanged');
    assert.equal(api.issues[0].comments.length,0);assert.equal(api.issues[0].state,'closed');
    trace[2].id='X';
    assert.equal(compareScorecards(make(trace,[1,2],scalar),before)[0].newEvidence,true,
      'a receipt from a different request must remain distinct');
  }
});

test('cited clear/pivot order changes reopen feedback, unrelated insertions do not',async()=>{
  const id='goal_pivot_reconciliation',index=SCENARIO_IDS.indexOf(id);
  const clear={type:'action_request',id:'clear-1',method:'mc.clear_area',params:{body:'h_pip'}};
  const pivot={type:'prompt_sent',text:'Stop clearing and build a house',at:20};
  const make=(trace,indices)=>bindEvidence(card({id,failureClass:'goal_reconciliation',
    evidence:indices.map(n=>`/scenarios/${index}/trace/${n}`)}),
    {scenarios:SCENARIO_IDS.map(sid=>({id:sid,trace:sid===id?trace:[]}))});
  const before=make([clear,pivot],[0,1]);
  const noise=make([{type:'body_state'},clear,pivot],[1,2]);
  assert.equal(compareScorecards(noise,before)[0].newEvidence,false);
  const after=make([pivot,{...clear,at:30}],[0,1]);
  assert.equal(compareScorecards(after,before)[0].newEvidence,true);
  const api=issueStore();await reconcileFeedback(before,null,{issueApi:api});
  api.issues[0].state='closed';
  await reconcileFeedback(after,before,{issueApi:api});
  assert.equal(api.issues.length,1);assert.equal(api.issues[0].state,'open');
  assert.equal(api.issues[0].comments.length,1);
});

test('comparison joins scenario IDs and failure classes, never array position', () => {
  const prior = card({ id: SCENARIO_IDS[1], score: 9 });
  const current = card({ score: 2 });
  // This is a new failure on a previously passing ID, regardless of array order.
  prior.scenarios.reverse();
  assert.equal(compareScorecards(current, prior)[0].newFailure, true);
  assert.equal(compareScorecards(current, prior)[0].regression, true);
  const changedClass = card({ failureClass: 'creative_support', score: 9 });
  const change = compareScorecards(current, changedClass)[0];
  assert.equal(change.newFailure, true);
  assert.equal(change.regression, true);
  assert.equal(change.newEvidence, true);
});

test('comparison detects any lower dimension for the same class, unchanged evidence is stable', () => {
  const before = card({ score: 3 });
  const now = structuredClone(before);
  now.scenarios[0].scores.responsiveness = 2;
  const result = compareScorecards(now, before)[0];
  assert.equal(result.regression, true);
  assert.deepEqual(result.regressedScores, ['responsiveness']);
  assert.equal(result.newEvidence, false);
  assert.equal(compareScorecards(before, before)[0].regression, false);
});

test('reject malformed cards and fixture/live baseline mixing', () => {
  assert.throws(() => compareScorecards(card(), card({ mode: 'fixture' })), /fixture and live/);
  const malformed = card();
  malformed.scenarios.push(malformed.scenarios[0]);
  assert.throws(() => compareScorecards(malformed), /duplicate/);
  assert.throws(() => compareScorecards(card({ failureClass: 'unknown' })), /Invalid failure/);
});

test('first failure creates one ticket; repeat and receiver restart deduplicate', async () => {
  const api = issueStore();
  const current = card();
  assert.equal((await reconcileFeedback(current, null, { issueApi: api }))[0].action, 'created');
  assert.equal((await reconcileFeedback(current, current, { issueApi: api }))[0].action, 'unchanged');
  assert.equal((await reconcileFeedback(current, null, { issueApi: api }))[0].action, 'unchanged');
  assert.equal(api.issues.length, 1);
  assert.equal(api.calls.filter(c => c === 'create').length, 1);
  assert.equal(api.calls.filter(c => c === 'comment').length, 0);
  assert.ok(!api.issues[0].body.includes('private trace'));
  assert.ok(!api.issues[0].body.includes('failed roof'));
});

test('unchanged failure on a new commit does not comment; new evidence comments once', async () => {
  const api = issueStore();
  const before = card();
  await reconcileFeedback(before, null, { issueApi: api });
  const unchanged = structuredClone(before);
  unchanged.commit = 'b'.repeat(40);
  assert.equal((await reconcileFeedback(unchanged, before, { issueApi: api }))[0].action, 'unchanged');
  const now = card({ evidence: ['new private trace'] });
  assert.equal((await reconcileFeedback(now, before, { issueApi: api }))[0].action, 'commented');
  assert.equal((await reconcileFeedback(now, before, { issueApi: api }))[0].action, 'unchanged');
  assert.equal(api.issues[0].comments.length, 1);
});

test('score regression comments existing ticket; improvement alone does not', async () => {
  const api = issueStore();
  const before = card({ score: 3 });
  await reconcileFeedback(before, null, { issueApi: api });
  const better = card({ score: 4 });
  assert.equal((await reconcileFeedback(better, before, { issueApi: api }))[0].action, 'unchanged');
  const worse = card({ score: 2 });
  assert.equal((await reconcileFeedback(worse, before, { issueApi: api }))[0].action, 'commented');
  assert.equal(api.issues.length, 1);
});

test('closed issues reconcile without duplicates; unchanged stays closed, new evidence reopens', async () => {
  const api = issueStore();
  const before = card();
  await reconcileFeedback(before, null, { issueApi: api });
  api.issues[0].state = 'closed';
  assert.equal((await reconcileFeedback(before, before, { issueApi: api }))[0].action, 'unchanged');
  assert.equal(api.issues[0].state, 'closed');
  const now = card({ evidence: ['new trace'] });
  assert.equal((await reconcileFeedback(now, before, { issueApi: api }))[0].action, 'commented');
  assert.equal(api.issues[0].state, 'open');
  assert.equal(api.issues.length, 1);
});

test('a recurrence after passing reopens same evidence without duplicate comment', async () => {
  const api = issueStore();
  const current = card();
  await reconcileFeedback(current, null, { issueApi: api });
  api.issues[0].state = 'closed';
  assert.equal((await reconcileFeedback(current, card({ passed: true }), { issueApi: api }))[0].action, 'reopened');
  assert.equal(api.issues.length, 1);
  assert.equal(api.issues[0].comments.length, 0);
});

test('one marker per class/scenario, duplicate failures group into one ticket', async () => {
  const api = issueStore();
  const current = card();
  current.scenarios[0].failures.push(...FAILURE_CLASSES.map(failureClass => ({
    class: failureClass, reason: failureClass, evidence: ['trace'],
  })));
  current.scenarios[1]={...structuredClone(current.scenarios[0]),id:SCENARIO_IDS[1]};
  await reconcileFeedback(current, null, { issueApi: api });
  assert.equal(api.issues.length, FAILURE_CLASSES.length * 2);
  await reconcileFeedback(current, current, { issueApi: api });
  assert.equal(api.issues.length, FAILURE_CLASSES.length * 2);
});

test('fixture filing is blocked before even listing issues', async () => {
  const api = issueStore();
  await assert.rejects(reconcileFeedback(card({ mode: 'fixture' }), null, { issueApi: api }), /Fixture/);
  assert.deepEqual(api.calls, []);
  await assert.rejects(runLoop({ fixture: true, fileIssues: true, outputDir: '/never-written' }), /cannot be combined/);
  await assert.rejects(runLoop({ outputDir: 'relative' }), /absolute/);
});

test('mutation must read back, not merely return successful status', async () => {
  const api = issueStore();
  const before = card();
  await reconcileFeedback(before, null, { issueApi: api });
  api.comment = async () => {};
  await assert.rejects(reconcileFeedback(card({ score: 0 }), before, { issueApi: api }), /not verified/);
});

test('gh CLI uses ALL-state paginated issues including closed page-two markers', async () => {
  const calls = [];
  const api = githubIssueApi({ repo: 'owner/repo', exec: async (file, args) => {
    calls.push({ file, args });
    if (args[1].includes('/comments')) return { stdout: JSON.stringify([[{ body: 'a' }], [{ body: 'b' }]]) };
    if (args[1].includes('state=all')) return { stdout: JSON.stringify([
      [{ number: 1, pull_request: {}, state: 'open' }], [{ number: 2, body: 'marker', state: 'closed' }],
    ]) };
    return { stdout: JSON.stringify({ number: 2, state: 'closed', body: 'marker' }) };
  } });
  assert.deepEqual((await api.list()).map(i => i.number), [2]);
  assert.deepEqual((await api.get(2)).comments.map(c => c.body), ['a', 'b']);
  assert.ok(calls.every(c => c.file === 'gh'));
  assert.ok(calls[0].args.includes('--paginate'));
  assert.ok(calls[0].args.includes('--slurp'));
});

// These subprocess tests use a deliberately SYNTHETIC git repository: they prove
// loop orchestration/baseline custody, not real Paper/AIDE/model performance.
async function repository(t) {
  const root = await mkdtemp(join(tmpdir(), 'pip-loop-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const repo = join(root, 'caller');
  const remote = join(root, 'remote.git');
  const outputDir = join(root, 'output');
  await mkdir(repo);
  await exec('git', ['init', '--bare', remote]);
  await exec('git', ['init', '--initial-branch=main'], { cwd: repo });
  await exec('git', ['config', 'user.email', 'test@example.invalid'], { cwd: repo });
  await exec('git', ['config', 'user.name', 'Loop Test'], { cwd: repo });
  await mkdir(join(repo, 'evals', 'pip-e2e'), { recursive: true });
  const runSource = `import {writeFileSync} from 'node:fs';
const args=process.argv.slice(2);
writeFileSync(args[args.indexOf('--output')+1], JSON.stringify({mode:args.includes('--fixture')?'fixture':'live',source:'tracked'}));\n`;
  const judgeSource = `import {readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const args=process.argv.slice(2), evidence=JSON.parse(readFileSync(args[args.indexOf('--input')+1]));
const card=${JSON.stringify(card())};
card.mode=evidence.mode; card.commit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
writeFileSync(args[args.indexOf('--output')+1], JSON.stringify(card));\n`;
  await writeFile(join(repo, 'evals', 'pip-e2e', 'run.mjs'), runSource);
  await writeFile(join(repo, 'evals', 'pip-e2e', 'judge.mjs'), judgeSource);
  for (const prefix of ['driver', 'connector']) {
    await mkdir(join(repo, prefix));
    await writeFile(join(repo, prefix, 'package.json'), JSON.stringify({ name: `loop-test-${prefix}`, version: '1.0.0' }));
    await exec('npm', ['--prefix', prefix, 'install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: repo });
  }
  await exec('git', ['add', '.'], { cwd: repo });
  await exec('git', ['commit', '-m', 'synthetic orchestration test'], { cwd: repo });
  await exec('git', ['remote', 'add', 'origin', remote], { cwd: repo });
  await exec('git', ['push', 'origin', 'main'], { cwd: repo });
  return { root, repo, outputDir, runSource };
}

test('live runs fetched main in isolated worktree, leaves dirty caller untouched, caches digests only', async t => {
  const { repo, outputDir, runSource } = await repository(t);
  const callerRun = join(repo, 'evals', 'pip-e2e', 'run.mjs');
  await writeFile(callerRun, `${runSource}\nthrow new Error('dirty caller must not run live');\n`);
  const before = (await exec('git', ['status', '--porcelain'], { cwd: repo })).stdout;
  const calls = [];
  const realExec = async (file, args, options) => { calls.push({ file, args, cwd: options?.cwd }); return exec(file, args, options); };
  const result = await runLoop({ repoDir: repo, outputDir, exec: realExec });
  assert.equal(result.mode, 'live');
  assert.equal(JSON.parse(await readFile(result.evidencePath)).source, 'tracked');
  const children = calls.filter(call => call.args[0]?.startsWith('evals/pip-e2e/'));
  assert.equal(children.length, 2);
  assert.ok(children.every(call => call.cwd !== repo));
  assert.ok(calls.some(call => call.args.join(' ') === 'fetch --no-tags origin main'));
  assert.equal((await exec('git', ['status', '--porcelain'], { cwd: repo })).stdout, before);
  assert.equal((await exec('git', ['worktree', 'list', '--porcelain'], { cwd: repo })).stdout.split('worktree ').length, 2);
  const previous = JSON.parse(await readFile(join(outputDir, 'live-previous.json')));
  assert.ok(!JSON.stringify(previous).includes('private trace'));
  assert.equal(previous.judge.provider, 'withheld');
  assert.ok(previous.scenarios[0].evidenceDigests.spatial_planning);
  const second = await runLoop({ repoDir: repo, outputDir, exec: realExec });
  assert.equal(second.changes[0].newEvidence, false);
});

test('fixture explicitly executes edited current source; never touches existing live baseline', async t => {
  const { repo, outputDir, runSource } = await repository(t);
  await mkdir(outputDir);
  const baseline = join(outputDir, 'live-previous.json');
  await writeFile(baseline, 'invalid-live-baseline-is-not-even-read');
  await writeFile(join(repo, 'evals', 'pip-e2e', 'run.mjs'), runSource.replace("source:'tracked'", "source:'current-dirty-source'"));
  const result = await runLoop({ fixture: true, repoDir: repo, outputDir, exec });
  assert.equal(result.mode, 'fixture');
  assert.equal(JSON.parse(await readFile(result.evidencePath)).source, 'current-dirty-source');
  assert.equal(await readFile(baseline, 'utf8'), 'invalid-live-baseline-is-not-even-read');
});

test('run, judge, install and cleanup subprocess errors never overwrite live baseline', async t => {
  const { repo, outputDir } = await repository(t);
  await mkdir(outputDir);
  const baseline = join(outputDir, 'live-previous.json');
  const original = JSON.stringify(card());
  await writeFile(baseline, original);
  for (const stage of ['fetch', 'install', 'run', 'judge', 'cleanup']) {
    let failed = false;
    const failingExec = async (file, args, options) => {
      const matches = stage === 'fetch' ? args[0] === 'fetch'
        : stage === 'install' ? file === 'npm'
          : stage === 'cleanup' ? args[0] === 'worktree' && args[1] === 'remove'
            : args[0] === `evals/pip-e2e/${stage}.mjs`;
      if (matches && !failed) { failed = true; throw new Error(`injected ${stage} failure`); }
      return exec(file, args, options);
    };
    await assert.rejects(runLoop({ repoDir: repo, outputDir, exec: failingExec }), new RegExp(stage));
    assert.equal(await readFile(baseline, 'utf8'), original, stage);
    await assert.rejects(access(join(outputDir, '.loop-lock')), { code: 'ENOENT' });
  }
});

test('issue API failure preserves baseline so reconciliation can be retried', async t => {
  const { repo, outputDir } = await repository(t);
  await mkdir(outputDir);
  const baseline = join(outputDir, 'live-previous.json');
  const original = JSON.stringify(card({ passed: true }));
  await writeFile(baseline, original);
  await assert.rejects(runLoop({ repoDir: repo, outputDir, exec, fileIssues: true,
    issueApi: { list: async () => { throw new Error('GitHub offline'); } } }), /GitHub offline/);
  assert.equal(await readFile(baseline, 'utf8'), original);
});

test('judge exit 1 plus a valid failing scorecard is a verdict, not an operational error', async t => {
  const { repo, outputDir } = await repository(t);
  const verdictExec = async (file, args, options) => {
    const result = await exec(file, args, options);
    if (args[0] === 'evals/pip-e2e/judge.mjs') {
      throw Object.assign(new Error('failing verdict'), { code: 1 });
    }
    return result;
  };
  const result = await runLoop({ repoDir: repo, outputDir, exec: verdictExec });
  assert.equal(result.passed, false);
  const previous = JSON.parse(await readFile(join(outputDir, 'live-previous.json')));
  assert.equal(previous.passed, false);
});

test('judge operational error after writing output cannot advance baseline', async t => {
  const { repo, outputDir } = await repository(t);
  await mkdir(outputDir);
  const baseline = join(outputDir, 'live-previous.json');
  const original = JSON.stringify(card());
  await writeFile(baseline, original);
  const failingExec = async (file, args, options) => {
    const result = await exec(file, args, options);
    if (args[0] === 'evals/pip-e2e/judge.mjs') {
      throw Object.assign(new Error('judge operational error'), { code: 2 });
    }
    return result;
  };
  await assert.rejects(runLoop({ repoDir: repo, outputDir, exec: failingExec }), /operational/);
  assert.equal(await readFile(baseline, 'utf8'), original);
});

test('workflow is daily opt-in live-only, with isolated cache and sanitized-only artifacts', async () => {
  const source = await readFile(new URL('../../.github/workflows/pip-e2e.yml', import.meta.url), 'utf8');
  assert.match(source, /schedule:\s*\n\s*- cron:/);
  assert.match(source, /workflow_dispatch:/);
  assert.match(source, /runs-on: \[self-hosted, linux, x64, pip-e2e\]/);
  assert.match(source, /PIP_E2E_ENABLED == 'true'/);
  assert.match(source, /PIP_E2E_EULA == 'TRUE'/);
  assert.match(source, /timeout-minutes: 60/);
  assert.match(source, /ref: main/);
  assert.match(source, /fetch-depth: 0/);
  assert.match(source, /node-version: 22/);
  assert.match(source, /actions\/cache\/restore@v4/);
  assert.match(source, /actions\/cache\/save@v4/);
  assert.ok(!source.includes('secrets.'));
  assert.ok(!source.includes('pull_request:'));
  const upload = source.slice(source.indexOf('uses: actions/upload-artifact'));
  assert.match(upload, /\/sanitized-summary\.json/);
  assert.ok(!upload.includes('/runs/'));
});

test('real nonzero subprocess is an error, not a fabricated scorecard/baseline', async t => {
  const { repo, outputDir } = await repository(t);
  await writeFile(join(repo, 'evals', 'pip-e2e', 'run.mjs'), 'process.exit(7);\n');
  await assert.rejects(runLoop({ fixture: true, repoDir: repo, outputDir }), /failed \(7\)/);
  await assert.rejects(access(join(outputDir, 'live-previous.json')), { code: 'ENOENT' });
});
