import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {qualifyHypotheses,resourceCells,QUERY_BOUND} from '../jobs/hypothesis-scenario.mjs';
const childEnv = overrides => {
  const env={...process.env,...overrides};
  delete env.NODE_TEST_CONTEXT;
  return env;
};

function fixture(t,alter=x=>x) {
  const root=mkdtempSync(join(tmpdir(),'hypothesis-offline-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  let mutated=false,n=0;
  return {root,scope:{enabled:true,ownerId:'p_owner',worldId:'fixture-world'},
    mutate:async()=>{mutated=true;},
    query:async()=>{
      const response={id:`query-${++n}`,result:{status:'done',code:'queried',evidence:{what:'nearest_blocks',
        blocks:resourceCells.map((pos,i)=>({pos,block:(i<2)!==mutated?'minecraft:oak_log':'minecraft:stone'}))}}};
      return alter(response,n);
    }};
}

test('authored offline observations exercise same bounded scenario, not Paper proof',async t=>{
  const report=await qualifyHypotheses(fixture(t));
  assert.equal(report.queries,QUERY_BOUND);
  assert.equal(report.modelRequests,0);
  assert.deepEqual(report.rows.map(r=>r.status),['retired','verified']);
  assert.deepEqual(report.rows[0].evidence.map(e=>e.episode),['before-a','before-b']);
  assert.equal(report.rows[0].counterexamples[0].id,'query-3');
  assert.deepEqual(report.rows[1].evidence.map(e=>e.id),['query-4','query-5']);
});

for(const [name,alter,pattern] of [
  ['RCON-only result',()=>({id:'operator',result:{status:'done',code:'queried',evidence:{what:'rcon',blocks:[]}}}),/nearest_blocks/],
  ['query refusal',r=>({...r,result:{status:'rejected',code:'not_in_claim'}}),/query did not complete/],
  ['missing receipt identity',r=>({...r,id:undefined}),/identity/],
  ['replayed receipt',r=>({...r,id:'same-query'}),/replayed/],
  ['unseen coordinate',r=>{r.result.evidence.blocks=[];return r;},/target observation/],
  ['ambiguous coordinate',r=>{r.result.evidence.blocks.push(r.result.evidence.blocks[0]);return r;},/ambiguous/],
  ['stale post-edit observation',(r,n)=>{if(n===3)r.result.evidence.blocks[0].block='minecraft:oak_log';return r;},/unexpected observed/],
  ['unvalidated replacement',(r,n)=>{if(n===5)r.result.evidence.blocks[3].block='minecraft:stone';return r;},/unexpected observed/],
]) test(`evidence rejects ${name}`,async t=>{
  await assert.rejects(qualifyHypotheses(fixture(t,alter)),pattern);
});

test('default physical test discovery skips without acquiring fixture or network',()=>{
  const env=childEnv({CRAFTMAX_HYPOTHESIS_PAPER:'',CRAFTMAX_CONFIG:'/nonexistent/not-read.json'});
  const run=spawnSync(process.execPath,['--test','evals/jobs/hypothesis-paper.test.mjs'],{cwd:new URL('../..',import.meta.url),env,encoding:'utf8',timeout:10000});
  assert.equal(run.status,0,run.stdout+run.stderr);
  assert.match(run.stdout,/# skipped 1/);
});

test('direct physical entry refuses missing consent and endpoint overrides before acquisition',()=>{
  for(const env of [
    {},
    {CRAFTMAX_HYPOTHESIS_PAPER:'1'},
    {CRAFTMAX_HYPOTHESIS_PAPER:'1',CRAFTMAX_JOBS_DISPOSABLE:'yes',CRAFTMAX_STATE:'/not-acquired',
      MC_HOST:'127.0.0.1',MC_PORT:'45665',RCON_PORT:'45675',ADAPTER_PORT:'45680',CRAFTMAX_CONFIG:'/not-read'},
  ]) {
    const script=`import {runHypothesisPaper} from './evals/jobs/hypothesis-paper.test.mjs'; try {await runHypothesisPaper();} catch(error) {console.error(error.message);process.exitCode=1;}`;
    const run=spawnSync(process.execPath,['--input-type=module','-e',script],{
      cwd:new URL('../..',import.meta.url),env:childEnv({CRAFTMAX_HYPOTHESIS_PAPER:'',CRAFTMAX_JOBS_DISPOSABLE:'',CRAFTMAX_CONFIG:'',CRAFTMAX_PROXY_URL:'',...env}),encoding:'utf8',timeout:10000});
    assert.notEqual(run.status,0);
    assert.match(run.stderr,/opt-in required|owned disposable server/);
    assert.doesNotMatch(run.stderr,/ENOENT|ECONNREFUSED/);
  }
});
