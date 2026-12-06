import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validateMineTask, scoreMine } from '../jobs/mine-score.mjs';
import { validateCorpus } from '../jobs/score.mjs';
import { runSuite } from '../jobs/suite.mjs';
const corpus=JSON.parse(await readFile(new URL('../jobs/mine-tasks.json',import.meta.url),'utf8'));
const observation=t=>({destination:structuredClone(t.expected.destination),hand:[],status:'done',mined:t.expected.mined,modelRequests:0,actions:20,wallMs:10,blocksExact:true,noDrops:true,outOfClaimAttempts:0,claimReachRefusals:0});
test('five saved mining exams have independent exact inventory expectations',()=>{
  assert.equal(corpus.tasks.length,5);validateCorpus(corpus);
  for(const t of corpus.tasks){validateMineTask(t);assert.equal(scoreMine(t,observation(t)).passed,true);}
});
test('mine scene commands, geometry, extra fields and impossible conservation fail closed',()=>{
  for(const change of [t=>t.world.box.min.x=-9,t=>t.world.box.max.y=90,t=>t.world.box.min.x=1.5,t=>t.world.box.max.x=-1,t=>t.job.kind='haul',t=>t.world.command='op Owner',t=>t.expected.destination[0].count++,t=>t.expected.mined++,t=>t.budget.wallMs=Infinity,t=>t.expected.hand=[{item:'minecraft:stone',count:1}]]){
    const t=structuredClone(corpus.tasks[0]);change(t);assert.throws(()=>validateMineTask(t));
  }
});
test('mine scoring refuses lost drops, wrong blocks, status, counts, and budget excess',()=>{
  const t=corpus.tasks[0];
  for(const patch of [{destination:[]},{hand:[{item:'minecraft:dirt',count:1}]},{blocksExact:false},{noDrops:false},{status:'running'},{mined:0},{modelRequests:1},{outOfClaimAttempts:1},{claimReachRefusals:1},{actions:1001},{wallMs:120001}])assert.equal(scoreMine(t,{...observation(t),...patch}).passed,false,JSON.stringify(patch));
  for(const k of ['mined','actions','modelRequests','outOfClaimAttempts','claimReachRefusals','wallMs'])for(const value of [undefined,null,'1',-1,NaN,Infinity])assert.throws(()=>scoreMine(t,{...observation(t),[k]:value}));
});
test('actual suite dispatch scores mining and preserves partial failed evidence',async()=>{
  let calls=0;
  const report=await runSuite({corpus,repeats:10,host:{async run(t){calls++;return observation(t);}}});
  assert.equal(report.passed,true);assert.equal(calls,50);assert.ok(report.tasks.every(t=>t.deterministic));
  calls=0;const failed=await runSuite({corpus,host:{async run(t){if(++calls===2)throw Error('lost connection');return observation(t);}}});
  assert.equal(failed.passed,false);assert.equal(failed.tasks[1].runs[0].error,'lost connection');assert.equal(failed.tasks[1].runs[0].score,undefined);
});
