// Real Paper fairness campaign. Never substitute fixture/synthetic observations.
import assert from 'node:assert/strict';
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { PROGRAMS, baselineActs, gradeFairness } from './fairness.mjs';
import { validateCorpus } from '../jobs/score.mjs';
import { requireDisposable } from '../jobs/safety.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url));
export async function loadFairCases(){
  const manifest=JSON.parse(await readFile(new URL('./fair-cases.json',import.meta.url),'utf8'));
  assert.equal(manifest.version,1);assert.equal(manifest.cases.length,10);
  assert.equal(new Set(manifest.cases.map(c=>c.id)).size,10);
  const rows=[];
  for(const c of manifest.cases){
    assert.ok(['tasks.json','mine-tasks.json','build-tasks.json'].includes(c.file)&&['haul','mine','build'].includes(c.skill)&&[1,2,3].includes(c.level)&&typeof c.difficulty==='string','invalid case manifest');
    const corpus=validateCorpus(JSON.parse(await readFile(new URL(`../jobs/${c.file}`,import.meta.url),'utf8')));
    const task=corpus.tasks.find(t=>t.id===c.id);assert.ok(task&&task.category===c.skill&&task.expected.status==='done'&&task.expected.modelRequests===0,'invalid fair task');
    assert.ok(task.category==='haul'?task.expected.moved>1:task.category==='mine'?task.expected.mined>1:task.expected.placed>1,'trivial task');
    rows.push({...c,task});
  }
  return rows;
}
export async function runFairness(host,cases,{persist=async()=>{}}={}){
  const report={version:1,kind:'physical-fairness',complete:false,passed:false,cases:[]};
  for(const c of cases){
    const entry={...c,runs:[]};report.cases.push(entry);
    for(const program of PROGRAMS){
      const row={program};entry.runs.push(row);
      try{row.observation=await host.run(c.task,{slot:0,capture:true,acts:baselineActs(c.task,program)});}
      catch(error){row.error=String(error.message??error);if(error.receipts)row.receipts=error.receipts;}
      // Admission is serial and persistence fully awaited before mutation. Do
      // not clone every accumulated 31k-cell snapshot on every write.
      await persist(report);
    }
    entry.fairness=gradeFairness(c.task,entry.runs);
    await persist(report);
  }
  report.complete=true;report.passed=report.cases.length===10&&report.cases.every(c=>c.fairness.passed);
  await persist(report);return report;
}
export function fairnessSummary(report){
  return {complete:report.complete,passed:report.passed,cases:report.cases.length,
    runs:report.cases.reduce((n,c)=>n+c.runs.length,0),errors:report.cases.flatMap(c=>c.runs).filter(r=>r.error).length,
    fair:report.cases.filter(c=>c.fairness?.passed).length,
    byProgram:Object.fromEntries(PROGRAMS.map(p=>[p,{passed:report.cases.filter(c=>c.fairness?.grades.some(g=>g.program===p&&g.passed)).length,total:report.cases.filter(c=>c.runs.some(r=>r.program===p)).length}])),
    results:report.cases.map(c=>({id:c.id,skill:c.skill,level:c.level,...c.fairness}))};
}
async function main(){
  const args=process.argv.slice(2);assert.ok(args.length===0||args.length===2&&args[0]==='--out','usage: fair-paper.mjs [--out report.json.gz]');
  const out=resolve(args[1]??new URL('../out/counterfactual-fairness.json.gz',import.meta.url).pathname);
  assert.ok(out.endsWith('.json.gz'),'output must end .json.gz');
  requireDisposable(process.env);const cases=await loadFairCases();
  const source={head:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),ownerPhysics:false,files:{}};
  for(const file of ['evals/jobs/isolated-paper.mjs','evals/jobs/observed-world.mjs','evals/counterfactual/fairness.mjs','evals/counterfactual/fair-paper.mjs','evals/counterfactual/fair-cases.json'])source.files[file]=createHash('sha256').update(await readFile(resolve(root,file))).digest('hex');
  await mkdir(dirname(out),{recursive:true});
  const persist=async report=>{await writeFile(`${out}.tmp`,gzipSync(JSON.stringify({...report,source})));await rename(`${out}.tmp`,out);};
  const {openIsolatedPaper}=await import('../jobs/isolated-paper.mjs');
  // Freeze only the simulated OWNER client. Otherwise it can fall between the
  // elevated mine teleport and /helper spawn, changing the helper's start pose
  // across programs. All helper physics and adapter rules remain unchanged.
  const host=await openIsolatedPaper({capacity:1,ownerPhysics:false});let report;
  try{report=await runFairness(host,cases,{persist});}finally{await host.close();}
  const summary=fairnessSummary(report);await writeFile(out.replace(/\.json\.gz$/,'.summary.json'),JSON.stringify({...summary,source},null,2)+'\n');
  console.log(JSON.stringify(summary,null,2));process.exitCode=report.passed?0:1;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(error=>{console.error(error.message);process.exitCode=1;});
