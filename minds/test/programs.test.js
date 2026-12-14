import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import Ajv from 'ajv';
import Ajv2020 from 'ajv/dist/2020.js';
import {initialMemory,step,parseProgram,checkKit,impacts} from '../programs/index.js';
import {programSchema} from '../programs/schema.js';
import {createModelPort,scriptedBackend} from '../model-port/index.js';
const body='h_7f3a9c2e', owner='p_19c2b04d';
const p={x:4,y:64,z:1};
const kit={claim:{min:{x:0,y:0,z:0},max:{x:20,y:100,z:20}},capabilities:Object.keys(impacts),allowed_blocks:['minecraft:stone']};
const go=(x=4)=>({act:'mc.goto',args:{...p,x,r:1}});
const place={act:'mc.place',args:{...p,block:'minecraft:stone',face:'top'}};
const dig={act:'mc.dig',args:{...p,expectedBlock:'minecraft:stone'}};
const join=(left,right,op=';')=>({join:op,left,right});
const program=(node=place)=>({version:1,do:node,until:{blockAt:p,is:'minecraft:stone'}});
const event=(kind,payload={},correlation_id)=>({kind,body,payload,...(correlation_id?{correlation_id}:{})});
const offer=(node=place,id='job1')=>event('program.offer',{id,player:owner,program:program(node)});
function freeze(v) {if(v&&typeof v==='object'){Object.freeze(v);Object.values(v).forEach(freeze);}return v;}
function twice(e,m) {
  const before=JSON.stringify({e,m});freeze(e);freeze(m);
  const a=step(e,m),b=step(e,m);assert.deepEqual(a,b);assert.equal(JSON.stringify({e,m}),before);return a;
}
const start=(node=place)=>twice(offer(node),initialMemory(body,owner,kit));
function done(out,ok=true) {
  const a=out.memory.inFlight.action, args=a.payload;
  const evidence=a.kind==='mc.goto'?{pos:{x:args.x,y:args.y,z:args.z}}:
    {changed:[{pos:p,from:a.kind==='mc.dig'?'minecraft:stone':'minecraft:air',to:a.kind==='mc.dig'?'minecraft:air':'minecraft:stone'}],held:null};
  return twice(event('mc.result',ok?{status:'done',code:({'mc.goto':'arrived','mc.dig':'broken','mc.place':'placed'})[a.kind],evidence}:{status:'failed',code:'not_in_claim',evidence:{}},a.correlation_id),out.memory);
}
function stopped(out) {return twice(event('mc.result',{status:'done',code:'stopped'},out.memory.stop),out.memory);}
const state=(block='minecraft:stone')=>event('mc.state',{near:[],scan:[{pos:p,block}]});
const valid=new Ajv({strict:true}).compile(programSchema);

test('program grammar: every leaf is a valid existing wire act and model JSON schema agrees',async()=>{
  const wire=new Ajv2020({strict:true});
  const root=new URL('../../spec/v0.1/',import.meta.url);
  wire.addSchema(JSON.parse(await readFile(new URL('defs.json',root),'utf8')));
  for(const file of await readdir(new URL('ops/',root))) wire.addSchema(JSON.parse(await readFile(new URL('ops/'+file,root),'utf8')));
  for(const node of [go(),dig,place,join(go(),place,'&&'),join(go(),place,'||'),{repeat:3,do:go()},
    {let:'ok',do:dig},{if:{binding:'ok'},then:go(),else:place},{if:program().until,then:go(),else:place}]) {
    const data=program(node);assert.equal(valid(data),true,JSON.stringify(valid.errors));
    assert.deepEqual(parseProgram(JSON.stringify(data)),data);assert.equal(checkKit(data,kit),true);
  }
  for(const n of [go(),dig,place]) assert.equal(wire.getSchema(`https://softmax.com/craftmax/spec/v0.1/ops/${n.act}.json`)({body,deadline_s:10,args:n.args}),true);
});

test('program grammar: reject code, unknown fields/acts, bad coords, air edits, invalid counts and faces',()=>{
  for(const data of ['loop { eval(code) }',null,{}, {...program(),done:true},program({...go(),act:'mc.craft'}),
    program({...place,args:{...place.args,face:'up'}}),program({...place,args:{...place.args,block:'minecraft:air'}}),
    program({...go(),args:{...go().args,y:2048}}),program({...go(),args:{...go().args,x:1.5}}),
    program({repeat:17,do:go()}),program({repeat:0,do:go()}),program({let:'__proto__',do:go()}),
    {...program(),until:{binding:'done'}},program({...go(),args:{...go().args,evil:1}})]) assert.throws(()=>parseProgram(data));
  assert.throws(()=>parseProgram(' '.repeat(32769)));
  let n=go();for(let i=0;i<9;i++) n={repeat:1,do:n};assert.throws(()=>parseProgram(program(n)));
  const full=d=>d?join(full(d-1),full(d-1)):go();assert.throws(()=>parseProgram(program(full(6))));
});

