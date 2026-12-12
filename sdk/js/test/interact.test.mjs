import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validateMessage, validateParams, validateResult, actionSchema} from '../src/schema.mjs';

const pos = {x:2,y:77,z:0};
const params = args => ({body:'h_test',deadline_s:10,args});
const snapshot = powered => ({block:'minecraft:observer',powered,
  state:`minecraft:observer[facing=north,powered=${powered}]`});
const evidence = action => ({pos,action,before:snapshot(false),after:snapshot(true),changed:1});
const done = e => ({status:'done',code:'interacted',note:'',evidence:e});
const check = (v, ok) => assert.equal(v.ok,ok,v.errors.join('\n'));

test('interact accepts legacy open, modern actions and omitted toggle without mutating caller args',()=>{
  for(const args of [{...pos,open:true},{...pos,open:false},pos,
    ...['toggle','pulse','ignite'].map(action=>({...pos,action}))]) {
    const before=structuredClone(args);
    check(validateParams('mc.interact',params(args)),true);
    assert.deepEqual(args,before);
  }
  assert.equal(actionSchema('mc.interact').properties.args.properties.action.default,'toggle');
});

test('interact rejects mixed selectors, malformed actions, coordinates and unknown arguments',()=>{
  for(const args of [
    ...[true,false].flatMap(open=>['toggle','pulse','ignite'].map(action=>({...pos,open,action}))),
    ...['use','',null,1,true].map(action=>({...pos,action})),
    {...pos,open:0},{...pos,x:1.5},{x:2,y:77},{...pos,y:2048},
    {...pos,z:-30000001},{...pos,unexpected:true},
  ]) check(validateParams('mc.interact',params(args)),false);
});

test('interact validates modern and legacy evidence through both generic and operation-specific results',()=>{
  for(const e of [{pos,open:true,changed:1},{pos,open:false,changed:0},
    ...['toggle','pulse','ignite'].map(evidence),
    {...evidence('toggle'),before:{block:'minecraft:oak_door',open:false,state:'minecraft:oak_door[open=false]'},
      after:{block:'minecraft:oak_door',open:true,state:'minecraft:oak_door[open=true]'}},
    {...evidence('pulse'),changed:0},
  ]) {
    check(validateResult(undefined,done(e)),true);
    check(validateResult('mc.interact',done(e)),true);
  }
});

test('interact rejects incomplete, mixed and malformed modern receipts',()=>{
  const mutations=[
    e=>delete e.before,e=>delete e.after,e=>delete e.action,e=>delete e.after.state,
    e=>delete e.before.block,e=>{e.changed=2;},e=>{e.changed=0.5;},
    e=>{e.action='use';},e=>{e.after.state='';},e=>{e.after.powered=1;},
    e=>{e.after.open='true';},e=>{e.after.block='observer';},
    e=>{e.after.synthetic=true;},e=>{e.open=true;},
  ];
  for(const mutate of mutations) {
    const e=evidence('ignite');mutate(e);
    check(validateResult('mc.interact',done(e)),false);
  }
});

test('interact published examples cover every modern action/default and unchanged legacy format',()=>{
  for(const suffix of ['', '.toggle','.pulse','.ignite','.default']) {
    for(const kind of ['action','result']) {
      const fixture=JSON.parse(readFileSync(new URL(`../spec/v0.1/examples/valid/${kind}.mc.interact${suffix}.json`,import.meta.url)));
      check(validateMessage(fixture.direction,fixture.message,{op:fixture.op}),true);
    }
  }
});
