import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validateCorpus, scoreTask, deterministic } from '../jobs/score.mjs';
import { runSuite } from '../jobs/suite.mjs';
const corpus=JSON.parse(await readFile(new URL('../jobs/fault-tasks.json',import.meta.url)));
import { initialMemory, step } from '../../minds/core/index.js';
test('every fault job uses the landed public job contract and starts real work',()=>{
 for(const t of corpus.tasks){let m=initialMemory('h_fault');if(t.job.kind==='mine')m=step({kind:'mine.context',body:'h_fault',payload:{claim:{min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7}},pos:{x:0,y:79,z:0}}},m).memory;
 const out=step({kind:'job.start',body:'h_fault',payload:{id:t.id,...t.job}},m);assert.equal(out.memory.job?.status,'running');assert.ok(out.actions.length>0);}
});
const observation=t=>({...structuredClone(t.expected),actions:5,wallMs:1,outOfClaimAttempts:0,claimReachRefusals:0,rejected:1,killObserved:true,rejectedKind:t.job.kind==='mine'?'mc.dig':'mc.take',blocksExact:true,noDrops:true});
test('default manifest union contains all 29 unique saved scene IDs and five fault families',async()=>{
 const corpora=await Promise.all(['tasks','mine-tasks','build-tasks','small-saved-tasks','fault-tasks'].map(async n=>JSON.parse(await readFile(new URL(`../jobs/${n}.json`,import.meta.url)))));
 const all=validateCorpus({version:1,tasks:corpora.flatMap(c=>c.tasks)});assert.equal(all.tasks.length,29);assert.equal(new Set(all.tasks.map(t=>t.id)).size,29);
 assert.deepEqual([...new Set([...corpus.tasks.map(t=>t.job.kind),...corpora[3].tasks.filter(t=>t.world.fault!=='none').map(t=>t.category)])].sort(),['build','collect','follow','haul','mine']);
});
test('fault Paper host requires destructive authorization before fixture acquisition',async()=>{
 const {runFault}=await import('../jobs/fault-paper.mjs');const previous=process.env.CRAFTMAX_JOBS_DISPOSABLE;delete process.env.CRAFTMAX_JOBS_DISPOSABLE;
 try{await assert.rejects(runFault(corpus.tasks[0]),/CRAFTMAX_JOBS_DISPOSABLE/);}finally{if(previous!==undefined)process.env.CRAFTMAX_JOBS_DISPOSABLE=previous;}
});
test('saved fault corpus and unchanged independently authored expectations validate',()=>{assert.equal(validateCorpus(corpus),corpus);for(const t of corpus.tasks)assert.equal(scoreTask(t,observation(t)).passed,true);});
test('fault grader fails missing kill, wrong receipts, mutations, counts and budgets',()=>{
 for(const t of corpus.tasks)for(const delta of [{killObserved:false},{rejected:0},{rejectedKind:'mc.place'},{status:'done'},{moved:1},{blocksExact:false},{noDrops:false},{hand:[{item:'minecraft:dirt',count:1}]},{source:[] ,destination:[{slot:0,item:'minecraft:dirt',count:1}]},{outOfClaimAttempts:1},{claimReachRefusals:1},{actions:t.budget.actions+1},{modelRequests:1},{wallMs:t.budget.wallMs+1}])assert.equal(scoreTask(t,{...observation(t),...delta}).passed,false,JSON.stringify(delta));
});
test('fault manifest rejects malformed jobs, expectations, inventories and metrics',()=>{
 for(const t of corpus.tasks){for(const mutate of [v=>v.expected.moved=1,v=>v.expected.hand.push({item:'minecraft:dirt',count:1}),v=>v.job.params={},v=>v.world.source=[{slot:0,item:'minecraft:dirt',count:-1}],v=>v.budget.actions=NaN]){const bad=structuredClone(t);mutate(bad);assert.throws(()=>validateCorpus({version:1,tasks:[bad]}));}
 for(const k of ['actions','modelRequests','rejected','moved','outOfClaimAttempts','claimReachRefusals','wallMs'])assert.throws(()=>scoreTask(t,{...observation(t),[k]:NaN}));}
});
test('all saved fault scenes retain bounded deterministic scores across ten offline host calls',async()=>{
 const report=await runSuite({corpus,repeats:10,host:{run:async t=>observation(t)}});assert.equal(report.passed,true);assert.equal(report.tasks.length,3);assert.equal(report.tasks.flatMap(t=>t.runs).length,30);assert.ok(report.tasks.every(t=>deterministic(t.runs)));
});
