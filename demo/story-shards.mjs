// Full-membership scheduling for the three fresh claims-mutation phases.
// Every executable ID still uses the public CLI and its original story deadline.
import assert from 'node:assert/strict';
import {spawnSync,execFileSync} from 'node:child_process';
import {readFile,writeFile,mkdir,mkdtemp,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {loadCatalog} from '../evals/stories/catalog.mjs';
import {executeStory} from '../evals/stories/execute.mjs';
import {copyMutantSource,verifyComparison} from '../evals/stories/claims-mutation.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
export const phases=['baseline','claims-off','restored'];
export function plan(entries) {
  // Pack small stories under 20m including process cleanup; 30m native collectors
  // run alone. No per-story deadline or CI job cap is increased.
  const groups=[];
  for(const s of entries.filter(s=>!Object.hasOwn(s,'manual')).sort((a,b)=>b.timeoutMs-a.timeoutMs||a.id.localeCompare(b.id))) {
    const cost=s.timeoutMs+30000;
    let group=groups.find(g=>g.budget+cost<=1200000);
    if(!group){group={ids:[],budget:0};groups.push(group);}
    group.ids.push(s.id);group.budget+=cost;
  }
  return groups.map((g,index)=>({index,...g}));
}
export function parseExecution(story,phase,r) {
  assert.equal(r.error,undefined,`${story.id}: ${r.error?.message}\n${r.stdout}\n${r.stderr}`);
  assert.equal(r.status,phase==='claims-off'&&story.id==='US-NBR-01'?1:0,`${story.id}: unexpected exit\n${r.stdout}\n${r.stderr}`);
  const lines=r.stdout.trim().split('\n').map(JSON.parse);
  assert.equal(lines.length,2,'one story and one summary required');
  const [row,total]=lines;assert.equal(row.id,story.id);
  assert.deepEqual(total,{summary:{stories:1,passed:Number(row.status==='passed'),failed:Number(row.status==='failed'),skipped:0}});
  return row;
}
function run(cmd,args,env,timeout=300000) {
  const r=spawnSync(cmd,args,{cwd:root,env,encoding:'utf8',timeout,maxBuffer:64*1024*1024});
  assert.equal(r.error,undefined,`${cmd}: ${r.error?.message}\n${r.stdout}\n${r.stderr}`);
  assert.equal(r.status,0,`${cmd}: ${r.stdout}\n${r.stderr}`);return r.stdout;
}
export async function shard(phase,index,out) {
  assert.ok(phases.includes(phase));
  const entries=await loadCatalog(pathToFileURL(root)),groups=plan(entries),group=groups[index];assert.ok(group,'unknown shard');
  const work=await mkdtemp(join(tmpdir(),'craftmax-story-shard-'));
  const env={...process.env,BIND:'127.0.0.1',CRAFTMAX_STATE:join(work,'paper')};
  env.JAVA_HOME=execFileSync(resolve(root,'demo/jdk.sh'),['home'],{encoding:'utf8'}).trim();env.JAVA=join(env.JAVA_HOME,'bin/java');
  let stopped=false;
  try {
    let source=root;
    if(phase==='claims-off'){source=join(work,'mutant');await copyMutantSource(source);}
    const build=spawnSync('./gradlew',['--no-daemon','jar','-x','test'],{cwd:join(source,'adapter'),env,encoding:'utf8',timeout:300000});
    assert.equal(build.error,undefined,build.error?.message);
    assert.equal(build.status,0,build.stderr||build.stdout);
    env.ADAPTER_JAR=join(source,'adapter/build/libs/craftmax-adapter.jar');
    run(resolve(root,'demo/server.sh'),['up'],env);
    env.RCON_PASSWORD=(await readFile(join(env.CRAFTMAX_STATE,'rcon.secret'),'utf8')).trim();
    env.ADAPTER_TOKEN_FILE=join(env.CRAFTMAX_STATE,'adapter.token');
    const results=[];
    for(const id of group.ids){
      const story=entries.find(s=>s.id===id),start=Date.now();
      const r=spawnSync(process.execPath,['evals/stories/run.mjs','--id',id],{cwd:root,env,encoding:'utf8',timeout:story.timeoutMs+30000,maxBuffer:64*1024*1024});
      results.push(parseExecution(story,phase,r));
      console.log(JSON.stringify({phase,id,elapsedMs:Date.now()-start,status:results.at(-1).status}));
    }
    await mkdir(out,{recursive:true});
    await writeFile(join(out,`${phase}-${index}.json`),JSON.stringify({sha:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),phase,index,results}));
  } finally {
    run(resolve(root,'demo/server.sh'),['down'],env);stopped=true;
    if(stopped)await rm(work,{recursive:true,force:true});
  }
}
export async function aggregate(dir) {
  const entries=await loadCatalog(pathToFileURL(root)),groups=plan(entries),collected={};
  const sha=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
  const files=(await readdir(dir)).sort();
  assert.deepEqual(files,phases.flatMap(p=>groups.map(g=>`${p}-${g.index}.json`)).sort(),'exact complete shard artifacts');
  for(const phase of phases){
    const rows=[];
    for(const group of groups){
      const a=JSON.parse(await readFile(join(dir,`${phase}-${group.index}.json`),'utf8'));
      assert.equal(a.sha,sha);assert.equal(a.phase,phase);assert.equal(a.index,group.index);
      assert.deepEqual(a.results.map(r=>r.id),group.ids,'exact shard membership/order');rows.push(...a.results);
    }
    for(const s of entries.filter(s=>Object.hasOwn(s,'manual')))rows.push(await executeStory(s));
    collected[phase]=entries.map(s=>rows.find(r=>r.id===s.id));
  }
  const result=verifyComparison(entries,collected.baseline,collected['claims-off'],collected.restored);
  await writeFile(join(dir,'baseline.json'),JSON.stringify({sha,rows:collected.baseline})+'\n');
  console.log(JSON.stringify(result));return collected;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try {
    const [mode,a,b,c]=process.argv.slice(2);
    if(mode==='plan'){
      const groups=plan(await loadCatalog(pathToFileURL(root)));
      console.log(JSON.stringify({include:phases.flatMap(phase=>groups.map(g=>({phase,shard:g.index})))}));
    }
    else if(mode==='run')await shard(a,Number(b),resolve(c));
    else if(mode==='aggregate')await aggregate(resolve(a));
    else throw Error('usage: story-shards.mjs plan | run PHASE INDEX OUT | aggregate DIR');
  }catch(error){console.error(error.stack);process.exitCode=1;}
}
