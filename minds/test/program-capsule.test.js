import '../test-support/no-network.cjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createModelPort, recordedBackend, recordingKey} from '../model-port/index.js';
import {CapsuleLearning, compileCapsule} from '../programs/capsule.js';

const raw='PRIVATE_CHAT_SIGN_BOOK_ACTOR_秘密';
const owner='owner',body='helper';
const dirt='minecraft:dirt',stone='minecraft:stone',air='minecraft:air',chest='minecraft:chest';
const p=x=>({x,y:64,z:0});
const context={claim:{min:{x:0,y:60,z:-4},max:{x:40,y:70,z:4}},
  capabilities:['mc.goto','mc.dig','mc.place'],allowed_blocks:[dirt,stone]};
const anchors={plot:p(1),containers:[p(4)]};
const bindings={plot:p(11),containers:{container1:p(18)},materials:{material1:stone},chat:raw};
const event=(kind,payload,correlation_id)=>({body,kind,payload,correlation_id});
const state=(x,block)=>({pos:{...p(x),name:raw},near:block?[{pos:{...p(x),sign:raw},block,book:raw}]:[],chat:raw});
const denseCells=(length,x,block)=>[
  ...Array.from({length:length-1},(_,i)=>({pos:p(50+i),block:air})),
  {pos:p(x),block}
];
const receipt=(kind,x,b)=>kind==='mc.goto'
  ? {status:'done',code:'arrived',evidence:{pos:{...p(x),name:raw},chat:raw}}
  : {status:'done',code:kind==='mc.dig'?'broken':'placed',evidence:{changed:[{pos:p(x),
    from:kind==='mc.dig'?b:air,to:kind==='mc.dig'?air:b,book:raw}]}};
const entry=(kind,x,b,prior=x)=>({action:{kind,payload:{...p(x),...(kind==='mc.dig'?{expectedBlock:b}:
  kind==='mc.place'?{block:b}:{}),sign:raw}},receipt:receipt(kind,x,b),
  before:state(prior,kind==='mc.dig'?b:kind==='mc.place'?air:undefined),
  after:state(x,kind==='mc.dig'?air:b),book:raw});
const recording=(...steps)=>({owner,body,status:'done',verified:true,steps,actorName:raw});
const warm=()=>recording(entry('mc.goto',4,chest,1),entry('mc.dig',5,dirt),entry('mc.place',6,dirt));
const recovery=(mode,phase='pre',traces=[recording(entry('mc.dig',8,dirt),entry('mc.place',6,dirt))])=>
  [{index:1,phase,mode,traces}];
const fresh=()=>new CapsuleLearning({enabled:true,owner,body,context});
function setup(opts={}) {
  const host=fresh(),draft=host.draft(warm(),{anchors,...opts});
  host.confirm({owner,draftId:draft.id});
  return host;
}
const observe=(host,x,b,kit=context)=>host.accept(event('mc.state',state(x,b)),kit).actions;
const finish=(host,action,b,kit=context)=>host.accept(event('mc.result',
  receipt(action.kind,action.payload.x,b),action.correlation_id),kit).actions;
function queryState(host,query,frame,kit) {
  assert.equal(query.kind,'mc.query');
  assert.deepEqual(query.payload,{what:'inventory'});
  assert.deepEqual(host.accept(event('mc.state',frame),kit).actions,[]); // queued before query receipt
  const result={status:'done',code:'queried',evidence:{what:'inventory',inventory:[]}};
  assert.deepEqual(host.accept(event('mc.result',result,query.correlation_id),kit).actions,[]);
  // Paper forces one state after each result, even when periodic state is deduplicated.
  return host.accept(event('mc.state',frame),kit).actions;
}

