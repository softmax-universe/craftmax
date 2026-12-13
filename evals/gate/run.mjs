#!/usr/bin/env node
import {parseArgs} from 'node:util';
import {spawnSync,execFileSync} from 'node:child_process';
import {readFile,mkdir,writeFile,rename} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {performance} from 'node:perf_hooks';
import {catalog,runJobs,runStories} from './measure.mjs';
import {compare,validateBaseline} from './scorecard.mjs';
import {storyScope,scopedBaseline} from './story-scope.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url));
export function baseBaseline(ref,candidate) {
  // Resolve ref separately: an unavailable base must never look like bootstrap.
  const sha=execFileSync('git',['rev-parse','--verify',`${ref}^{commit}`],{cwd:root,encoding:'utf8'}).trim();
  const listed=execFileSync('git',['ls-tree',sha,'--','evals/baseline.json'],{cwd:root,encoding:'utf8'});
  return {sha,bootstrap:!listed.trim(),baseline:listed.trim()?validateBaseline(JSON.parse(execFileSync('git',['show',`${sha}:evals/baseline.json`],{cwd:root,encoding:'utf8'}))):candidate};
}
async function run(args) {
  const {values:v}=parseArgs({args,options:{tier:{type:'string',default:'fast'},'base-ref':{type:'string',default:process.env.CRAFTMAX_GATE_BASE??'origin/main'},'instruction-cases':{type:'string'},'story-scope':{type:'string',default:'full'}}});
  if(!['fast','jobs','stories','full'].includes(v.tier))throw Error('tier must be fast|jobs|stories|full');
  if(!['full','pr-smoke'].includes(v['story-scope']))throw Error('story-scope must be full|pr-smoke');
  if(v['story-scope']==='pr-smoke'&&!['full','stories'].includes(v.tier))throw Error('pr-smoke requires stories/full tier');
  if(process.env.GITHUB_EVENT_NAME==='pull_request'&&['full','stories'].includes(v.tier)&&v['story-scope']!=='pr-smoke'&&!process.env.CRAFTMAX_STORY_RESULTS)throw Error('PR physical runs require explicit pr-smoke; full heavy stories run locally/main/dispatch');
  if(v['instruction-cases']&&v.tier!=='fast')throw Error('--instruction-cases is only for the offline tier');
  const selected=v.tier==='full'?['fast','jobs','stories']:[v.tier],started=performance.now();
  const output=new URL(`../out/scorecard${v.tier==='fast'||v.tier==='full'?'':'-'+v.tier}.json`,import.meta.url);
  const card={version:1,tier:v.tier,baseSha:null,bootstrap:false,scope:'recorded-reply regression; reference fixture only',measuredTiers:[],notRun:['fast','jobs','stories'],metrics:{},passed:false,failures:[]};
  let measured={};
  try {
    const baseline=validateBaseline(JSON.parse(await readFile(new URL('../baseline.json',import.meta.url),'utf8')));
    const base=baseBaseline(v['base-ref'],baseline);
    card.baseSha=base.sha;card.bootstrap=base.bootstrap;
    const c=await catalog();card.members=c.members;
    const scope=storyScope(c,v['story-scope']);
    card.storyScope=scope.profile;card.unmeasuredStoryIds=scope.omitted;
    card.fullReadiness=false; // Only the separate both-class product gate owns readiness.
    if(scope.profile==='pr-smoke')card.scope='PR recorded-reply smoke; incomplete full-story measurement, NOT readiness';
    const integrity=compare({metrics:{},members:c.members,selected:[],baseline,base:base.baseline});
    card.failures.push(...integrity.failures);
    for(const tier of selected) {
      try {
        let m;
        if(tier==='fast') {
          const child=spawnSync(process.execPath,['--require',fileURLToPath(new URL('../../minds/test-support/no-network.cjs',import.meta.url)),fileURLToPath(new URL('./collect-fast.mjs',import.meta.url)),...(v['instruction-cases']?[v['instruction-cases']]:[])],{cwd:root,encoding:'utf8',timeout:240000,maxBuffer:4*1024*1024,env:{...process.env,NODE_OPTIONS:''}});
          if(child.status!==0)throw Error(child.error?.message??child.stderr??`exit ${child.status}`);
          m=JSON.parse(child.stdout);
        } else m=tier==='jobs'?await runJobs(c):await runStories(c,{profile:scope.profile});
        for(const [name,measurement] of Object.entries(m)) {
          const policy=baseline.metrics[name];
          if(policy && (policy.tier!==measurement.tier || policy.direction!==measurement.direction))throw Error(`${name}: baseline contradicts measurement policy`);
        }
        measured={...measured,...m};card.measuredTiers.push(tier);card.notRun=card.notRun.filter(t=>t!==tier);
      } catch(error) {card.failures.push(`${tier}.execution: ${error.message}`);}
    }
    card.metrics=Object.fromEntries(Object.entries(measured).map(([k,m])=>[k,m.value]));
    const result=compare({metrics:card.metrics,members:c.members,selected,baseline:scopedBaseline(baseline,scope),base:scopedBaseline(base.baseline,scope)});
    card.deltas=result.deltas;card.failures.push(...result.failures);
    card.passed=card.failures.length===0;
  } catch(error) {card.failures.push(`gate.execution: ${error.message}`);}
  card.elapsedMs=performance.now()-started;
  await mkdir(new URL('../out/',import.meta.url),{recursive:true});
  await writeFile(new URL(output.href+'.tmp'),JSON.stringify(card,null,2)+'\n');
  await rename(new URL(output.href+'.tmp'),output);
  for(const failure of card.failures)console.error('T-EVAL-gate FAIL '+failure);
  console.log(`T-EVAL-gate ${card.passed?'PASS':'FAIL'} tier=${v.tier} metrics=${Object.keys(card.metrics).length} storyScope=${card.storyScope??'invalid'} unmeasuredStories=${card.unmeasuredStoryIds?.join(',')||'none'} fullReadiness=false elapsedMs=${Math.round(card.elapsedMs)} notRun=${card.notRun.join(',')||'none'} scorecard=${fileURLToPath(output)}`);
  return card.passed?0:1;
}
export async function main(args=process.argv.slice(2)) {
  try {return await run(args);} catch(error) {
    // Malformed CLI cannot identify a trustworthy tier: invalidate every old card.
    const card={version:1,tier:'invalid',baseSha:null,bootstrap:false,scope:'recorded-reply regression; reference fixture only',measuredTiers:[],notRun:['fast','jobs','stories'],metrics:{},passed:false,failures:[`gate.arguments: ${error.message}`]};
    const dir=new URL('../out/',import.meta.url);await mkdir(dir,{recursive:true});
    for(const name of ['scorecard.json','scorecard-jobs.json','scorecard-stories.json']) {
      await writeFile(new URL(name+'.tmp',dir),JSON.stringify(card,null,2)+'\n');
      await rename(new URL(name+'.tmp',dir),new URL(name,dir));
    }
    console.error('T-EVAL-gate FAIL '+card.failures[0]);return 1;
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {process.exitCode=await main();}catch(error){console.error('T-EVAL-gate ERROR '+error.message);process.exitCode=1;}
}
