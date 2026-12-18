import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {spawnSync,execFileSync} from 'node:child_process';
import {parse} from 'yaml';
import {compare,validateBaseline} from '../gate/scorecard.mjs';
import {catalog,jobMetrics,storyMetrics} from '../gate/measure.mjs';
import {baseBaseline} from '../gate/run.mjs';
import {scoreTask} from '../jobs/score.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url));
const baseline=JSON.parse(await readFile(new URL('../baseline.json',import.meta.url),'utf8'));
const c=await catalog(),clone=structuredClone;
const values=Object.fromEntries(Object.entries(baseline.metrics).map(([k,m])=>[k,m.value]));
const check=(options={})=>compare({metrics:clone(values),members:clone(baseline.members),selected:['fast','jobs','stories'],baseline:clone(baseline),...options});
const cli=args=>spawnSync(process.execPath,['evals/gate/run.mjs',...args],{cwd:root,encoding:'utf8',timeout:120000,env:{...process.env,CRAFTMAX_MODEL_BACKEND:'live',CRAFTMAX_MODEL_ADAPTER:'/must-not-import.mjs'}});
function baselineCommit(b) {
  const git=(args,input)=>execFileSync('git',args,{cwd:root,input,encoding:'utf8',env:{...process.env,GIT_AUTHOR_NAME:'Gate Test',GIT_AUTHOR_EMAIL:'gate@test.invalid',GIT_COMMITTER_NAME:'Gate Test',GIT_COMMITTER_EMAIL:'gate@test.invalid'}}).trim();
  let tree;
  if(b===undefined)tree=git(['mktree'],'');
  else {
    const blob=git(['hash-object','-w','--stdin'],JSON.stringify(b));
    const evals=git(['mktree'],`100644 blob ${blob}\tbaseline.json\n`);
    tree=git(['mktree'],`040000 tree ${evals}\tevals\n`);
  }
  return git(['commit-tree',tree], 'isolated baseline test object; no ref update\n');
}

