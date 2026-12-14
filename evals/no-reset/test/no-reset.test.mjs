import '../../../minds/test-support/no-network.cjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {runSequence,offlineHost,EPISODES,BLOCK} from '../run.mjs';

test('five episodes retain one world, hand, storage and controller history',async()=>{
  let opens=0,closes=0;
  const report=await runSequence({openHost:async()=>{
    opens++;const h=offlineHost(),close=h.close;
    h.close=async()=>{closes++;await close();};return h;
  }});
  assert.equal(report.passed,true,JSON.stringify(report));
  assert.deepEqual(report.episodes.map(e=>e.id),EPISODES);
  assert.equal(report.taskPassRate,1);assert.equal(report.hygienePassRate,1);
  assert.equal(report.modelRequests,0);assert.equal(report.resetCount,0);
  assert.equal(opens,1);assert.equal(closes,1);
  for(let i=1;i<5;i++) assert.deepEqual(report.episodes[i].before,report.episodes[i-1].observation);
  const [gather,build,repair,expand,restock]=report.episodes;
  assert.equal(gather.observation.storage,12);
  assert.equal(build.observation.storage,8);
  assert.equal(repair.damageObserved.cells[1],'minecraft:air');
  assert.equal(repair.observation.cells[1],BLOCK);
  assert.ok(expand.controllerSequence>repair.controllerSequence);
  assert.equal(restock.controllerSequence,expand.controllerSequence);
  assert.ok(restock.storageSequence>gather.storageSequence);
});

test('mutant: retained terminal storage reservation fails hygiene despite five world passes',async()=>{
  const report=await runSequence({afterEpisode:({id,storage})=>{
    if(id==='gather') storage.reservations.gather=[{item:BLOCK,count:0}];
  }});
  assert.equal(report.taskPassRate,1,JSON.stringify(report));
  assert.equal(report.passed,false);
  assert.deepEqual(report.episodes[0].carryOver.leakedReservations,['gather']);
  assert.equal(report.episodes[0].taskPassed,true);
  assert.equal(report.episodes[0].passed,false);
});

test('orphan entity mutant is detected at every subsequent episode, not swept away',async()=>{
  const report=await runSequence({afterEpisode:({id,host})=>{
    if(id==='build') host.entities.add('orphan-display');
  }});
  assert.equal(report.taskPassRate,1);assert.equal(report.passed,false);
  assert.deepEqual(report.episodes.slice(1).map(e=>e.carryOver.orphanedEntities),Array(4).fill(['orphan-display']));
});

test('prompt-size regression: procedures cannot enter episodic preferences; projection stays bounded',async()=>{
  const report=await runSequence({afterEpisode:({runtime})=>{
    const procedure='Navigate to source. Take blocks. Place on supported frontier. '.repeat(500);
    assert.throws(()=>runtime.rememberPreference('procedure',procedure),/invalid owner preference/);
    assert.throws(()=>runtime.rememberPlace(procedure,{x:0,y:78,z:0}),/invalid named place/);
    const episodic=runtime.readMemory({readerId:'p_no-reset-owner'});
    assert.ok(!JSON.stringify(episodic).includes('supported frontier'));
    assert.deepEqual(Object.keys(episodic).sort(),['notes','places']);
  }});
  assert.equal(report.passed,true,JSON.stringify(report));
  const metrics=report.episodes.map(e=>e.carryOver);
  assert.ok(metrics.every(m=>m.promptTokensEstimate<512 && m.memoryTokensEstimate<256));
  assert.ok(metrics.slice(1).every(m=>m.promptGrowthEstimate===0 && m.memoryGrowthEstimate===0));
});

test('deterministic repeated runs match all scores, counts and estimates',async()=>{
  assert.deepEqual(await runSequence(),await runSequence());
});

test('helper disappearance fails closed instead of grading an absent helper',async()=>{
  const report=await runSequence({afterEpisode:({id,host})=>{
    if(id==='gather') host.entities.delete(host.body);
  }});
  assert.equal(report.passed,false);
  assert.match(report.error,/persistent helper entity disappeared/);
  assert.equal(report.episodes.length,0);
  assert.equal(report.taskPassRate,0);
});

test('interrupted sequence retains prefix rates with the five-task denominator',async()=>{
  let calls=0,closed=false;
  const report=await runSequence({openHost:async()=>{
    const host=offlineHost(),act=host.act;
    return {...host,act:async a=>{
      if(++calls===35) throw Error('mid-sequence fault');
      return act(a);
    },close:async()=>{closed=true;await host.close();}};
  }});
  assert.equal(report.passed,false);assert.equal(closed,true);
  assert.match(report.error,/mid-sequence fault/);
  assert.deepEqual(report.episodes.map(e=>e.id),['gather']);
  assert.equal(report.taskPassRate,0.2);assert.equal(report.hygienePassRate,0.2);
  assert.equal(report.actions,35);
});

test('failed action retains failed report and closes the single host',async()=>{
  let closed=false;
  const report=await runSequence({openHost:async()=>({...offlineHost(),
    act:async()=>{throw Error('fixture fault');},close:async()=>{closed=true;}})});
  assert.equal(report.passed,false);assert.match(report.error,/fixture fault/);assert.equal(closed,true);
});
