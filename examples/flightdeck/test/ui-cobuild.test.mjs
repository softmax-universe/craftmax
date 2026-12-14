import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,harness,response,wait} from './ui-harness.mjs';
import {createBuildPlanTracker} from '../build-plan.mjs';

function plan(body,x,{group='house',state='planned',...extra}={}) {
  return {body,owner:'p_owner',build_group:group,revision:1,job_status:'running',
    parts:[],materials:[],total:1,done:Number(state==='confirmed'),
    voxels:[{x,y:64,z:0,block:'minecraft:stone',state}],...extra};
}

test('solo grouped progress preserves the controller reported total',()=>{
  const boot=fixture();
  boot.build_plan=plan('h_a',0,{state:'confirmed',reported_total:51});
  const h=harness({boot});
  assert.match(h.$('build-toggle').title,/1\/51 blocks \(2%\)/);
});

test('a partial team projection shows confirmed and visible counts without a completion percentage',()=>{
  const boot=fixture();
  boot.build_plan={...plan('h_a',0,{state:'confirmed',reported_total:51}),
    collaborators:[plan('h_b',3,{state:'confirmed'})]};
  const h=harness({boot});
  assert.match(h.$('build-toggle').title,/2 confirmed · 2 shown \(incomplete projection\)/);
  assert.doesNotMatch(h.$('build-toggle').title,/%/);
});

test('a revision gap after a missed collaborator reset reconciles the old group from the HTTP snapshot',async()=>{
  const boot=fixture(), selected=plan('h_a',0), collaborator=plan('h_b',3,{state:'confirmed'});
  boot.build_plan={...selected,collaborators:[collaborator]};
  let pending;
  const h=harness({boot,fetcher:request=>request.path==='/api/build-plan'
    ? new Promise(resolve=>{pending=resolve;}) : undefined});
  assert.match(h.$('build-toggle').title,/1\/2 blocks/);
  const {voxels,...summary}=plan('h_b',99,{group:'sculpture'});
  h.event('voxel.delta',{...summary,base_revision:2,revision:3,upserts:voxels});
  assert.equal(h.calls.filter(call=>call.path==='/api/build-plan').length,2);
  pending(response({...selected,collaborators:[]}));
  await wait();
  assert.match(h.$('build-toggle').title,/0\/1 blocks/);
});

test('a newer confirmed dig supersedes an older placement regardless of selected helper',async()=>{
  const tracker=createBuildPlanTracker(), pos={x:0,y:64,z:0};
  const stone='minecraft:stone', air='minecraft:air';
  for(const [body,op,code,from,to] of [
    ['h_a','mc.place','placed',air,stone],['h_b','mc.dig','broken',stone,air],
  ]) {
    const action={id:body,body,owner:'p_owner',op,args:op==='mc.place'?{...pos,block:stone}:pos};
    tracker.consume('action.start',action);
    tracker.consume('action.result',{...action,receipt:{id:'wire-'+body,source:'adapter',
      result:{status:'done',code,note:'',evidence:{held:null,changed:[{pos,from,to}]}}}});
  }
  const members=['h_a','h_b'].map(body=>({...tracker.snapshot(body),build_group:'house',job_status:'running'}));
  for(const [selected,other] of [members,[...members].reverse()]) {
    const boot=fixture();
    boot.status.body=selected.body;
    boot.build_plan={...selected,collaborators:[other]};
    const h=harness({boot});
    assert.match(h.$('build-toggle').title,/0\/1 blocks \(0%\)/);
    await h.$('build-toggle').fire('click');
    assert.match(h.$('material-list').textContent,/minecraft:air/);
    assert.doesNotMatch(h.$('material-list').textContent,/minecraft:stone/);
  }
});
