import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { noResetTasks, noResetInitial, runNoReset, hygieneDelta } from '../jobs/no-reset.mjs';
const census=()=>({entities:['allay:baseline'],reservations:null,promptTokens:null,memoryTokens:null});
// Stateful offline transport, not Paper evidence. It computes inventory transfers,
// never reads task.expected to produce observations.
function rig({failAt=0,dirtyAt=0,missingAt=0,wrongAt=0,closeFails=false}={}){
  let a=32,b=0,calls=0,opens=0,closes=0;
  const states=[];
  return {states,get calls(){return calls;},get opens(){return opens;},get closes(){return closes;},async openHost(){
    opens++;
    return {adapter:'offline-test-double',async run(task){
      calls++;if(calls===failAt)throw Error('lost connection');
      const p=task.job.params,n=p.count;
      if(p.from.x<0){a-=n;b+=n;}else{b-=n;a+=n;}
      states.push([a,b]);
      const slots=n=>n?[{slot:0,item:'minecraft:dirt',count:n}]:[];
      return {a:slots(a),b:slots(b),hand:[],status:'done',moved:calls===wrongAt?0:n};
    },async hygiene(){return {...census(),entities:missingAt&&calls>=missingAt?[]:['allay:baseline',...(dirtyAt&&calls>=dirtyAt?['item:leak']:[])]};},
    async close(){closes++;if(closeFails)throw Error('cleanup failed');}};
  }};
}
test('five cumulative haul legs retain one acquisition and inventory with no reset hook',async()=>{
  const r=rig(),saved=[];const report=await runNoReset({openHost:r.openHost,persist:async x=>saved.push(x)});
  assert.equal(report.passed,true);assert.equal(report.passRate,1);assert.equal(report.requested,5);
  assert.deepEqual(report.tasks.map(t=>t.id),noResetTasks.map(t=>t.id));
  assert.deepEqual(r.states,[[24,8],[16,16],[20,12],[8,24],[16,16]]);
  assert.equal(r.opens,1);assert.equal(r.closes,1);assert.equal(saved.length,6);
  assert.equal(saved[0].tasks.length,1,'immutable persisted snapshots');
  assert.equal(report.tasks[4].carryOver.promptTokenGrowth,null);
  assert.deepEqual(noResetInitial,{a:[{slot:0,item:'minecraft:dirt',count:32}],b:[],hand:[]});
});
test('failed prefixes use the full five-task denominator and cleanup once',async()=>{
  for(const failAt of [1,3,5]){
    const r=rig({failAt}),report=await runNoReset({openHost:r.openHost});
    assert.equal(report.passed,false);assert.equal(report.passRate,(failAt-1)/5);
    assert.equal(report.tasks.length,failAt);assert.equal(report.tasks.at(-1).observation,undefined);
    assert.match(report.error,/lost connection/);assert.equal(r.calls,failAt);assert.equal(r.closes,1);
  }
});
test('scores and baseline helper survival are independent of later task success',async()=>{
  for(const patch of [{wrongAt:2},{dirtyAt:2},{missingAt:2}]){
    const r=rig(patch),report=await runNoReset({openHost:r.openHost});
    assert.equal(report.passed,false);assert.equal(r.calls,5);assert.equal(report.tasks[1].passed,false);
  }
});
test('hygiene keeps unknown signals null, measures available growth and catches reservations/entities',()=>{
  const before={...census(),reservations:0,promptTokens:100,memoryTokens:200};
  const delta=hygieneDelta(before,{entities:['allay:new'],reservations:2,promptTokens:125,memoryTokens:180});
  assert.deepEqual(delta,{orphanedEntities:['allay:new'],missingEntities:['allay:baseline'],leakedReservations:2,promptTokenGrowth:25,memoryTokenGrowth:-20,passed:false});
  assert.equal(hygieneDelta(census(),census()).leakedReservations,null);
  for(const k of ['reservations','promptTokens','memoryTokens'])for(const value of [undefined,'0',NaN,-1])assert.throws(()=>hygieneDelta(census(),{...census(),[k]:value}));
  assert.throws(()=>hygieneDelta(census(),{...census(),entities:['duplicate','duplicate']}));
});
test('acquisition, persistence and cleanup failures cannot pass',async()=>{
  const failed=await runNoReset({openHost:async()=>{throw Error('acquire failed');}});assert.equal(failed.passRate,0);assert.equal(failed.passed,false);
  const r=rig({closeFails:true}),report=await runNoReset({openHost:r.openHost});assert.equal(report.passed,false);assert.match(report.cleanupError,/cleanup failed/);
  const disk=rig();const unwritten=await runNoReset({openHost:disk.openHost,persist:async()=>{throw Error('disk full');}});
  assert.equal(unwritten.passed,false);assert.equal(disk.calls,1);assert.equal(disk.closes,1);assert.match(unwritten.error,/disk full/);
});
test('real no-reset Paper host rejects unsafe acquisition before network or lease access',()=>{
  const script=`import assert from 'node:assert/strict';import {openNoResetPaper} from ${JSON.stringify(new URL('../jobs/no-reset-paper.mjs',import.meta.url).href)};await assert.rejects(openNoResetPaper(),/requires/);`;
  const r=spawnSync(process.execPath,['--require',new URL('../../minds/test-support/no-network.cjs',import.meta.url).pathname,'--input-type=module','-e',script],{env:{PATH:process.env.PATH,HOME:process.env.HOME},encoding:'utf8',timeout:10000});
  assert.equal(r.status,0,r.stderr);
});
