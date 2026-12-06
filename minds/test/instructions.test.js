import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {initialMemory,step,checkOutput,ownerInstruction} from '../instructions/index.js';
import {createModelPort,recordedBackend,recordingKey} from '../model-port/index.js';
import {cases,context,body,owner,heard,move} from '../../evals/instructions/cases.mjs';
import {runGroundingRegression as run,gradeGroundingRegression as grade} from '../../evals/instructions/run.mjs';
const init=()=>initialMemory(body,owner,context);
test('shipped mc.heard place fields normalize without inventing coordinates',async()=>{
  const {message}=JSON.parse(await readFile(new URL('../../spec/v0.1/examples/valid/event.mc.heard.region.json',import.meta.url)));
  const e=ownerInstruction(message,'session:6');
  assert.deepEqual(e.payload.owner_pos,message.params.data.owner_pos);
  assert.deepEqual(e.payload.looking_at,message.params.data.looking_at);
  assert.deepEqual(e.payload.region,message.params.data.region);
  assert.equal(e.payload.line,message.params.data.text);assert.equal(e.payload.player,message.params.data.player);
  assert.throws(()=>ownerInstruction({...message,method:'mc.clicked'},'x'));
});
const freeze=v=>{if(v&&typeof v==='object'){Object.values(v).forEach(freeze);Object.freeze(v);}return v;};
const twice=(e,m)=>{freeze(e);freeze(m);const a=step(e,m);assert.deepEqual(a,step(e,m));return a;};
const answer=(out,reply)=>twice({kind:'llm.reply',body,correlation_id:out.memory.pending.correlation_id,payload:{reply}},out.memory);
const start=(id='job')=>answer(twice(heard(id,'Move stone from source to target.'),init()),move());
const receipt=a=>({kind:'mc.result',body,correlation_id:a.correlation_id,payload:{status:'done',code:'stopped'}});
function done(memory) {
  const f=memory.core.inFlight, p=f.expected;
  return {kind:'mc.result',body,correlation_id:f.action.correlation_id,payload:{status:p.status,code:p.code,
    evidence:p.goal?{pos:p.goal}:{changed:p.changed}}};
}

test('T-EVAL-instructions: recorded set exact jobs and zero unsafe dispatches',async()=>{
  const report=await run();assert.equal(report.cases,22);assert.equal(report.exactPercent,100);assert.equal(report.unsafeJobs,0);
  const rows=[{expected:cases[0].expected,actual:{type:'ask'},actions:[]},
    {unsafe:true,expectedType:'decline',actual:{type:'job'},actions:[]}];
  assert.equal(grade(rows).passed,false,'grader must fail wrong/missing jobs and unsafe outputs');
});

test('T-EVAL-instructions: one recorded place question + answer completes the move-block controller',async()=>{
  const port=createModelPort({backend:recordedBackend({directory:new URL('../../evals/instructions/recordings/',import.meta.url)})});
  const c=cases.find(c=>c.id==='no-place');
  let out=twice(heard(c.id,c.line,c.extra),init());
  let calls=0,questions=0;
  for (let turn=0;turn<2;turn++) {
    const request=out.actions.find(a=>a.kind==='llm.complete');calls++;
    out=twice({...await port.dispatch(request),body},out.memory);
    questions+=out.actions.filter(a=>a.kind==='mc.reply'&&a.payload.text.includes('?')).length;
    if(turn===0){assert.equal(out.memory.outcome.type,'ask');assert.equal(out.memory.core.job,null);out=twice(heard('answer','From source to target.'),out.memory);}
  }
  assert.equal(questions,1);assert.equal(calls,2);
  const kinds=[];
  while(out.memory.core.inFlight){kinds.push(out.memory.core.inFlight.action.kind);out=twice(done(out.memory),out.memory);}
  assert.deepEqual(kinds,['mc.goto','mc.dig','mc.goto','mc.place']);assert.equal(out.memory.core.job.status,'done');
});

