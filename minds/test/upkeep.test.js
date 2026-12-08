import test from 'node:test';
import assert from 'node:assert/strict';
import {initialUpkeepMemory,selectUpkeep,UPKEEP_CEILINGS} from '../core/upkeep.js';
import {initialUpkeepScheduler,upkeepSchedulerStep} from '../away/upkeep.js';
import {createModelPort,scriptedBackend} from '../model-port/index.js';

const body='b_upkeep',session='session1',claimRevision='claim1';
const pos={x:0,y:64,z:0};
const context={body,session,claimRevision,claim:{min:{x:-20,y:40,z:-20},max:{x:20,y:90,z:20}},
  ops:['mc.stop','mc.dig','mc.harvest','mc.pickup']};
const item=(item,count)=>({item:`minecraft:${item}`,count});
const block=(block,p=pos)=>({block:`minecraft:${block}`,pos:{...p},ripe:true,managed:true});
const drop=(name,count=1,p=pos,id='drop1')=>({id,item:`minecraft:${name}`,count,pos:{...p}});
const observe=(extra={})=>({claimRevision,profile:'vanilla-bare-hand',pos:{...pos},stock:[],inventory:[item('wheat_seeds',1)],
  room:{...UPKEEP_CEILINGS},blocks:[],drops:[],complete:true,after:null,...extra});
const wood=()=>observe({blocks:[block('oak_log')]});
const harvest=()=>observe({blocks:[block('wheat')]});
const pickup=()=>observe({drops:[drop('wheat',2)]});
function rig(c=context) {
  let memory=initialUpkeepScheduler(c),seq=0,queue=[];
  const feed=e=>{
    const event={body,session,...e};
    const before=structuredClone(memory),frozen=structuredClone(event);
    const out=upkeepSchedulerStep(event,memory);
    assert.deepEqual(upkeepSchedulerStep(event,before),out,'deterministic replay');
    assert.deepEqual(memory,before,'does not mutate input memory');assert.deepEqual(event,frozen);
    memory=out.memory;if(out.discard)queue=[];queue.push(...out.actions);return out;
  };
  const policy=(extra={})=>feed({kind:'upkeep.policy',payload:{enabled:true,owner_away:'on',online:true,busy:false,...extra}});
  const cycle=o=>feed({kind:'upkeep.cycle',seq:++seq,payload:o});
  const result=(a,payload)=>feed({kind:'mc.result',correlation_id:a.correlation_id,payload});
  return {feed,policy,cycle,result,get memory(){return memory;},get queue(){return queue;}};
}
function done(a) {
  if(a.kind==='mc.stop')return {status:'done',code:'stopped'};
  if(a.kind==='mc.harvest')return {status:'done',code:'harvested',evidence:{changed:1,replanted:1}};
  if(a.kind==='mc.pickup')return {status:'done',code:'picked_up',evidence:{item:'minecraft:wheat',count:2,held:item('wheat',2)}};
  return {status:'done',code:'broken',evidence:{changed:[{pos:{x:a.payload.x,y:a.payload.y,z:a.payload.z},from:a.payload.expectedBlock,to:'minecraft:air'}]}};
}

test('upkeep is opt-in, requires explicit away-on and does not change legacy core dispatch',()=>{
  const r=rig();assert.deepEqual(r.cycle(harvest()).actions,[]);
  for(const policy of [{enabled:false},{owner_away:'off'},{busy:true}]) {
    r.policy(policy);assert.deepEqual(r.cycle(harvest()).actions,[]);
  }
  r.policy();r.feed({kind:'upkeep.resume',payload:{claimRevision}});
  assert.equal(r.cycle(harvest()).actions[0].kind,'mc.harvest');
});

test('one bounded ripe harvest, one managed log or one pickup, with zero model-port calls',async()=>{
  let calls=0;
  const port=createModelPort({backend:scriptedBackend(()=>{calls++;return {};})});
  await port.dispatch({kind:'llm.complete',correlation_id:'positive-control',
    payload:{purpose:'test',prompt:'test',schema:{type:'object'}}});
  assert.equal(calls,1,'instrumented model port has a working positive control');calls=0;
  for(const scene of [harvest(),wood(),pickup()]) {
    const r=rig();r.policy();const out=r.cycle(scene);assert.equal(out.actions.length,1);
    const a=out.actions[0];
    if(a.kind==='llm.complete')await port.dispatch(a);
    assert.ok(['mc.harvest','mc.dig','mc.pickup'].includes(a.kind));
    if(a.kind==='mc.harvest')assert.deepEqual(a.payload,{crop:'wheat',count:1,replant:true});
    r.result(a,done(a));assert.deepEqual(r.memory.core.chore.status,'reinspect');
    assert.deepEqual(r.cycle(scene).actions,[],'unbound/pre-receipt snapshots cannot start next chore');
    assert.deepEqual(r.feed({kind:'llm.reply',payload:{plan:[]}}).actions,[]);
  }
  assert.equal(calls,0);
});