test('stable Paper stream completes from admission with one state after each result',()=>{
  const host=fresh(),draft=host.draft(recording(entry('mc.dig',5,dirt)),{anchors});
  host.confirm({owner,draftId:draft.id});
  const kit={...context,capabilities:[...context.capabilities,'mc.query']};
  assert.deepEqual(observe(host,15,stone,kit),[]); // last periodic state before admission
  const [query]=host.replay(bindings,kit).actions;
  const [dig]=queryState(host,query,state(15,stone),kit);
  assert.equal(dig.kind,'mc.dig');
  assert.deepEqual(observe(host,15,air,kit),[]); // before the matching receipt
  assert.deepEqual(finish(host,dig,stone,kit),[]);
  assert.deepEqual(observe(host,15,air,kit).map(a=>a.kind),['mc.reply']);
});

test('wire-truncated block witnesses cannot authorize replay or verify traces',()=>{
  const clipped=(x,block)=>({pos:p(x),hp:20,inventory:[],owner:{online:true},
    near:[{pos:p(x),block}],scan:[],entities:[],task:null,truncated:true});
  for (const [phase,block] of [['before',dirt],['after',air]]) {
    const dig=entry('mc.dig',5,dirt);
    dig[phase]=clipped(5,block);
    assert.throws(()=>fresh().draft(recording(dig),{anchors}),/invalid/);
  }
  const host=fresh(),draft=host.draft(recording(entry('mc.dig',5,dirt)),{anchors});
  host.confirm({owner,draftId:draft.id});
  assert.deepEqual(host.replay(bindings,context).actions,[]);
  assert.deepEqual(host.accept(event('mc.state',clipped(15,stone)),context).actions,[]);
  const [dig]=observe(host,15,stone);
  assert.deepEqual(finish(host,dig,stone),[]);
  assert.deepEqual(host.accept(event('mc.state',clipped(15,air)),context).actions,[]);
  assert.deepEqual(observe(host,15,air).map(a=>a.kind),['mc.reply']);
});

function firstRegion(host) {
  assert.deepEqual(host.replay(bindings,context).actions,[]);
  const [go]=observe(host,11);
  assert.equal(go.kind,'mc.goto');assert.deepEqual(go.payload,p(18));
  assert.deepEqual(finish(host,go),[]);
  assert.deepEqual(observe(host,18),[]);
}

test('verified trace compiles typed slots and guards; warm replay needs fresh observations and no model calls',()=>{
  const host=setup();
  const saved=host.save(bindings,context);
  assert.deepEqual(saved.slots,{plot:'plot-origin',containers:['container1'],materials:['material1']});
  assert.deepEqual(saved.regions[0].node.at,{slot:'container1',offset:{x:0,y:0,z:0}});
  assert.deepEqual(saved.regions[1].node.at,{slot:'plot',offset:{x:4,y:0,z:0}});
  assert.deepEqual(saved.regions[1].before.is,{slot:'material1'});
  assert.doesNotMatch(JSON.stringify(saved),/PRIVATE|minecraft:dirt|minecraft:chest|owner|helper/);
  firstRegion(host);
  assert.deepEqual(observe(host,15),[]); // missing block is unknown
  const [dig]=observe(host,15,stone);assert.equal(dig.kind,'mc.dig');assert.equal(dig.payload.expectedBlock,stone);
  assert.deepEqual(observe(host,15,air),[]); // in-flight state is not postcondition evidence
  assert.deepEqual(finish(host,dig,stone),[]);
  assert.deepEqual(observe(host,15,air),[]);
  const [place]=observe(host,16,air);assert.equal(place.kind,'mc.place');
  assert.deepEqual(finish(host,place,stone),[]);
  assert.deepEqual(observe(host,16,stone).map(a=>a.kind),['mc.reply']);
  assert.deepEqual(host.replay(bindings,context).actions,[]);
  assert.deepEqual(observe(host,11),[]);
  assert.deepEqual(host.replay(bindings,context,'another-invocation').actions,[]);
  assert.equal(observe(host,11)[0].kind,'mc.goto');
});