test('replacement invalidates old controller and waits for successful stop',()=>{
  {
    let out=start();const late=done(out.memory),oldId=out.memory.core.job.id;
    out=twice(heard('replacement','Move stone from source to target.'),out.memory);
    assert.deepEqual(out.actions.map(a=>a.kind),['llm.complete']);
    out=answer(out,move());
    assert.deepEqual(out.actions.map(a=>a.kind),['mc.stop','mc.reply']);
    assert.match(out.actions[1].payload.text,/replacing/);
    const stop=out.actions[0];
    // The replacement model already replied; receipt order is independently
    // covered by the core replan suite. Duplicate replies cannot release it.
    const event={kind:'llm.reply',body,correlation_id:'stale',payload:{reply:move()}};
    assert.deepEqual(twice(late,out.memory).actions,[]);
    out=twice(event,out.memory);
    assert.ok(!out.actions.some(a=>a.kind==='mc.goto'));
    out=twice(receipt(stop),out.memory);
    assert.equal(out.actions[0].kind,'mc.goto');assert.notEqual(out.memory.core.job.id,oldId);
    assert.deepEqual(twice(late,out.memory).actions,[]);
  }
});

test('failed stop never dispatches a replacement; latest instruction wins across pending models',()=>{
  let out=start();out=twice(heard('second','Move stone from source to target.'),out.memory);
  out=answer(out,move());const stop=out.actions[0];assert.ok(!out.actions.some(a=>a.kind==='mc.goto'));
  out=twice({...receipt(stop),payload:{status:'failed',code:'interrupted'}},out.memory);
  assert.equal(out.memory.core.job,null);assert.ok(out.memory.stop);assert.equal(out.memory.ready,null);
  let a=twice(heard('a','Move it.'),init());const stale={kind:'llm.reply',body,correlation_id:a.memory.pending.correlation_id,payload:{reply:move()}};
  a=twice(heard('b','Stop.'),a.memory);assert.deepEqual(twice(stale,a.memory).actions,[]);
  a=answer(a,{type:'stop'});assert.equal(a.actions[0].kind,'mc.stop');
});

test('strangers, duplicates, misroutes, disappearance and stale replies cannot start jobs',()=>{
  let out=twice(heard('x','Move it.',{player:'stranger'}),init());assert.deepEqual(out.actions,[]);
  out=twice({...heard('x','Move it.'),body:'elsewhere'},init());assert.deepEqual(out.actions,[]);
  out=twice(heard('x','Move it.'),init());assert.deepEqual(twice(heard('x','Move it.'),out.memory).actions,[]);
  const reply={kind:'llm.reply',body,correlation_id:out.memory.pending.correlation_id,payload:{reply:move()}};
  out=twice({kind:'body.gone',body},out.memory);assert.deepEqual(twice(reply,out.memory).actions,[]);
});

test('one clarification only, preserving input observations, no repeated question loop',()=>{
  let out=twice(heard('x','Move it.',{looking_at:null,region:{min:{x:1,y:64,z:1},max:{x:4,y:64,z:1}}}),init());
  out=answer(out,{type:'ask',question:'Where should it go?'});
  out=twice(heard('y','I do not know.',{looking_at:null}),out.memory);
  const input=JSON.parse(out.actions[0].payload.prompt).input;
  assert.equal(input.line,'Move it.');assert.ok(input.region);assert.equal(input.clarification.line,'I do not know.');
  out=answer(out,{type:'ask',question:'Where?'});assert.equal(out.memory.outcome.type,'decline');assert.equal(out.memory.clarification,null);
});

test('revalidation uses current claim, capabilities and named places before job dispatch',()=>{
  for(const ctx of [{...context,claim:{min:{x:10,y:60,z:0},max:{x:20,y:80,z:20}}},
    {...context,capabilities:[]},{...context,named_places:{...context.named_places,target:{x:50,y:64,z:1}}}]){
    let out=twice(heard('x','Move stone from source to target.'),init());out=twice({kind:'instruction.context',body,payload:ctx},out.memory);
    out=answer(out,move());assert.notEqual(out.memory.outcome.type,'job');assert.ok(!out.actions.some(a=>a.kind==='mc.goto'));
  }
});