for(const [kind,scene,stock] of [
  ['wheat',harvest,[item('wheat',64)]],['logs',wood,[item('oak_log',64)]],
  ['drops',pickup,[item('wheat',63)]],['backup tools',()=>observe({drops:[drop('stone_axe')]}),[item('iron_hoe',2)]]
]) test(`${kind}: full stocks idle, including chest plus helper holdings`,()=>{
  const r=rig();r.policy();const o=scene();o.stock=stock;
  assert.deepEqual(r.cycle(o).actions,[]);
  const split=scene();split.stock=stock.map(s=>({...s,count:s.count-1})).filter(s=>s.count>0);
  split.inventory.push({...stock[0],count:1});assert.deepEqual(r.cycle(split).actions,[]);
});

test('unsupported and stripped logs in storage or hand count toward the aggregate log cap',()=>{
  for(const existing of ['pale_oak_log','stripped_pale_oak_log','stripped_oak_log']) {
    for(const location of ['stock','inventory']) for(const scene of [wood,()=>observe({drops:[drop('oak_log',64)]})]) {
      const r=rig();r.policy();const o=scene();o[location].push(item(existing,64));
      assert.deepEqual(r.cycle(o).actions,[],`${existing} in ${location} must idle`);
    }
  }
  const m=initialUpkeepMemory(context);
  assert.equal(selectUpkeep(observe({blocks:[block('pale_oak_log')]}),m),null,'counting stock grants no new harvest capability');
  assert.equal(selectUpkeep(observe({drops:[drop('pale_oak_log')]}),m),null,'unsupported pickup remains fenced');
  assert.equal(selectUpkeep(observe({blocks:[block('oak_log')],stock:[item('pale_oak_log',63)]}),m).kind,'wood');
});

test('wood reaches its modest ceiling after fresh inventory reconciliation and idles',()=>{
  const r=rig();r.policy();const scene=wood();scene.stock=[item('oak_log',63)];
  const a=r.cycle(scene).actions[0];r.result(a,done(a));
  const next=wood();next.stock=[item('oak_log',63)];next.inventory.push(item('oak_log',1));next.after=a.correlation_id;
  assert.deepEqual(r.cycle(next).actions,[]);assert.equal(r.memory.core.chore,null);
  assert.equal(r.memory.core.observation.inventory.at(-1).count,1);
});

test('crop stock ceiling includes gross loot before replant; seed space is reserved too',()=>{
  const m=initialUpkeepMemory(context);
  for(const extra of [{stock:[item('wheat',64)]},{stock:[item('wheat_seeds',60)]},{room:{'minecraft:wheat':64}}])
    assert.equal(selectUpkeep(observe({blocks:[block('wheat')],...extra}),m),null);
  const o=harvest();o.stock=[item('wheat',63)];assert.equal(selectUpkeep(o,m).kind,'harvest');
});

test('harvest and replant completion requires both independently confirmed counts',()=>{
  for(const evidence of [{changed:1,replanted:0},{changed:2,replanted:1},{changed:0,replanted:1}]) {
    const r=rig();r.policy();const a=r.cycle(harvest()).actions[0];
    const out=r.result(a,{status:'done',code:'harvested',evidence});assert.equal(out.actions[0].kind,'mc.stop');
    assert.equal(r.memory.core.blocked,'unconfirmed');
  }
});

test('successful harvest reconciles actual produce and seed consumption, then idles at ceiling',()=>{
  const r=rig();r.policy();const before=harvest();before.stock=[item('wheat',63)];
  const a=r.cycle(before).actions[0];r.result(a,done(a));
  const after=harvest();after.after=a.correlation_id;after.stock=[item('wheat',63)];
  after.inventory=[item('wheat_seeds',2),item('wheat',1)];after.blocks=[{...block('wheat'),ripe:false}];
  assert.deepEqual(r.cycle(after).actions,[]);assert.equal(r.memory.core.blocked,null);
  const s=rig();s.policy();const b=s.cycle(harvest()).actions[0];s.result(b,done(b));
  s.cycle(observe({after:b.correlation_id}));assert.equal(s.memory.core.blocked,'stock-mismatch');
});