test('mid-run guard trip uses existing model-port recording and resumes only the checked continuation',async t=>{
  const host=setup({recovery:recovery('llm.complete')});
  const kit={...context,capabilities:[...context.capabilities,'mc.query']};
  const [initial]=host.replay(bindings,kit).actions;
  const [go]=queryState(host,initial,state(11),kit);
  assert.equal(go.kind,'mc.goto');
  assert.deepEqual(finish(host,go,undefined,kit),[]);
  const frame={...state(18,stone),scan:[{pos:p(15),block:air}]};
  const [request]=host.accept(event('mc.state',frame),kit).actions;
  assert.equal(request.kind,'llm.complete');assert.doesNotMatch(JSON.stringify(request),/PRIVATE/);
  const {purpose,prompt,schema}=request.payload;
  const recorded={purpose,prompt,schema};
  const directory=await mkdtemp(join(tmpdir(),'craftmax-capsule-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const path=join(directory,`${recordingKey(recorded)}.json`);
  const write=reply=>writeFile(path,JSON.stringify({version:1,request:recorded,reply}));
  const port=createModelPort({backend:recordedBackend({directory})});
  await write({choice:1});
  assert.equal((await port.dispatch(request)).payload.error.code,'SCHEMA_VIOLATION');
  await write({choice:0});
  const reply=await port.dispatch(request);
  assert.deepEqual(host.accept({...reply,body,correlation_id:'old'},kit).actions,[]);
  const [query]=host.accept({...reply,body},kit).actions;
  assert.deepEqual(host.accept({...reply,body},kit).actions,[]);
  const [dig]=queryState(host,query,frame,kit);
  assert.equal(dig.kind,'mc.dig');assert.deepEqual(dig.payload,{...p(18),expectedBlock:stone});
  assert.deepEqual(finish(host,dig,stone,kit),[]);
  const [place]=host.accept(event('mc.state',{
    ...state(18,air),scan:[{pos:p(16),block:air}]
  }),kit).actions;
  assert.equal(place.kind,'mc.place');
  assert.deepEqual(finish(host,place,stone,kit),[]);
  assert.equal(observe(host,16,stone,kit)[0].kind,'mc.reply');
});

test('dense near and scan witnesses verify recorded and replayed guards through the wire limit',()=>{
  for (const field of ['near','scan']) {
    const host=fresh(),dig=entry('mc.dig',5,dirt);
    dig.before={[field]:denseCells(4096,5,dirt)};
    dig.after={[field]:denseCells(4096,5,air)};
    const draft=host.draft(recording(dig),{anchors});
    host.confirm({owner,draftId:draft.id});
    assert.deepEqual(host.replay(bindings,context).actions,[]);
    const actions=host.accept(event('mc.state',{[field]:denseCells(4096,15,stone)}),context).actions;
    assert.equal(actions.length,1);
    assert.equal(actions[0].kind,'mc.dig');
    assert.deepEqual(actions[0].payload,{...p(15),expectedBlock:stone});
  }
});

test('cross-array conflicts and oversized observations cannot authorize a dig',()=>{
  const host=setup();
  firstRegion(host);
  for (const [field,other,length] of [['scan','near',129],['scan','near',4097],['near','scan',4097]]) {
    const dig=entry('mc.dig',5,dirt);
    dig.before={[other]:[{pos:p(5),block:dirt}],[field]:denseCells(length,5,stone)};
    assert.throws(()=>fresh().draft(recording(dig),{anchors}),/invalid/);
    const observation={[other]:[{pos:p(15),block:stone}],[field]:denseCells(length,15,dirt)};
    assert.deepEqual(host.accept(event('mc.state',observation),context).actions,[]);
  }
  assert.equal(observe(host,15,stone)[0].kind,'mc.dig');
});

test('failed postcondition follows the pinned source suffix without repeating the completed dig',()=>{
  const host=setup({recovery:recovery('source','post',[recording(entry('mc.place',6,dirt))])});
  firstRegion(host);
  const [dig]=observe(host,15,stone);
  assert.deepEqual(finish(host,dig,stone),[]);
  assert.deepEqual(observe(host,15,stone),[]); // external replacement after verified dig
  const [place]=observe(host,16,air);
  assert.equal(place.kind,'mc.place');
});

test('confirmation is exact and private; all slots and dormant branches are checked before any act',()=>{
  const host=fresh(),draft=host.draft(warm(),{anchors,recovery:recovery('source')});
  draft.confirmed=true;draft.capsule.regions.length=0;
  for (const method of ['save','replay']) assert.throws(()=>host[method](bindings,context),/unconfirmed/);
  assert.throws(()=>host.confirm({owner:'foreign',draftId:draft.id}),/confirmation/);
  assert.throws(()=>fresh().confirm({owner,draftId:draft.id}),/confirmation/);
  assert.deepEqual(host.accept(event('program.offer',{player:owner,id:'raw',program:draft}),context).actions,[]);
  host.confirm({owner,draftId:draft.id});
  for (const bad of [{...bindings,plot:p(34)},{...bindings,containers:{container1:p(41)}},
    {...bindings,containers:{}},{...bindings,materials:{material1:chest}}]) {
    assert.throws(()=>host.replay(bad,context),/unauthorized/);
  }
  assert.deepEqual(observe(host,11),[]);
  assert.deepEqual(host.replay(bindings,context).actions,[]);
  assert.equal(observe(host,11)[0].kind,'mc.goto');
});

test('bad evidence, prefix aliases, mass and fuel overflow fail compilation/admission',()=>{
  const compile=(trace,opts={})=>compileCapsule(trace,{owner,body,context,anchors,...opts});
  for (const trace of [{...warm(),status:'checking'},{...warm(),verified:false},{...warm(),body:'foreign'},
    {...warm(),steps:[{...entry('mc.dig',5,dirt),receipt:receipt('mc.dig',6,dirt)}]},
    {...warm(),steps:[{...entry('mc.dig',5,dirt),after:state(5,dirt)}]},
    {...warm(),steps:new Array(3)},
    recording(...Array.from({length:33},()=>entry('mc.goto',4,chest,1)))]) {
    assert.throws(()=>compile(trace),/invalid/);
  }
  assert.throws(()=>compile(warm(),{fuel:4097}),/invalid/);
  assert.throws(()=>compile(warm(),{fuel:1}),/fuel/);
  assert.throws(()=>compile(warm(),{recovery:recovery('source','post',[recording(entry('mc.dig',5,dirt),entry('mc.place',6,dirt))])}),/invalid/);
  const host=setup({recovery:recovery('source','pre',[recording(entry('mc.goto',8,chest,1),entry('mc.place',6,dirt))])});
  assert.throws(()=>host.replay(bindings,context),/invalid/); // rebound role aliases fallback goto
});

test('stop, kill, gone and dormant-branch revocation fence delayed model replies',()=>{
  const revoked={...context,claim:{...context.claim,max:p(17)}};
  for (const kind of ['owner.stop','safety.kill','body.gone','program.context']) {
    const host=setup({recovery:recovery('llm.complete')});firstRegion(host);
    const [request]=observe(host,15,air);
    const actions=host.accept(event(kind,{player:owner}),kind==='program.context'?revoked:null).actions;
    assert.equal(actions[0]?.kind,kind==='body.gone'?undefined:'mc.stop');
    assert.deepEqual(host.accept(event('llm.reply',{reply:{choice:0}},request.correlation_id),context).actions,[]);
    assert.deepEqual(observe(host,18,stone),[]);
    if (kind!=='program.context') assert.throws(()=>host.save(bindings,context),/unconfirmed/);
  }
});

test('refused receipt requires correlated stop and keeps exact action ban across invocation IDs',()=>{
  const host=setup();firstRegion(host);
  const [dig]=observe(host,15,stone);
  const [stop]=host.accept(event('mc.result',{status:'failed',code:'failed'},dig.correlation_id),context).actions;
  assert.equal(stop.kind,'mc.stop');
  assert.deepEqual(finish(host,dig,stone),[]);
  assert.deepEqual(host.accept(event('mc.result',{status:'done',code:'stopped'},stop.correlation_id),context).actions,[]);
  assert.deepEqual(host.replay(bindings,context,'retry').actions,[]);
  const [go]=observe(host,11);
  finish(host,go);observe(host,18);
  assert.match(observe(host,15,stone)[0].payload.text,/previously failed/);
});

test('unselected recovery coordinates and materials are checked independently of the warm path',()=>{
  const host=setup({recovery:recovery('llm.complete','pre',[
    recording(entry('mc.place',6,dirt)),
    recording(entry('mc.dig',9,stone),entry('mc.place',6,dirt))
  ])});
  const rebound={...bindings,materials:{material1:dirt,material2:stone}};
  const onlyWarm={...context,claim:{...context.claim,max:{...context.claim.max,x:18}}};
  assert.throws(()=>host.replay(rebound,onlyWarm),/unauthorized/); // fallback-only x=19
  assert.throws(()=>host.replay(rebound,{...context,allowed_blocks:[dirt]}),/unauthorized/);
  assert.deepEqual(observe(host,11),[]);
  assert.deepEqual(host.replay(rebound,context).actions,[]);
  const [go]=observe(host,11);
  finish(host,go);observe(host,18);
  const [request]=observe(host,15,air);
  assert.equal(request.kind,'llm.complete');
  const [stop]=host.accept(event('llm.reply',{reply:{choice:0}},request.correlation_id),onlyWarm).actions;
  assert.equal(stop.kind,'mc.stop'); // selected branch itself still fits
});

test('conflicting observations wait, invalid correlated choices are final, and raw offers cannot bypass',()=>{
  const host=setup({recovery:recovery('llm.complete')});firstRegion(host);
  const observation={...state(15,air),scan:[{pos:p(15),block:stone}]};
  assert.deepEqual(host.accept(event('mc.state',observation),context).actions,[]);
  const [request]=observe(host,15,air);
  const invalid=event('llm.reply',{reply:{choice:0,extra:raw}},request.correlation_id);
  assert.deepEqual(host.accept(invalid,context).actions.map(a=>a.kind),['mc.reply']);
  assert.deepEqual(host.accept(event('llm.reply',{reply:{choice:0}},request.correlation_id),context).actions,[]);
  assert.deepEqual(observe(host,18,stone),[]);
});

test('32 leaves share one fuel and admission ledger; a superseded draft loses confirmation',()=>{
  const steps=Array.from({length:32},(_,i)=>entry(i%2?'mc.dig':'mc.place',6,dirt));
  const trace=recording(...steps),host=fresh(),first=host.draft(trace,{anchors,fuel:97});
  host.confirm({owner,draftId:first.id});
  const next=host.draft(trace,{anchors,fuel:97});
  assert.throws(()=>host.confirm({owner,draftId:first.id}),/confirmation/);
  assert.throws(()=>host.replay(bindings,context),/unconfirmed/);
  host.confirm({owner,draftId:next.id});
  assert.deepEqual(host.replay(bindings,context).actions,[]);
  let actions=observe(host,16,air);
  for (const step of steps) {
    const [action]=actions;
    assert.equal(action.kind,step.action.kind);
    assert.deepEqual(finish(host,action,stone),[]);
    actions=observe(host,16,action.kind==='mc.place'?stone:air);
  }
  assert.deepEqual(actions.map(a=>a.kind),['mc.reply']);
  assert.deepEqual(host.replay(bindings,context).actions,[]);
});
