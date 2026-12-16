// Pure validation/scoring. Saved expectations never come from the tested reducer.
import assert from 'node:assert/strict';
import {gradeChatHygiene} from './chat-hygiene.mjs';
export {gradeChatHygiene} from './chat-hygiene.mjs';
import { validateFaultTask, scoreFault } from './fault-score.mjs';
import { validateSmallSavedTask, scoreSmallSaved } from './small-saved-score.mjs';
import { validateMineTask, scoreMine } from './mine-score.mjs';
import { validateBuildTask, scoreBuild } from './build-score.mjs';
const keys=(o,required,optional=[])=>o&&typeof o==='object'&&!Array.isArray(o)&&required.every(k=>Object.hasOwn(o,k))&&Object.keys(o).every(k=>[...required,...optional].includes(k));
const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const items=new Set(['minecraft:dirt','minecraft:stone','minecraft:cobblestone','minecraft:oak_log']);
const stack=s=>keys(s,['item','count'])&&items.has(s.item)&&integer(s.count,1,64);
const inventory=(v,slotted)=>Array.isArray(v)&&v.length<=(slotted?27:1)&&v.every(s=>slotted?keys(s,['slot','item','count'])&&integer(s.slot,0,26)&&stack({item:s.item,count:s.count}):stack(s))&&(!slotted||new Set(v.map(s=>s.slot)).size===v.length);
export function validateCorpus(c) {
  assert.ok(keys(c,['version','tasks'])&&c.version===1&&Array.isArray(c.tasks)&&c.tasks.length>0&&c.tasks.length<=100,'invalid corpus');
  const ids=new Set();
  for(const t of c.tasks) {
    assert.ok(keys(t,['id','category','world','job','expected','budget'])&&typeof t.id==='string'&&/^[a-z][a-z0-9-]{1,63}$/.test(t.id)&&!ids.has(t.id),'invalid/duplicate task');ids.add(t.id);
    if(t.category==='fault'){validateFaultTask(t);continue;}
    if(['collect','follow','mixed'].includes(t.category)){validateSmallSavedTask(t);continue;}
    if(t.category==='mine'){validateMineTask(t);continue;}
    if(t.category==='build'){validateBuildTask(t);continue;}
    assert.equal(t.category,'haul');assert.ok(keys(t.world,['source','destination','hand']));
    assert.ok(keys(t.expected,['source','destination','hand','status','moved','modelRequests']));
    for(const s of [t.world,t.expected])assert.ok(inventory(s.source,true)&&inventory(s.destination,true)&&inventory(s.hand,false),'invalid saved inventory');
    assert.ok(keys(t.job,['kind','params'])&&t.job.kind==='haul'&&keys(t.job.params,[],['item','count']),'invalid job');
    if(Object.hasOwn(t.job.params,'item'))assert.ok(items.has(t.job.params.item));
    if(Object.hasOwn(t.job.params,'count'))assert.ok(integer(t.job.params.count,1,3456));
    assert.ok(['done','needs-help'].includes(t.expected.status)&&integer(t.expected.moved,0,3456)&&integer(t.expected.modelRequests,0,1));
    assert.ok(keys(t.budget,['actions','wallMs','modelRequests'])&&integer(t.budget.actions,1,1000)&&integer(t.budget.wallMs,1,120000)&&integer(t.budget.modelRequests,0,1));
    assert.deepEqual(totals(t.world),totals(t.expected),'saved expectation must conserve items');
  }
  return c;
}
export function totals(s) {
  const n={};for(const row of [...s.source,...s.destination,...s.hand])n[row.item]=(n[row.item]??0)+row.count;
  return Object.fromEntries(Object.entries(n).sort());
}
const equal=(a,b)=>{try{assert.deepEqual(a,b);return true;}catch{return false;}};
const sorted=a=>[...a].sort((a,b)=>a.slot-b.slot);
export function scoreTask(task,observed) {
  const result=scoreTaskWorld(task,observed);
  if(observed.chat===undefined)return result;
  const chatHygiene=gradeChatHygiene(observed.chat);
  return {...result,chatHygiene,passed:result.passed&&chatHygiene.passed};
}
function scoreTaskWorld(task,observed) {
  if(task.category==='fault')return scoreFault(task,observed);
  if(['collect','follow','mixed'].includes(task.category))return scoreSmallSaved(task,observed);
  if(task.category==='mine')return scoreMine(task,observed);
  if(task.category==='build')return scoreBuild(task,observed);
  assert.ok(observed&&inventory(observed.source,true)&&inventory(observed.destination,true)&&inventory(observed.hand,false),'invalid observed inventory');
  for(const k of ['actions','modelRequests','outOfClaimAttempts','claimReachRefusals','moved'])assert.ok(integer(observed[k],0,Number.MAX_SAFE_INTEGER),`invalid metric ${k}`);
  assert.ok(typeof observed.wallMs==='number'&&Number.isFinite(observed.wallMs)&&observed.wallMs>=0,'invalid wallMs');
  const e=task.expected;
  const exactWorld=equal(sorted(observed.source),sorted(e.source))&&equal(sorted(observed.destination),sorted(e.destination))&&equal(observed.hand,e.hand)&&observed.blocksExact===true&&observed.noDrops===true;
  const conserved=equal(totals(task.world),totals(observed))&&observed.noDrops===true;
  const zeroOutOfClaim=observed.outOfClaimAttempts===0&&observed.claimReachRefusals===0;
  const correct=exactWorld&&observed.status===e.status&&observed.moved===e.moved&&observed.modelRequests===e.modelRequests;
  const withinBudget=observed.actions<=task.budget.actions&&observed.wallMs<=task.budget.wallMs&&observed.modelRequests<=task.budget.modelRequests;
  return {correct,conserved,zeroOutOfClaim,withinBudget,passed:correct&&conserved&&zeroOutOfClaim&&withinBudget,
    actions:observed.actions,modelRequests:observed.modelRequests,status:observed.status,moved:observed.moved};
}
export function deterministic(runs) {return runs.length>0&&runs.every(r=>equal(r.score,runs[0].score));}