test('no harvesting immature/unmanaged crops; no structure/support logs or missing seed',()=>{
  const m=initialUpkeepMemory(context);
  for(const o of [observe({blocks:[{...block('wheat'),ripe:false}]}),observe({blocks:[{...block('wheat'),managed:false}]}),
    observe({blocks:[{...block('oak_log'),managed:false}]}),observe({blocks:[block('wheat')],inventory:[]}),
    observe({blocks:[block('wheat')],inventory:[],stock:[item('wheat_seeds',1)]}),
    observe({blocks:[block('beetroots')],inventory:[],stock:[item('beetroot_seeds',1)]})])
    assert.equal(selectUpkeep(o,m),null);
});

for(const type of ['crop','wood','pickup'])test(`${type}: claim bounds reject outside positions and unsafe untargeted envelopes`,()=>{
  const m=initialUpkeepMemory(context),outside={x:21,y:64,z:0};
  const o=type==='crop'?observe({blocks:[block('wheat',outside)]}):type==='wood'?observe({blocks:[block('oak_log',outside)]}):observe({drops:[drop('wheat',1,outside)]});
  assert.equal(selectUpkeep(o,m),null);
  if(type!=='wood') {
    const edge={x:19,y:64,z:0};o.pos=edge;o.blocks=type==='crop'?[block('wheat',edge)]:[];
    o.drops=type==='pickup'?[drop('wheat',1,edge)]:[];assert.equal(selectUpkeep(o,m),null);
  }
  o.pos=outside;assert.equal(selectUpkeep(o,m),null);
});

test('untargeted pickup bounds ALL nearby drops; unknown items, aggregate logs/tools cannot bypass caps',()=>{
  const m=initialUpkeepMemory(context);
  for(const drops of [[drop('wheat',40),drop('wheat',40,pos,'drop2')],[drop('diamond')],
    [drop('stone_axe'),drop('iron_hoe',2,pos,'drop2')]])assert.equal(selectUpkeep(observe({drops}),m),null);
  const o=observe({stock:[item('birch_log',64)],blocks:[block('oak_log')]});assert.equal(selectUpkeep(o,m),null);
  assert.equal(selectUpkeep(observe({drops:[drop('wheat',1),drop('diamond',1,pos,'drop2')]}),m),null);
});

test('canonical selection order, capabilities and pickup room',()=>{
  const m=initialUpkeepMemory(context),a=block('oak_log',{x:1,y:64,z:0}),b=block('oak_log',{x:-1,y:64,z:0});
  assert.deepEqual(selectUpkeep(observe({blocks:[a,b]}),m),selectUpkeep(observe({blocks:[b,a]}),m));
  assert.equal(selectUpkeep(harvest(),{...m,ops:['mc.stop']}),null);
  assert.equal(selectUpkeep(observe({drops:[drop('wheat',4)],room:{'minecraft:wheat':3}}),m),null);
});

for(const kind of ['owner.command','owner.pause','owner.stop','job.start'])test(`${kind} immediately discards upkeep and waits for Stop before owner handoff`,()=>{
  const r=rig();r.policy();const a=r.cycle(wood()).actions[0];
  const out=r.feed({kind,payload:{text:'owner instruction'}});
  assert.equal(out.discard,true);assert.equal(out.ownerReady,false);assert.deepEqual(r.queue.map(a=>a.kind),['mc.stop']);
  assert.deepEqual(r.result(a,done(a)).actions,[],'late task receipt cannot advance');
  const stop=out.actions[0];assert.equal(r.feed({kind,payload:{}}).actions.length,0,'no duplicate stop');
  assert.deepEqual(r.queue,[stop],'second owner event must not discard undelivered Stop');
  assert.deepEqual(r.cycle(harvest()).actions,[]);
  assert.equal(r.result(stop,done(stop)).ownerReady,true);
  assert.deepEqual(r.cycle(wood()).actions,[],'preempted chore never automatically resumes');
});

