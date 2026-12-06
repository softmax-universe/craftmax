import test from 'node:test';
import assert from 'node:assert/strict';
import {loadPrograms,context} from '../../evals/programs/cases.mjs';
import {initialMemory,step} from '../programs/index.js';
import {programSchema} from '../programs/schema.js';
import Ajv from 'ajv';
const valid=new Ajv({strict:true}).compile(programSchema);
const rows=await loadPrograms();
test('program arrival uses the floored wire cell, including open upper faces',()=>{
  const row=rows[0], body='body',owner='owner';
  const start=()=>step({kind:'program.offer',body,payload:{id:'arrival',player:owner,program:row.program}},initialMemory(body,owner,context));
  for(const [pos,accepted] of [
    [{x:1,y:79,z:-1},true], // Actual feet can be (1.1,79.8,-0.1).
    [{x:2,y:80,z:0},true], // Closed lower-face tangency at exactly radius 1.
    [{x:-1,y:80,z:0},false], // Only an excluded upper face touches the sphere.
    [{x:3,y:80,z:0},false],
    [{x:1,y:78,z:-2},false],
    [{x:1.1,y:80,z:0},false],
    [{x:1,y:80},false],
  ]) {
    const out=start(),a=out.actions[0];
    const next=step({kind:'mc.result',body,correlation_id:a.correlation_id,payload:{status:'done',code:'arrived',evidence:{pos}}},out.memory);
    assert.equal(next.actions[0].kind,accepted?'mc.dig':'mc.stop',JSON.stringify(pos));
  }
});
for(const row of rows) test(`hand-written program ${row.case_id}: checked corpus intent, four acts and fresh goal`,()=>{
  assert.equal(valid(row.program),true,JSON.stringify(valid.errors));
  const {source,target}=row.fixture;
  const expected=[['mc.goto',{...source,y:80,r:1}],['mc.dig',{...source,expectedBlock:'minecraft:stone'}],
    ['mc.goto',{...target,y:80,r:1}],['mc.place',{...target,block:'minecraft:stone',face:'top'}]];
  let memory=initialMemory('body','owner',context);
  const advance=(kind,payload,correlation_id)=>{
    const e={kind,body:'body',payload,correlation_id};
    const before=JSON.stringify({e,memory});
    const freeze=v=>{if(v&&typeof v==='object'){Object.freeze(v);Object.values(v).forEach(freeze);}};
    freeze(e);freeze(memory);
    const a=step(e,memory);assert.deepEqual(a,step(e,memory));assert.equal(JSON.stringify({e,memory}),before);
    memory=JSON.parse(JSON.stringify(a.memory));return a.actions;
  };
  let actions=advance('program.offer',{id:row.case_id,player:'owner',program:row.program});
  for(const [kind,args] of expected) {
    assert.equal(actions.length,1);const a=actions[0];assert.equal(a.kind,kind);assert.deepEqual(a.payload,args);
    const pos={x:args.x,y:args.y,z:args.z};
    const evidence=kind==='mc.goto'?{pos}:{changed:[{pos,from:kind==='mc.dig'?'minecraft:stone':'minecraft:air',to:kind==='mc.dig'?'minecraft:air':'minecraft:stone'}],held:null};
    actions=advance('mc.result',{status:'done',code:({'mc.goto':'arrived','mc.dig':'broken','mc.place':'placed'})[kind],evidence},a.correlation_id);
  }
  assert.equal(memory.job.status,'checking');assert.deepEqual(actions,[]);
  advance('job.done',{done:true});assert.equal(memory.job.status,'checking');
  advance('mc.state',{scan:[{pos:target,block:'minecraft:air'}]});assert.equal(memory.job.status,'checking');
  advance('mc.state',{scan:[{pos:target,block:'minecraft:stone'}]});assert.equal(memory.job.status,'done');
});