test('T-EVAL-gate: every single metric drop fails and names that metric (both directions)',()=>{
  assert.equal(check().passed,true);
  for(const [name,m] of Object.entries(baseline.metrics)) {
    const metrics=clone(values);metrics[name]+=m.direction==='higher'?-1:1;
    const r=check({metrics});assert.equal(r.passed,false,name);assert.ok(r.failures.some(s=>s.startsWith(name+':')),name);
  }
});
test('missing, null, NaN, Infinity and unknown scores fail closed',()=>{
  const name=Object.keys(values)[0];
  for(const value of [undefined,null,NaN,Infinity]) {
    const metrics=clone(values);metrics[name]=value;assert.equal(check({metrics}).passed,false);
  }
  const metrics=clone(values);delete metrics[name];assert.equal(check({metrics}).passed,false);
  metrics.unknown=1;assert.equal(check({metrics}).passed,false);
});
test('per-metric tolerances are bounded; improvement requires same-PR ratchet',()=>{
  const b={version:1,metrics:{score:{tier:'fast',direction:'higher',value:90,tolerance:1}},members:{set:['a']}};
  const run=(score,baseline=b,base=b)=>compare({metrics:{score},members:{set:['a']},selected:['fast'],baseline,base});
  assert.equal(run(89).passed,true);assert.equal(run(88.99).passed,false);
  assert.match(run(91).failures.join('\n'),/ratchet/);
  const next=clone(b);next.metrics.score.value=91;assert.equal(run(91,next,b).passed,true);
  for(const value of [-1,NaN,Infinity]) {const bad=clone(b);bad.metrics.score.tolerance=value;assert.throws(()=>validateBaseline(bad));}
});
test('cannot launder a drop by lowering/removing a baseline or changing tolerance/direction/tier',()=>{
  const name='instructions.plain.score';
  for(const mutate of [b=>b.metrics[name].value=95,b=>delete b.metrics[name],b=>b.metrics[name].direction='lower',b=>b.metrics[name].tier='jobs',b=>b.metrics[name].tolerance=100]) {
    const next=clone(baseline);mutate(next);
    assert.equal(check({baseline:next,base:baseline}).passed,false);
  }
});
test('suite shrinkage and count-preserving replacement fail; new cases require baseline update',()=>{
  for(const group of Object.keys(baseline.members)) {
    const members=clone(baseline.members);members[group][0]='replacement';
    assert.equal(check({members}).passed,false,group);
    const next=clone(baseline);next.members[group].shift();
    assert.equal(check({baseline:next,base:baseline,members:next.members}).passed,false,group);
    const added=clone(baseline.members);added[group].push('new-case');assert.equal(check({members:added}).passed,false);
  }
});
test('unmeasured Paper tiers are explicit, never zero/default passes',()=>{
  const metrics=Object.fromEntries(Object.entries(values).filter(([k])=>baseline.metrics[k].tier==='fast'));
  assert.equal(check({metrics,selected:['fast']}).passed,true);
  const r=check({metrics});assert.equal(r.passed,false);assert.ok(r.failures.some(s=>s.startsWith('jobs.')));assert.ok(r.failures.some(s=>s.startsWith('stories.')));
});
test('actual #231 observations regrade; corrupt world cannot be hidden by passed=true',async()=>{
  const evidence=JSON.parse(gunzipSync(await readFile(new URL('../evidence/job-suite-campaign.json.gz',import.meta.url))));
  const report=evidence.default;
  // Frozen campaign predates later catalog growth; regrade its exact membership and
  // current diagnostic score fields. Observations stay the archived bytes.
  const historical={...c,tasks:report.tasks.map(r=>{const t=c.tasks.find(x=>x.id===r.id);assert.ok(t,r.id);return t;})};
  const regraded={...report,tasks:report.tasks.map((row,i)=>{
    const task=historical.tasks[i];
    return {...row,runs:row.runs.map(run=>{
      const score=scoreTask(task,run.observation);
      // Existing archived judgments must still agree; only new diagnostics are added.
      for(const [key,value] of Object.entries(run.score))assert.deepEqual(score[key],value,`${task.id}: archived ${key}`);
      assert.equal(score.passed,true,task.id);
      return {...run,score};
    })};
  })};
  const m=jobMetrics(historical,regraded);
  const ids=new Set(historical.tasks.map(t=>t.id));
  const expected=Object.entries(baseline.metrics).filter(([k,row])=>row.tier==='jobs'&&(k==='jobs.completed'||k==='jobs.passed'||[...ids].some(id=>k.startsWith(`jobs.${id}.`)))).length;
  assert.equal(Object.keys(m).length,expected);
  const changed=clone(regraded);changed.tasks[0].runs[0].observation.noDrops=false;
  assert.throws(()=>jobMetrics(historical,changed),/forged\/stale score/);
  const short=clone(regraded);short.tasks.pop();assert.throws(()=>jobMetrics(historical,short),/membership/);
});
test('story deferrals cannot become passes; executable failures name the exact story',()=>{
  // Comparator fixture, not a claimed Paper run.
  const rows=c.stories.map(s=>({id:s.id,status:Object.hasOwn(s,'manual')?'skipped':'passed',transcript:(s.steps??[]).map(()=>({ok:true}))}));
  const m=storyMetrics(c,rows);assert.equal(m['stories.passed'].value,37);
  const deferred=rows.find(r=>r.status==='skipped');deferred.status='passed';assert.throws(()=>storyMetrics(c,rows),/deferral/);
  deferred.status='skipped';
  const failed=rows.find(r=>c.members.executable.includes(r.id));failed.status='failed';failed.transcript[0].ok=false;
  const metrics=clone(values);for(const [k,v] of Object.entries(storyMetrics(c,rows)))metrics[k]=v.value;
  assert.ok(check({metrics}).failures.some(s=>s.startsWith(`stories.${failed.id}.passed:`)));
});
test('base policy is loaded from exact Git object; missing ref is not bootstrap',()=>{
  const sha=baselineCommit(baseline),loaded=baseBaseline(sha,{});
  assert.equal(loaded.bootstrap,false);assert.deepEqual(loaded.baseline,baseline);
  assert.throws(()=>baseBaseline('refs/heads/does-not-exist',baseline));
  const initial=baseBaseline(baselineCommit(),baseline);assert.equal(initial.bootstrap,true);assert.deepEqual(initial.baseline,baseline);
});
test('real offline CLI: baseline PASS, real 95% category mutant FAIL with metric, restored PASS',async()=>{
  const temporary=await mkdtemp(join(tmpdir(),'regression-gate-'));
  const sha=baselineCommit(baseline);
  try {
    const good=cli(['--base-ref',sha]);assert.equal(good.status,0,good.stderr);assert.match(good.stdout,/PASS tier=fast metrics=135/);
    const {loadCases}=await import('../instructions/corpus.mjs');
    const cases=await loadCases();cases.find(c=>c.category==='plain').expected.params.to.x++;
    await writeFile(join(temporary,'cases.jsonl'),cases.map(c=>JSON.stringify(c)).join('\n')+'\n');
    const bad=cli(['--base-ref',sha,'--instruction-cases',temporary]);
    assert.equal(bad.status,1,bad.stderr);assert.match(bad.stderr,/instructions\.plain\.score: score 95 regressed from base 100/);
    const output=JSON.parse(await readFile(new URL('../out/scorecard.json',import.meta.url),'utf8'));
    assert.equal(output.passed,false);assert.equal(output.metrics['instructions.plain.score'],95);assert.deepEqual(output.notRun,['jobs','stories']);
    cases.find(c=>c.category==='plain').id='plain-99';
    await writeFile(join(temporary,'cases.jsonl'),cases.map(c=>JSON.stringify(c)).join('\n')+'\n');
    const replacement=cli(['--base-ref',sha,'--instruction-cases',temporary]);assert.equal(replacement.status,1);assert.match(replacement.stderr,/instructions.membership/);
    const restored=cli(['--base-ref',sha]);assert.equal(restored.status,0,restored.stderr);
    const absent=cli(['--base-ref','refs/heads/does-not-exist']);assert.equal(absent.status,1);
    const failed=JSON.parse(await readFile(new URL('../out/scorecard.json',import.meta.url),'utf8'));assert.equal(failed.passed,false);assert.equal(failed.baseSha,null);
  }finally{await rm(temporary,{recursive:true,force:true});}
});
test('malformed CLI after success invalidates all old scorecard artifacts',async()=>{
  const sha=baselineCommit(baseline);
  for(const args of [['--tier','bogus'],['--unknown-option'],['--tier']]) {
    const good=cli(['--base-ref',sha]);assert.equal(good.status,0,good.stderr);
    const bad=cli(args);assert.equal(bad.status,1);assert.match(bad.stderr,/T-EVAL-gate FAIL gate.arguments:/);
    for(const name of ['scorecard.json','scorecard-jobs.json','scorecard-stories.json']) {
      const card=JSON.parse(await readFile(new URL('../out/'+name,import.meta.url),'utf8'));
      assert.equal(card.passed,false);assert.equal(card.tier,'invalid');assert.deepEqual(card.measuredTiers,[]);
    }
  }
});
test('required workflows run under merge_group with the queue base/head, not PR-only context',async()=>{
  const read=async f=>parse(await readFile(new URL('../../.github/workflows/'+f,import.meta.url),'utf8'));
  const demo=await read('demo.yml'),repopt=await read('repopt.yml'),villager=await read('villager.yml');
  for(const [name,w] of [['demo',demo],['repopt',repopt],['villager',villager]])
    assert.ok('merge_group' in w.on,`${name}.yml must trigger on merge_group`);
  const queueBase=/merge_group\.base_sha/,queueHead=/merge_group\.head_sha/;
  for(const job of ['regression-gate','regression-gate-physical']) {
    assert.match(demo.jobs[job].env.CRAFTMAX_GATE_BASE,queueBase);
    assert.match(demo.jobs[job].steps[0].with.ref,queueHead);
  }
  assert.match(repopt.jobs['repopt-hygiene'].env.CRAFTMAX_GATE_BASE,queueBase);
  const scope=demo.jobs['regression-gate-physical'].steps.find(s=>s.id==='scope');
  assert.match(scope.env.BASE_SHA,queueBase);assert.match(scope.env.HEAD_SHA,queueHead);
  assert.match(scope.run,/merge_group/);
  const filter=demo.jobs.changes.steps.find(s=>s.id==='filter');
  assert.match(filter.env.BASE_SHA,queueBase);assert.match(filter.env.HEAD_SHA,queueHead);
  assert.match(filter.run,/merge_group/);
  assert.equal(demo.jobs.changes.steps[0].if,undefined,'catalog planning needs checkout on all events');
  // Heavy push/schedule-only steps must stay out of the queue path, like PRs.
  for(const s of demo.jobs['driver-unit'].steps.filter(s=>/ops\/(load|fleet)/.test(s.run??'')))
    assert.match(s.if,/merge_group/);
  assert.ok(demo.jobs.demo.needs.includes('regression-gate-physical'));
});
test('CI runs offline and physical gates before landing; retains full shards',async()=>{
  const workflow=parse(await readFile(new URL('../../.github/workflows/demo.yml',import.meta.url),'utf8'));
  const gate=workflow.jobs['regression-gate'];assert.equal(gate.if,undefined);assert.ok(gate['timeout-minutes']<=5);
  assert.equal(gate.steps[0].with['fetch-depth'],0);assert.match(gate.env.CRAFTMAX_GATE_BASE,/base\.sha/);
  assert.ok(workflow.jobs.demo.needs.includes('regression-gate'));
  assert.match(workflow.jobs.demo.steps[0].run,/needs\.regression-gate\.result/);
  const physical=workflow.jobs['regression-gate-physical'];
  assert.match(physical.if,/needs\.changes\.result == 'success'/);
 assert.match(physical.if,/needs\.changes\.outputs\.full_suite != 'true' \|\| needs\.story-comparison\.result == 'success'/);
 assert.ok(physical.needs.includes('story-comparison'));assert.equal(physical.strategy,undefined);
  assert.ok(physical['timeout-minutes']<=15);
  assert.equal(physical.steps[0].with['fetch-depth'],0);
  assert.match(physical.steps[0].with.ref,/head\.sha/);
  assert.match(physical.env.CRAFTMAX_GATE_BASE,/base\.sha/);
  const measurement=physical.steps.find(s=>s.run?.includes('scripts/check.sh full'));
  assert.match(measurement.run,/CRAFTMAX_JOBS_DISPOSABLE=yes/);
  assert.equal(measurement.if,"steps.scope.outputs.physical == 'true'");
  assert.ok(physical.steps.some(s=>s.run==='demo/server.sh down'&&s.if.startsWith('always()')));
  assert.ok(workflow.jobs.demo.needs.includes('regression-gate-physical'));
  const aggregate=workflow.jobs.demo.steps[0].run.replace(/\$\{\{ needs\.changes\.outputs\.full_suite \}\}/g,'true');
  for(const result of ['success','failure','cancelled','skipped','']) {
    const script=aggregate.replace(/\$\{\{ needs\.regression-gate-physical\.result \}\}/g,result)
      .replace(/\$\{\{ needs\.[a-z0-9-]+\.result \}\}/g,'success');
    const actual=spawnSync('bash',['-e','-c',script],{encoding:'utf8'});
    assert.equal(actual.status,result==='success'?0:1,`${result}: ${actual.stderr}`);
  }
  const fabric=workflow.jobs['fabric-26-4-smoke'];
  assert.ok(fabric['timeout-minutes']<=20);
  assert.ok(workflow.jobs.demo.needs.includes('fabric-26-4-smoke'));
  for(const result of ['failure','cancelled','']) {
    const script=aggregate.replace(/\$\{\{ needs\.fabric-26-4-smoke\.result \}\}/g,result)
      .replace(/\$\{\{ needs\.[a-z0-9-]+\.result \}\}/g,'success');
    assert.equal(spawnSync('bash',['-e','-c',script],{encoding:'utf8'}).status,1);
  }
  assert.match(workflow.jobs['paper-conformance-shard'].if,/full_suite/);
  assert.match(workflow.jobs['paper-conformance-shard'].steps.map(s=>s.run??'').join('\n'),/scripts\/check\.sh jobs/);
  assert.equal(workflow.jobs['paper-stories-and-soak'],undefined);
  const soak=parse(await readFile(new URL('../../.github/workflows/paper-soak.yml',import.meta.url),'utf8'));
  assert.equal(soak.jobs['paper-stories-and-soak'].needs,'story-comparison');
  assert.match(soak.jobs['paper-stories-and-soak'].steps.map(s=>s.run??'').join('\n'),/scripts\/check\.sh stories/);
  const repopt=parse(await readFile(new URL('../../.github/workflows/repopt.yml',import.meta.url),'utf8'));
  assert.equal(repopt.jobs['repopt-hygiene'].steps[0].with['fetch-depth'],0);
  assert.match(repopt.jobs['repopt-hygiene'].env.CRAFTMAX_GATE_BASE,/base\.sha/);
  const manifest=parse(await readFile(new URL('../../.repopt/repo-loop.yaml',import.meta.url),'utf8'));
  assert.ok(manifest.self_assessment.probes.some(p=>p.command==='bash scripts/check.sh fast'&&p.direction==='pass_required'));
});