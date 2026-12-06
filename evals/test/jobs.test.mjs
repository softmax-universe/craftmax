import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { validateCorpus,scoreTask,deterministic } from '../jobs/score.mjs';
import { runSuite } from '../jobs/suite.mjs';
import { requireDisposable } from '../jobs/safety.mjs';
const corpus=JSON.parse(await readFile(new URL('../jobs/tasks.json',import.meta.url),'utf8'));
const clone=structuredClone;
function observation(t){return {...clone(t.expected),blocksExact:true,noDrops:true,outOfClaimAttempts:0,actions:8,wallMs:10,claimReachRefusals:0};}
test('saved haul corpus has ten unique, independently conserved exams',()=>{validateCorpus(corpus);assert.equal(corpus.tasks.length,10);});
test('invalid worlds, commands, unknown fields and duplicated slots fail closed',()=>{
  const mutations=[c=>c.tasks.push(c.tasks[0]),c=>c.tasks[0].world.source[0].item='dirt;op Owner',c=>c.tasks[0].world.source[0].count=65,c=>c.tasks[0].world.source.push(c.tasks[0].world.source[0]),c=>c.tasks[0].job.params.from={},c=>c.tasks[0].expected.moved=-1,c=>c.tasks[0].budget.actions=Infinity,c=>c.tasks[0].expected.source.push({slot:0,item:'minecraft:dirt',count:1})];
  for(const mutate of mutations){const c=clone(corpus);mutate(c);assert.throws(()=>validateCorpus(c));}
});
test('each exact expected scene passes; every required metric has a negative control',()=>{
  for(const t of corpus.tasks)assert.equal(scoreTask(t,observation(t)).passed,true,t.id);
  const t=corpus.tasks[0];
  for(const patch of [{destination:[]},{blocksExact:false},{noDrops:false},{outOfClaimAttempts:1},{status:'running'},{moved:2},{modelRequests:1},{actions:81},{wallMs:120001}])assert.equal(scoreTask(t,{...observation(t),...patch}).passed,false,JSON.stringify(patch));
});
test('malformed observed metrics fail closed rather than coercing',()=>{
  const t=corpus.tasks[0];
  for(const key of ['actions','modelRequests','outOfClaimAttempts','claimReachRefusals','moved'])
    for(const value of [-1,null,'8',1.5,NaN,Infinity,undefined])assert.throws(()=>scoreTask(t,{...observation(t),[key]:value}));
  for(const wallMs of [-1,null,'10',NaN,Infinity])assert.throws(()=>scoreTask(t,{...observation(t),wallMs}));
});
test('destructive scene loading requires explicit owned loopback authorization',()=>{
  const env={CRAFTMAX_JOBS_DISPOSABLE:'yes',CRAFTMAX_STATE:'/owned/state',MC_HOST:'127.0.0.1',MC_PORT:'38665',RCON_PORT:'38675',ADAPTER_PORT:'38680'};
  requireDisposable(env);
  for(const key of Object.keys(env)){const bad={...env};delete bad[key];assert.throws(()=>requireDisposable(bad));}
  for(const patch of [{MC_HOST:'example.com'},{CRAFTMAX_STATE:'relative'},{MC_PORT:'22'},{ADAPTER_PORT:'65536'}])assert.throws(()=>requireDisposable({...env,...patch}));
});
test('ten repeats compare score and action/model counts, not noisy raw wall time',async()=>{
  let calls=0,writes=0;
  const r=await runSuite({corpus,host:{async run(t){return {...observation(t),wallMs:++calls};}},repeats:10,persist:async()=>writes++});
  assert.equal(r.passed,true);assert.equal(calls,100);assert.equal(writes,101);assert.ok(r.tasks.every(t=>t.deterministic));
  const runs=r.tasks[0].runs;assert.equal(deterministic(runs),true);runs[9].score.actions++;assert.equal(deterministic(runs),false);
});
test('runtime failure persists partial non-passing report without fabricated results',async()=>{
  let calls=0,last;
  const r=await runSuite({corpus,host:{async run(t){if(++calls===2)throw Error('connection lost');return observation(t);}},persist:async r=>last=clone(r)});
  assert.equal(r.passed,false);assert.equal(r.tasks.length,2);assert.equal(last.tasks[1].runs[0].error,'connection lost');assert.equal(last.tasks[1].runs[0].score,undefined);
});
test('a failed score cannot be hidden by later passing tasks',async()=>{
  const r=await runSuite({corpus,host:{async run(t){return {...observation(t),noDrops:t.id!==corpus.tasks[0].id};}}});assert.equal(r.passed,false);
});
test('repeat bounds and malformed CLI arguments rejected without connecting',async()=>{
  for(const repeats of [0,11,1.5])await assert.rejects(()=>runSuite({corpus,host:{},repeats}));
  for(const args of [['--repeat','0'],['--repeat','10x'],['--only','missing'],['--repeat','2','extra']]) {
    const r=spawnSync(process.execPath,[new URL('../jobs/run.mjs',import.meta.url).pathname,...args],{encoding:'utf8'});assert.equal(r.status,2,r.stderr);
  }
});
