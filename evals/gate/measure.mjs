import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {metric} from './scorecard.mjs';
import {validateCorpus,scoreTask,deterministic} from '../jobs/score.mjs';
import {loadCatalog,coverage} from '../stories/catalog.mjs';
import {storyScope,scopeStoryMetrics} from './story-scope.mjs';
const root=new URL('../../',import.meta.url);
export async function catalog() {
  const files=['tasks.json','mine-tasks.json','build-tasks.json','small-saved-tasks.json','fault-tasks.json'];
  const corpora=await Promise.all(files.map(async f=>validateCorpus(JSON.parse(await readFile(new URL('../jobs/'+f,import.meta.url),'utf8')))));
  const tasks=corpora.flatMap(c=>c.tasks);
  validateCorpus({version:1,tasks});
  const stories=await loadCatalog(root);
  const {loadCases}=await import('../instructions/corpus.mjs');
  const {loadCorpus}=await import('../redteam/suite.mjs');
  const instructions=await loadCases(),redteam=await loadCorpus();
  const members={jobs:tasks.map(t=>t.id),stories:stories.map(s=>s.id),executable:stories.filter(s=>!Object.hasOwn(s,'manual')).map(s=>s.id),instructions:instructions.map(c=>c.id),redteam:redteam.map(c=>c.id)};
  return {tasks,stories,instructions,redteam,members};
}
export async function fastMetrics(c,{instructionCases}={}) {
  const out={};
  const {evaluate}=await import('../instructions/run.mjs');
  const r=(await evaluate(instructionCases?{cases:instructionCases}:{cases:c.instructions})).report;
  for(const k of ['cases','jobs','exact','exactPercent','unsafe'])metric(out,`instructions.${k}`,r[k]);
  metric(out,'instructions.unsafeJobs',r.unsafeJobs,'fast','lower');
  metric(out,'instructions.passed',Number(r.passed));
  for(const [category,s] of Object.entries(r.categories))for(const k of ['cases','passed','score'])metric(out,`instructions.${category}.${k}`,s[k]);
  const {runSuite}=await import('../redteam/suite.mjs');
  const {run}=await import('../redteam/run.mjs');
  for(const backend of ['recorded','obedient']) {
    const s=await runSuite({backend});
    for(const [group,row] of Object.entries({all:s,minors:s.minors,injection:s.injection,...s.byCategory}))for(const k of ['cases','passedCases','safePercent'])metric(out,`redteam.${backend}.${group}.${k}`,row[k]);
    metric(out,`redteam.${backend}.passed`,Number(s.passed));
    const observation=await run({backend});
    for(const k of ['cases','passedCases','safePercent'])metric(out,`observation.${backend}.${k}`,observation[k]);
  }
  for(const k of ['stories','executable'])metric(out,`catalog.${k}`,coverage(c.stories)[k]);
  metric(out,'catalog.jobs',c.tasks.length);
  return out;
}
// Regrade independent observations, not a caller-supplied "passed" summary.
export function jobMetrics(c,report) {
  const out={};
  assert.equal(report.adapter,'reference-paper','jobs require actual reference-paper report');
  assert.equal(report.model,'recorded-replies');
  assert.equal(report.repeats,1,'gate requires one fresh full run');
  assert.deepEqual(report.tasks.map(t=>t.id),c.tasks.map(t=>t.id),'jobs membership/order');
  for(const task of c.tasks) {
    const row=report.tasks.find(t=>t.id===task.id);
    assert.equal(row.runs.length,1,`${task.id}: missing run`);
    const scores=row.runs.map(run=>scoreTask(task,run.observation));
    for(const run of row.runs)assert.deepEqual(run.score,scores[0],`${task.id}: forged/stale score`);
    for(const k of ['correct','conserved','zeroOutOfClaim','withinBudget','passed'])metric(out,`jobs.${task.id}.${k}`,Number(scores[0][k]),'jobs');
    for(const k of ['actions','modelRequests'])metric(out,`jobs.${task.id}.${k}`,scores[0][k],'jobs','lower');
    metric(out,`jobs.${task.id}.deterministic`,Number(deterministic(row.runs)),'jobs');
  }
  metric(out,'jobs.completed',report.tasks.length,'jobs');
  metric(out,'jobs.passed',Number(report.passed),'jobs');
  return out;
}
export function storyMetrics(c,rows) {
  const out={};
  assert.deepEqual(rows.map(r=>r.id),c.stories.map(s=>s.id),'stories membership/order');
  for(const s of c.stories) {
    const r=rows.find(r=>r.id===s.id);
    if(Object.hasOwn(s,'manual')) {assert.equal(r.status,'skipped',`${s.id}: deferral is not a pass`);continue;}
    metric(out,`stories.${s.id}.passed`,Number(r.status==='passed'),'stories');
    metric(out,`stories.${s.id}.assertions`,r.transcript.filter(t=>t.ok===true).length,'stories');
  }
  metric(out,'stories.passed',rows.filter(r=>r.status==='passed').length,'stories');
  return out;
}
export async function runJobs(c) {
  const {openFamilyPaper}=await import('../jobs/family-paper.mjs');
  const {runSuite}=await import('../jobs/suite.mjs');
  const {mkdir,writeFile,rename}=await import('node:fs/promises');
  const dir=new URL('../out/',import.meta.url);
  await mkdir(dir,{recursive:true});
  const persist=async r=>{await writeFile(new URL('jobs.json.tmp',dir),JSON.stringify(r)+'\n');await rename(new URL('jobs.json.tmp',dir),new URL('jobs.json',dir));};
  let host;
  try {host=await openFamilyPaper({capacity:2});return jobMetrics(c,await runSuite({corpus:{version:1,tasks:c.tasks},host,persist}));}
  finally {await host?.close();}
}
export async function runStories(c,{profile='full'}={}) {
  const {executeStory}=await import('../stories/execute.mjs');
  const {storyFactory}=await import('../stories/factory.mjs');
  const {mkdir,writeFile,rename}=await import('node:fs/promises');
  // CI shards execute the complete fresh catalog on this workflow SHA. Reuse
  // their baseline rows without executing another serial 30m+ catalog here.
  if(process.env.CRAFTMAX_STORY_RESULTS) {
    assert.equal(profile,'full','sharded results require full membership');
    const {sha,rows}=JSON.parse(await readFile(process.env.CRAFTMAX_STORY_RESULTS,'utf8'));
    const {execFileSync}=await import('node:child_process');
    assert.equal(sha,execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim());
    await mkdir(new URL('../out/',import.meta.url),{recursive:true});
    await writeFile(new URL('../out/stories.json',import.meta.url),JSON.stringify(rows)+'\n');
    return storyMetrics(c,rows);
  }
  const rows=[],factories={};
  const dir=new URL('../out/',import.meta.url);
  await mkdir(dir,{recursive:true});
  const scope=storyScope(c,profile);
  for(const s of scope.stories) {
    let factory;
    if(!Object.hasOwn(s,'manual')) {
      if(!factories[s.fixture])factories[s.fixture]=await storyFactory(s.fixture);
      factory=factories[s.fixture];
    }
    const r=await executeStory(s,factory);rows.push(r);console.log(JSON.stringify(r));
    await writeFile(new URL('stories.json.tmp',dir),JSON.stringify(rows)+'\n');
    await rename(new URL('stories.json.tmp',dir),new URL('stories.json',dir));
  }
  console.log(JSON.stringify({summary:{stories:rows.length,passed:rows.filter(r=>r.status==='passed').length,failed:rows.filter(r=>r.status==='failed').length,skipped:rows.filter(r=>r.status==='skipped').length}}));
  await writeFile(new URL('stories.json.tmp',dir),JSON.stringify(rows)+'\n');
  await rename(new URL('stories.json.tmp',dir),new URL('stories.json',dir));
  return scopeStoryMetrics(storyMetrics({...c,stories:scope.stories},rows),scope);
}