test('repeated controls preserve the queued Stop before dispatch instead of stranding the barrier',()=>{
  for(const second of [
    r=>r.feed({kind:'owner.command'}),r=>r.feed({kind:'owner.stop'}),
    r=>r.policy({owner_away:'off'}),r=>r.policy({enabled:false}),
    r=>r.cycle(observe({complete:false})),r=>r.feed({kind:'upkeep.timeout'})
  ]) {
    const r=rig();r.policy();const chore=r.cycle(wood()).actions[0];
    assert.deepEqual(r.queue.shift(),chore,'host dispatched the chore');
    const first=r.feed({kind:'upkeep.timeout'}),stop=first.actions[0];
    assert.equal(first.discard,true);assert.deepEqual(r.queue,[stop]);
    const again=second(r);
    assert.equal(again.discard,false,'outstanding Stop must survive entire-outbox replacement');
    assert.deepEqual(again.actions,[],'do not resend an already dispatched Stop');
    assert.deepEqual(r.queue,[stop]);assert.equal(again.ownerReady,false);
    assert.deepEqual(r.queue.shift(),stop,'host can still dispatch the queued Stop');
    second(r);assert.deepEqual(r.queue,[],'no uncertain Stop retry after dispatch');
    assert.equal(r.result(stop,done(stop)).ownerReady,true);
    assert.equal(r.memory.core.inFlight,null);assert.equal(r.memory.core.chore,null);
  }
});

test('terminal body removal discards even a pending undelivered Stop',()=>{
  const r=rig();r.policy();r.cycle(wood());r.feed({kind:'owner.stop'});
  assert.equal(r.queue[0].kind,'mc.stop');
  const out=r.feed({kind:'body.gone'});
  assert.equal(out.discard,true);assert.deepEqual(r.queue,[]);
  assert.equal(out.ownerReady,false);assert.equal(r.memory.core.stop,null);
});

for(const policy of [{owner_away:'off'},{enabled:false},{busy:true}])test(`policy ${JSON.stringify(policy)} preempts on standard stop barrier`,()=>{
  const r=rig();r.policy();r.cycle(harvest());const out=r.policy(policy);
  assert.equal(out.discard,true);assert.equal(out.actions[0].kind,'mc.stop');
  assert.deepEqual(r.cycle(wood()).actions,[]);
});

test('carried items survive preemption; resume requires idle owner and matching current claim',()=>{
  const r=rig();r.policy();const o=wood();o.inventory.push(item('diamond',3));r.cycle(o);
  const stop=r.feed({kind:'owner.command',payload:{}}).actions[0];
  assert.deepEqual(r.memory.core.observation.inventory,o.inventory);
  r.result(stop,done(stop));r.feed({kind:'upkeep.resume',payload:{claimRevision}});
  assert.equal(r.memory.policy.paused,true);
  r.policy();r.feed({kind:'upkeep.resume',payload:{claimRevision:'foreign'}});
  assert.notEqual(r.memory.core.blocked,null);
  r.feed({kind:'upkeep.resume',payload:{claimRevision}});assert.equal(r.cycle(wood()).actions[0].kind,'mc.dig');
  assert.ok(r.queue.every(a=>!['mc.drop','mc.store','mc.take'].includes(a.kind)));
});

test('uncertain refusal, stuck or timeout stop without LLM fallback or automatic retries',()=>{
  for(const failure of ['refused','stuck','timeout']) {
    const r=rig();r.policy();const a=r.cycle(wood()).actions[0];
    const out=failure==='refused'?r.result(a,{status:'failed',code:'protected'}):r.feed({kind:failure==='stuck'?'mc.stuck':'upkeep.timeout',correlation_id:a.correlation_id});
    assert.deepEqual(out.actions.map(a=>a.kind),['mc.stop']);
    r.result(out.actions[0],done(out.actions[0]));assert.deepEqual(r.cycle(wood()).actions,[]);
  }
});

test('failed Stop acknowledgement never releases custody or permits resume',()=>{
  const r=rig();r.policy();r.cycle(wood());const stop=r.feed({kind:'owner.stop'}).actions[0];
  assert.equal(r.result(stop,{status:'failed',code:'timeout'}).ownerReady,false);
  r.policy();r.feed({kind:'upkeep.resume',payload:{claimRevision}});assert.deepEqual(r.cycle(wood()).actions,[]);
});