test('program kit: reject unsupported/out-of-claim/material in unselected branch and goal',()=>{
  for(const data of [program(go(21)),program({if:{binding:'false'},then:go(),else:go(99)}),
    {...program(),until:{blockAt:{...p,x:21},is:'minecraft:air'}},program({...place,args:{...place.args,block:'minecraft:dirt'}})]) {
    assert.equal(checkKit(parseProgram(data),kit),false);
    assert.ok(twice({...offer(),payload:{id:'bad',player:owner,program:data}},initialMemory(body,owner,kit)).actions.every(a=>a.kind==='mc.reply'));
  }
});

for(const op of [';','&&','||']) for(const ok of [false,true]) test(`program join ${op}, left success=${ok}`,()=>{
  let out=start(join(go(),place,op));out=done(out,ok);
  if(!ok){assert.deepEqual(out.actions.map(a=>a.kind),['mc.stop']);out=stopped(out);}
  assert.equal(out.actions.some(a=>a.kind==='mc.place'),op===';'||(op==='&&'?ok:!ok));
  if(!ok) assert.equal(out.memory.job.failure.reason.code,'not_in_claim');
});

test('program bounded repeat and let/if bindings execute without I/O and survive serialization',()=>{
  let out=start(join({let:'ok',do:go()},{if:{binding:'ok'},then:{repeat:3,do:go(5)},else:place},'&&'));
  const acts=[];
  while(out.memory.inFlight){acts.push(out.memory.inFlight.action.kind);out=done(JSON.parse(JSON.stringify(out)));}
  assert.deepEqual(acts,['mc.goto','mc.goto','mc.goto','mc.goto']);
  assert.equal(out.memory.job.status,'checking');assert.equal(out.memory.job.bindings.ok,true);
});

test('program unknown branch condition fails closed, known observed condition selects else',()=>{
  const n=join(go(),{if:{blockAt:p,is:'minecraft:stone'},then:go(5),else:place});
  let out=start(n);out=done(out);assert.equal(out.memory.job.status,'needs-help');
  out=start(n);out=twice(state('minecraft:air'),out.memory);out=done(out);
  assert.equal(out.actions[0].kind,'mc.place');
});

test('program completion: cached state, missing/clipped/conflicting cells and model done cannot close until',()=>{
  let out=start();out=twice(state(),out.memory);out=done(out);
  assert.equal(out.memory.job.status,'checking');
  for(const e of [event('llm.reply',{reply:{done:true}}),event('job.done',{}),state('minecraft:air'),event('mc.state',{scan:[]}),
    event('mc.state',{near:[{pos:p,block:'minecraft:air'}],scan:[{pos:p,block:'minecraft:stone'}]})]){
    out=twice(e,out.memory);assert.equal(out.memory.job.status,'checking');
  }
  out=twice(state(),out.memory);assert.equal(out.memory.job.status,'done');assert.equal(out.actions.length,1);
  assert.deepEqual(twice(state(),out.memory).actions,[]);
});

test('legacy program completion accepts an explicit goal cell in a truncated Paper snapshot',()=>{
  let out=done(start());
  out=twice(event('mc.state',{...state().payload,truncated:true}),out.memory);
  assert.equal(out.memory.job.status,'done');
  assert.equal(out.actions[0].kind,'mc.reply');
});

test('program preemption: come-here offer during place waits for exact act receipt, then replaces',()=>{
  let out=start();const old=out.memory.inFlight.action;
  out=twice(offer(go(10),'come-here'),out.memory);
  assert.deepEqual(out.actions.map(a=>a.kind),['mc.reply']);assert.equal(out.memory.inFlight.action.kind,'mc.place');
  assert.equal(out.memory.inFlight.impact,0.8);
  assert.deepEqual(twice(event('mc.result',{status:'done',code:'placed'},'wrong'),out.memory).actions,[]);
  out=done(out);assert.equal(out.actions[0].kind,'mc.goto');assert.equal(out.memory.job.id,'come-here');
  assert.deepEqual(twice(event('mc.result',{},old.correlation_id),out.memory).actions,[]);
});

test('program stop never waits; late results cannot run queued work, successful stop gates new offers',()=>{
  let out=start();const old=out.memory.inFlight.action;
  out=twice(offer(go(),'queued'),out.memory);out=twice(event('owner.stop',{player:owner}),out.memory);
  assert.deepEqual(out.actions.map(a=>a.kind),['mc.stop','mc.reply']);assert.equal(out.memory.queued,null);
  out=twice(event('mc.result',{status:'done',code:'placed'},old.correlation_id),out.memory);assert.deepEqual(out.actions,[]);
  out=twice(offer(go(),'new-after-stop'),out.memory);assert.ok(out.memory.stop);assert.equal(out.actions[0].kind,'mc.reply');
  out=stopped(out);assert.equal(out.actions[0].kind,'mc.goto');
});