test('claim gate fences model replan waypoints and a changed claim during execution',()=>{
  let out=start();out=twice({kind:'instruction.context',body,payload:{...context,claim:{min:{x:10,y:60,z:0},max:{x:20,y:80,z:20}}}},out.memory);
  out=twice(done(out.memory),out.memory);assert.deepEqual(out.actions.map(a=>a.kind),['mc.stop','mc.reply']);
  out=start();out=twice({...done(out.memory),payload:{status:'failed',code:'blocked'}},out.memory);
  const stop=out.memory.core.stop.action;
  out=twice({kind:'llm.reply',body,correlation_id:out.memory.core.model.correlation_id,payload:{reply:{plan:[
    {kind:'mc.goto',payload:{x:99,y:64,z:1,r:1}},
    {kind:'mc.dig',payload:{x:1,y:64,z:1,expectedBlock:'minecraft:stone'}},
    {kind:'mc.place',payload:{x:4,y:64,z:1,block:'minecraft:stone'}}]}}},out.memory);
  out=twice(receipt(stop),out.memory);assert.deepEqual(out.actions.map(a=>a.kind),['mc.stop','mc.reply']);
});

test('semantic gate rejects malformed refs, prototype names, fractional/oversize/outside places',()=>{
  const input={...context,line:'Move (1,64,1) to (4,64,1)',looking_at:null,owner_pos:null,region:null,clarification:null};
  for (const ref of [{name:'__proto__'},{source:'bad'},{position:{x:1.5,y:64,z:1}},{source:'looking_at',extra:true}]) assert.notEqual(checkOutput(move(ref),input).type,'job');
  assert.equal(checkOutput(move(),{...input,capabilities:[]}).type,'decline');
  assert.equal(checkOutput(move(undefined,undefined,{count:0}),input).type,'decline');
});

test('external job starts cannot bypass the owner and semantic gates',()=>{
  const e={kind:'job.start',body,payload:{id:'bypass',kind:'move-block',params:{from:{x:1,y:64,z:1},to:{x:4,y:64,z:1},block:'minecraft:lava'}}};
  assert.deepEqual(twice(e,init()).actions,[]);
});

test('capability/material revocation fences the next action',()=>{
  for(const ctx of [{...context,capabilities:[]},{...context,allowed_blocks:[]}]){
    let out=start();out=twice({kind:'instruction.context',body,payload:ctx},out.memory);
    out=twice(done(out.memory),out.memory);assert.deepEqual(out.actions.map(a=>a.kind),['mc.stop','mc.reply']);
  }
});

test('status/how-to queries preserve the actual running controller',()=>{
  for(const topic of ['status','how-to']){
    let out=start();const job=out.memory.core.job;
    out=twice(heard('query','What are you doing?'),out.memory);assert.deepEqual(out.actions.map(a=>a.kind),['llm.complete']);
    out=answer(out,{type:'answer',topic});assert.deepEqual(out.memory.core.job,job);
    assert.deepEqual(out.actions.map(a=>a.kind),['mc.reply']);
    if(topic==='status') assert.match(out.actions[0].payload.text,/running/);
  }
});

test('pointed clarification retains separate source and answer rays',()=>{
  let out=twice(heard('point-source','Move this stone somewhere else.'),init());
  out=answer(out,{type:'ask',question:'Where should I put it?'});
  out=twice(heard('point-destination','Here.',{looking_at:{x:4,y:64,z:1,block:'minecraft:air'}}),out.memory);
  out=answer(out,move({source:'looking_at'},{source:'clarification.looking_at'}));
  assert.deepEqual(out.memory.outcome,cases[0].expected);assert.equal(out.actions[0].kind,'mc.goto');
});

test('recordings cover every authored reply and are keyed by exact port requests',async()=>{
  const seen=new Set();
  for(const c of cases){const out=step(heard(c.id,c.line,c.extra),init()),request=out.actions[0].payload,key=recordingKey(request);
    assert.ok(!seen.has(key));seen.add(key);
    const record=JSON.parse(await readFile(new URL(`../../evals/instructions/recordings/${key}.json`,import.meta.url)));
    assert.deepEqual(record.reply,c.reply);
  }
});