test('foreign session/body, stale sequences and stale receipts cannot progress or preempt',()=>{
  const r=rig();r.policy();const a=r.cycle(wood()).actions[0],before=structuredClone(r.memory);
  for(const e of [{kind:'owner.stop',body:'foreign'},{kind:'owner.stop',session:'foreign'},
    {kind:'mc.result',correlation_id:'old',payload:done(a)}, {kind:'upkeep.cycle',seq:1,payload:harvest()}]) {
    assert.deepEqual(r.feed(e).memory,before);
  }
  assert.equal(r.cycle(harvest()).actions.length,0,'at most one chore outstanding');
});

test('bad/incomplete/changed claim or profile snapshots fail closed and fence active work',()=>{
  for(const extra of [{complete:false},{claimRevision:'changed'},{profile:'fortune3'},{room:null},
    {stock:[item('wheat',-1)]},{blocks:[block('wheat'),block('wheat')]},{drops:[drop('wheat'),drop('wheat')]}]) {
    const r=rig();r.policy();r.cycle(wood());assert.equal(r.cycle(observe(extra)).actions[0].kind,'mc.stop');
  }
});

test('full-stock reconciliation detects loss, missing gains and unrelated changes before any next chore',()=>{
  for(const inventory of [[item('wheat_seeds',1)],[item('oak_log',1)],[item('wheat_seeds',1),item('oak_log',1),item('diamond',1)]]) {
    const r=rig();r.policy();const a=r.cycle(wood()).actions[0];r.result(a,done(a));
    assert.deepEqual(r.cycle(observe({inventory,after:a.correlation_id,blocks:[block('oak_log')]})).actions,[]);
    assert.equal(r.memory.core.blocked,'stock-mismatch');
  }
});

test('pickup receipt actual delta must match fresh full inventory, not predicted gains',()=>{
  const r=rig();r.policy();const a=r.cycle(pickup()).actions[0];r.result(a,done(a));
  r.cycle(observe({inventory:[item('wheat_seeds',1),item('wheat',1)],after:a.correlation_id}));
  assert.equal(r.memory.core.blocked,'stock-mismatch');
});

test('all crop profiles admit only one ripe replanted cell with conservative gross stock room',()=>{
  for(const [crop,seed] of [['wheat','wheat_seeds'],['carrots','carrot'],['potatoes','potato'],['beetroots','beetroot_seeds']]) {
    const r=rig();r.policy();const a=r.cycle(observe({blocks:[block(crop)],inventory:[item(seed,1)]})).actions[0];
    assert.deepEqual(a.payload,{crop,count:1,replant:true});
  }
});

test('terminal removal and route loss never auto-resume; restart requires fresh unique session',()=>{
  const r=rig();r.policy();r.cycle(wood());r.feed({kind:'body.gone'});
  r.policy();r.feed({kind:'upkeep.resume',payload:{claimRevision}});assert.deepEqual(r.cycle(wood()).actions,[]);
  const s=rig();s.policy();s.cycle(wood());const stop=s.feed({kind:'transport.closed'}).actions[0];s.result(stop,done(stop));
  s.feed({kind:'upkeep.resume',payload:{claimRevision}});assert.deepEqual(s.cycle(wood()).actions,[]);
  for(const event of [{kind:'owner.stop'},{kind:'upkeep.policy',payload:{enabled:false}},
    {kind:'upkeep.cycle',seq:100,payload:observe({complete:false})}]) {
    s.feed(event);s.policy();s.feed({kind:'upkeep.resume',payload:{claimRevision}});
    const out=s.cycle(wood());assert.deepEqual(out.actions,[]);assert.equal(out.ownerReady,false);
    assert.equal(s.memory.core.routeLost,true);
  }
});

test('modest defaults and config cannot be expanded into unbounded stockpiling',()=>{
  assert.equal(UPKEEP_CEILINGS['minecraft:wheat'],64);assert.equal(UPKEEP_CEILINGS['minecraft:oak_log'],64);
  assert.equal(UPKEEP_CEILINGS['minecraft:stone_axe'],2);
  for(const ceilings of [{'minecraft:wheat':65},{'minecraft:stone_axe':3},{'minecraft:diamond':64},{'minecraft:wheat':-1}])
    assert.throws(()=>initialUpkeepMemory({...context,ceilings}));
  const m=initialUpkeepMemory({...context,ceilings:{'minecraft:wheat':0}});assert.equal(selectUpkeep(harvest(),m),null);
});