test('program pinned laws: kill, wrong owner/body, disappearance, duplicate offers and context revocation',()=>{
  const m=initialMemory(body,owner,kit);
  assert.deepEqual(twice({...offer(),body:'other'},m).actions,[]);
  assert.deepEqual(twice({...offer(),payload:{...offer().payload,player:'stranger'}},m).actions,[]);
  let out=start();assert.deepEqual(twice(offer(),out.memory).actions,[]);
  assert.deepEqual(twice(event('owner.stop',{player:'stranger'}),out.memory).actions,[]);
  assert.equal(twice(event('safety.kill'),out.memory).actions[0].kind,'mc.stop');
  out=twice(event('body.gone'),out.memory);assert.deepEqual(twice(offer(go(),'after-gone'),out.memory).actions,[]);
  out=start();out=twice(event('program.context',{...kit,capabilities:[]}),out.memory);
  assert.equal(out.actions[0].kind,'mc.stop');assert.equal(out.memory.job.status,'revoked');
});

test('program failed stop, stuck and contradictory evidence fence follow-up actions and retain bans',()=>{
  let out=start(join(go(),place));out=done(out,false);
  out=twice(event('mc.result',{status:'failed',code:'interrupted'},out.memory.stop),out.memory);
  assert.equal(out.memory.inFlight,null);assert.ok(out.memory.stop);assert.ok(out.actions.every(a=>a.kind==='mc.reply'));
  out=stopped(out);assert.equal(out.actions[0].kind,'mc.place');
  out=twice(event('mc.stuck',{code:'blocked'},out.memory.inFlight.action.correlation_id),out.memory);
  assert.equal(out.actions[0].kind,'mc.stop');assert.equal(out.memory.job.status,'needs-help');
  out=stopped(out);out=twice(offer(place,'banned'),out.memory);assert.equal(out.memory.job.status,'needs-help');
  out=start();out=twice(event('mc.result',{status:'done',code:'placed',evidence:{changed:[]}},out.memory.inFlight.action.correlation_id),out.memory);
  assert.equal(out.actions[0].kind,'mc.stop');assert.equal(out.memory.banned.length,1);
});

test('program nested loop fuel stops safely before unbounded work',()=>{
  let n=go();for(let i=0;i<4;i++)n={repeat:16,do:n};let out=start(n);let count=0;
  while(out.memory.inFlight && count<4097){out=done(out);count++;}
  assert.equal(out.memory.job.status,'needs-help');assert.ok(count<4096);
});

test('program safety kill is terminal for admission before and after stop acknowledgment',()=>{
  let out=start();out=twice(event('safety.kill'),out.memory);
  out=twice(offer(go(),'during-kill'),out.memory);assert.deepEqual(out.actions,[]);assert.equal(out.memory.queued,null);
  out=stopped(out);assert.deepEqual(out.actions,[]);
  out=twice(offer(go(),'after-kill'),out.memory);assert.deepEqual(out.actions,[]);assert.equal(out.memory.killed,true);
});

test('program ledger/identifier bounds fail closed without dedupe eviction',()=>{
  let out=start();
  assert.deepEqual(twice(offer(go(),'x'.repeat(129)),out.memory).actions,[]);
  for(let i=1;i<140;i++) out=twice(offer(go(),String(i)),out.memory);
  assert.equal(out.memory.seen.length,128);assert.equal(out.memory.seen[0],'job1');
  assert.ok(JSON.stringify(out.memory).length<32768);
  const m=JSON.parse(JSON.stringify(start().memory));m.banned=Array.from({length:256},(_,i)=>String(i));
  out=done({memory:m},false);assert.equal(out.memory.banned.length,256);assert.equal(out.memory.exhausted,true);
  out=stopped(out);assert.deepEqual(out.actions,[]);assert.deepEqual(twice(offer(go(),'no-capacity'),out.memory).actions,[]);
});

test('program malformed act types agree with JSON schema rejection',()=>{
  for(const act of [['mc.place'],{},true,1,null]) {
    const data=program({...place,act});assert.equal(valid(data),false);assert.throws(()=>parseProgram(data));
  }
});

test('program model-port: authored structured reply parses, no provider/model selected',async()=>{
  const request={kind:'llm.complete',body,correlation_id:'arc-model',payload:{purpose:'arc-program',prompt:'Return the authored test program.',schema:programSchema}};
  const port=createModelPort({backend:scriptedBackend(()=>program())});
  const response=await port.dispatch(request);assert.deepEqual(parseProgram(response.payload.reply),program());
});

test('program purity boundary: no host APIs in machine/schema; repeated frozen events above agree',async()=>{
  const forbidden=/\b(?:Date|fetch|Promise|async|await|import|require|process|globalThis|setTimeout|setInterval|eval|Function)\b|Math\.random/;
  for(const f of ['index.js','schema.js']) assert.doesNotMatch(await readFile(new URL('../programs/'+f,import.meta.url),'utf8'),forbidden);
});
