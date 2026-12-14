#!/usr/bin/env node
// Default runs saved family/fault scenes; legacy skill gates remain explicit.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFile, mkdir, writeFile, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import { validateCorpus } from './score.mjs';
import { runSuite } from './suite.mjs';
const args=process.argv.slice(2);
const suites={give:'./give-paper.test.mjs','owner-team':'./owner-team-paper.test.mjs',golem:'./golem-paper.test.mjs','basement-owner':'./basement-owner-paper.test.mjs',basement:'./basement-paper.test.mjs','walk-haul':'./walk-haul-paper.test.mjs','walk-mine':'./walk-mine-paper.test.mjs',team:'./team-paper.test.mjs',guard:'./guard-paper.test.mjs',equivalence:'../../driver/conformance/optional.test.mjs',mine:'../../driver/conformance/mine.test.mjs','build-shape':'../../driver/conformance/build.test.mjs','build-roof':'../../driver/conformance/build.test.mjs','build-restock':'../../driver/conformance/build.test.mjs',memory:'../../minds/test/memory.test.js',haul:'../../driver/conformance/haul.test.mjs',conservation:'../../driver/conformance/haul.test.mjs',follow:'./small-jobs.paper.mjs',collect:'./small-jobs.paper.mjs','small-jobs':'./small-jobs.paper.mjs'};
if(args.length===1&&args[0]==='--no-reset') {
  await (await import('./no-reset-cli.mjs')).runNoResetCLI();
} else if(args[0]==='--only'&&args.length===2&&Object.hasOwn(suites,args[1])) {
  const only=args[1],env={...process.env};
  delete env.CRAFTMAX_GIVE_PAPER;
  if(only==='give')env.CRAFTMAX_GIVE_PAPER='1';
  delete env.CRAFTMAX_OWNER_TEAM_PAPER;
  if(only==='owner-team')env.CRAFTMAX_OWNER_TEAM_PAPER='1';
  delete env.CRAFTMAX_SMALL_JOB;
  delete env.CRAFTMAX_BUILD_ONLY;
  delete env.CRAFTMAX_HAUL_ONLY;
  delete env.CRAFTMAX_GUARD_PAPER;
  delete env.CRAFTMAX_TEAM_PAPER;
  delete env.CRAFTMAX_BASEMENT_PAPER;
  delete env.CRAFTMAX_BASEMENT_OWNER_PAPER;
  delete env.CRAFTMAX_GOLEM_PAPER;
  delete env.CRAFTMAX_BASEMENT_MESH_PAPER;
  if(only==='golem'){env.CRAFTMAX_GOLEM_PAPER='1';env.CRAFTMAX_BASEMENT_MESH_PAPER='1';}
  if(only==='basement-owner')env.CRAFTMAX_BASEMENT_OWNER_PAPER='1';
  delete env.CRAFTMAX_WALK_HAUL_PAPER;
  if(only==='basement')env.CRAFTMAX_BASEMENT_PAPER='1';
  delete env.CRAFTMAX_WALK_MINE_PAPER;
  if(only==='walk-haul')env.CRAFTMAX_WALK_HAUL_PAPER='1';
  if(only==='walk-mine')env.CRAFTMAX_WALK_MINE_PAPER='1';
  if(only==='team')env.CRAFTMAX_TEAM_PAPER='1';
  if(['guard','team'].includes(only)) env.CRAFTMAX_GUARD_PAPER='1';
  if(only.startsWith('build-')) env.CRAFTMAX_BUILD_ONLY=only;
  if(['follow','collect'].includes(only)) env.CRAFTMAX_SMALL_JOB=only;
  if(['haul','conservation'].includes(only)) env.CRAFTMAX_HAUL_ONLY=only;
  const files=[suites[only],...(only==='golem'?['./basement-mesh-paper.test.mjs']:[]),...(only==='memory'?['../../minds/test/storage.test.js']:[]),...(only==='team'?['./guard-paper.test.mjs']:[])].map(f=>fileURLToPath(new URL(f,import.meta.url)));
  const result=spawnSync(process.execPath,['--test','--test-concurrency=1',...files],{
    stdio:'inherit',env,timeout:1200000,
  });process.exitCode=result.status??1;
} else if(args.length===0||(args.length===2&&args[0]==='--repeat'&&/^(?:[1-9]|10)$/.test(args[1]))) {
  const output=new URL('../out/jobs.json',import.meta.url);
  const persist=async report=>{
    await mkdir(dirname(fileURLToPath(output)),{recursive:true});
    await writeFile(new URL('jobs.json.tmp',output),JSON.stringify(report,null,2)+'\n');
    await rename(new URL('jobs.json.tmp',output),output);
  };
  let host,report;
  try {
    const corpora=await Promise.all(['tasks.json','mine-tasks.json','build-tasks.json','small-saved-tasks.json','fault-tasks.json'].map(async name=>validateCorpus(JSON.parse(await readFile(new URL(name,import.meta.url),'utf8')))));
    const corpus=validateCorpus({version:1,tasks:corpora.flatMap(c=>c.tasks)});
    host=await (await import('./family-paper.mjs')).openFamilyPaper({capacity:Number(process.env.CRAFTMAX_JOBS_CONCURRENCY??2)});
    report=await runSuite({corpus,host,repeats:args.length?Number(args[1]):1,persist});
    console.log(JSON.stringify({scope:report.scope,passed:report.passed,tasks:report.tasks.length,runs:report.tasks.reduce((n,t)=>n+t.runs.length,0),wallMs:report.wallMs,output:fileURLToPath(output),error:report.error}));
    process.exitCode=report.passed?0:1;
  }catch(error){
    await persist({version:1,scope:'saved-job-scenes; Part of #66',passed:false,tasks:[],error:String(error.message)});
    console.error(error.message);process.exitCode=1;
  }finally{try{await host?.close();}catch(error){
    await persist({...report,version:1,passed:false,error:`cleanup: ${error.message}`});
    console.error(error.message);process.exitCode=1;
  }}
} else {console.error('Usage: node evals/jobs/run.mjs [--no-reset | --repeat 1..10 | --only give|owner-team|memory|haul|conservation|build-shape|build-roof|build-restock|mine|follow|collect|small-jobs|equivalence|guard|team|walk-mine|walk-haul|basement|basement-owner|golem]');process.exitCode=2;}
