import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initialMemory,step} from '../core/index.js';
import {initialSmallJobsMemory,smallJobsStep} from '../core/small-jobs.js';
import {modelPortFromConfig} from '../model-port/index.js';
const recordedPort=await modelPortFromConfig({env:{},config:{backend:'recorded'}});
assert.equal(typeof recordedPort.dispatch,'function');
const copy=v=>JSON.parse(JSON.stringify(v));
const freeze=v=>{if(v&&typeof v==='object'){Object.freeze(v);Object.values(v).forEach(freeze);}return v;};
const item='minecraft:dirt',air='minecraft:air',at=p=>`${p.x},${p.y},${p.z}`;
const from={x:0,y:78,z:0},to={x:6,y:78,z:0},dest={x:20,y:78,z:0};
const context={createdAtMs:100,claimRevision:'claim1',custodyRevision:'exclusive-world-hand-destination1',session:'initial',
  owner:'p_owner',claim:[{min:{x:-5,y:70,z:-5},max:{x:30,y:90,z:5}}],
  ops:['mc.query','mc.goto','mc.view_container','mc.dig','mc.place','mc.store','mc.stop','mc.reply','mc.follow']};
const admission={nowMs:200,maxAgeMs:100,claimRevision:context.claimRevision,custodyRevision:context.custodyRevision,session:'recovered'};
const params={mine:{box:{min:from,max:{x:11,y:78,z:0}},drops_to:dest},'move-block':{from,to,block:item},
  collect:{block:item,count:12},follow:{},come:{},wait:{},give:{item,count:1}};
function rig(kind,{small=['collect','follow','come','wait','give'].includes(kind),start=true}={}) {
  let memory=small?initialSmallJobsMemory('h_allay',{owner:context.owner,claim:context.claim,ops:context.ops,deadline_s_max:60}):initialMemory('h_allay');
  let queue=[];const reducer=small?smallJobsStep:step,sent=[],active=[],mutations=[];
  const world={blocks:Object.fromEntries(Array.from({length:kind==='move-block'?1:12},(_,x)=>[`${x},78,0`,item])),held:null,destination:{'minecraft:glass':3},pos:{x:-1,y:79,z:0},owner:{online:true,pos:{x:25,y:79,z:0}}};
  if(kind==='move-block')world.blocks[at(to)]=air;
  const feed=e=>{const input=freeze(copy(memory)),event=freeze(copy(e));const out=reducer(event,input);assert.deepEqual(out,reducer(event,input),'frozen deterministic step');memory=out.memory;queue.push(...out.actions);return out;};
  const event=(kind,payload={})=>feed({kind,body:memory.body,payload});
  const receipt=(a,payload)=>feed({kind:'mc.result',body:memory.body,correlation_id:a.correlation_id,payload});
  const state=()=>event('mc.state',{pos:copy(world.pos),owner:copy(world.owner)});
  const slots=o=>Object.entries(o).flatMap(([item,count])=>Array.from({length:Math.ceil(count/64)},(_,i)=>({item,count:Math.min(64,count-i*64)}))).map((s,slot)=>({...s,slot}));
  const apply=a=>{
    assert.notEqual(a.kind,'llm.complete','typed jobs make zero model requests on recorded port');
    const p=a.payload;let evidence={};
    if(a.kind==='mc.query')evidence=p.what==='inventory'?{what:'inventory',inventory:world.held?[copy(world.held)]:[]}:
      {what:'nearest_blocks',blocks:Object.entries(world.blocks).map(([key,block])=>{const [x,y,z]=key.split(',').map(Number);return {pos:{x,y,z},block};}).filter(b=>b.block!==air&&Math.hypot(b.pos.x+.5-world.pos.x,b.pos.y+.5-world.pos.y,b.pos.z+.5-world.pos.z)<=16&&!world.hidden?.includes(at(b.pos)))
        .sort((a,b)=>(a.block==='minecraft:stone')-(b.block==='minecraft:stone')||Math.hypot(a.pos.x-world.pos.x,a.pos.y-world.pos.y,a.pos.z-world.pos.z)-Math.hypot(b.pos.x-world.pos.x,b.pos.y-world.pos.y,b.pos.z-world.pos.z)).slice(0,256)};
    if(a.kind==='mc.goto') {world.pos=p.player?copy(world.owner.pos):{x:p.x,y:p.y,z:p.z};evidence={pos:copy(world.pos)};}
    if(a.kind==='mc.follow'){world.pos=copy(world.owner.pos);evidence={pos:copy(world.pos)};}
    if(a.kind==='mc.view_container')evidence={items:slots(world.destination)};
    if(a.kind==='mc.dig') {
      assert.equal(world.blocks[at(p)],p.expectedBlock,'never dig air or wrong block');
      assert.ok(!world.held||world.held.item===p.expectedBlock&&world.held.count<64);
      world.blocks[at(p)]=air;world.held={item:p.expectedBlock,count:(world.held?.count??0)+1};
      evidence={changed:[{pos:{x:p.x,y:p.y,z:p.z},from:p.expectedBlock,to:air}],held:copy(world.held)};mutations.push({kind:a.kind,pos:at(p)});
    }
    if(a.kind==='mc.place') {
      assert.equal(world.blocks[at(p)],air,'never place twice');assert.equal(world.held?.item,p.block);
      world.blocks[at(p)]=p.block;if(!--world.held.count)world.held=null;
      evidence={changed:[{pos:{x:p.x,y:p.y,z:p.z},from:air,to:p.block}],held:copy(world.held)};mutations.push({kind:a.kind,pos:at(p)});
    }
    if(a.kind==='mc.store') {
      assert.equal(world.held.item,p.item);const n=Math.min(p.count,world.held.count,7);
      world.destination[p.item]=(world.destination[p.item]??0)+n;world.held.count-=n;if(!world.held.count)world.held=null;
      evidence={item:p.item,count:n,held:copy(world.held)};mutations.push({kind:a.kind,count:n});
    }
    return {status:'done',code:({'mc.query':'queried','mc.goto':'arrived','mc.follow':'deadline_reached','mc.view_container':'container_viewed','mc.dig':'broken','mc.place':'placed','mc.store':'stored','mc.stop':'stopped','mc.reply':'shown'})[a.kind],evidence};
  };
  const next=(commit=true)=>{const a=queue.shift();assert.ok(a);active.push(memory.job?.status==='running');sent.push(copy(a));if(commit)receipt(a,apply(a));return a;};
  const run=()=>{for(let n=0;n<1500;n++){if(queue.length)next();else if(memory.job?.status==='running'&&['owner-state','return-state'].includes(memory.job.phase)){state();if(kind==='follow'&&sent.filter(a=>a.kind==='mc.follow').length>=4)break;}else return memory;}assert.ok(kind==='follow'||memory.job.status==='done'||memory.job.status==='needs-help');return memory;};
  event('resume.context',context);if(start){event('job.start',{id:kind,kind,params:params[kind]});if(['come','follow'].includes(kind))state();}
  return {get m(){return memory;},set m(v){memory=copy(v);},get q(){return queue;},clear(){queue=[];},world,sent,active,mutations,feed,event,receipt,apply,next,run,state};
}
function recover(r,patch={}) {
  r.clear();r.event('transport.disconnected');r.event('transport.disconnected');
  r.event('body.appeared',{...admission,...patch});assert.deepEqual(r.q.map(a=>a.kind),['mc.stop']);
}
test('remaining: plain and bounded stateful rows preserve observation-driven completion',()=>{
  for(const kind of ['mine','collect','move-block'])for(const fields of [{},{state:'x'},{state:'x'.repeat(512)}]) {
    const r=rig(kind);
    while(r.q.length) {
      const a=r.q.shift(),result=r.apply(a);
      if(result.evidence.blocks)result.evidence.blocks=result.evidence.blocks.map(b=>({...b,...fields}));
      r.receipt(a,result);
      if(r.m.job.phase==='return-state')r.state();
    }
    assert.equal(r.m.job.status,'done');invariant(r,kind);
  }
});
test('remaining: invalid state and unknown row keys stop before mutations',()=>{
  for(const kind of ['mine','collect','move-block'])for(const fields of [{state:''},{state:'x'.repeat(513)},{state:null},{state:1},{state:false},{state:{}},{state:[]},{extra:true},{state:'x',extra:true}]) {
    const r=rig(kind);
    while(!(r.q[0]?.kind==='mc.query'&&r.q[0].payload.what==='nearest_blocks'))r.next();
    const a=r.q.shift(),result=r.apply(a);Object.assign(result.evidence.blocks[0],fields);r.receipt(a,result);r.run();
    assert.equal(r.m.job.status,'needs-help');assert.equal(r.mutations.length,0);
    assert.ok(r.sent.some(a=>a.kind==='mc.stop'));
  }
});
test('remaining: stateful chest hazards still fence queries and active state scans',()=>{
  for(const kind of ['mine','collect','move-block'])for(const phase of ['query','dig']) {
    const r=rig(kind),chest={pos:{x:0,y:78,z:1},block:'minecraft:chest',state:'minecraft:chest[facing=north,type=single,waterlogged=false]'};
    if(phase==='query') {
      while(!(r.q[0]?.kind==='mc.query'&&r.q[0].payload.what==='nearest_blocks'))r.next();
      const a=r.q.shift(),result=r.apply(a);result.evidence.blocks.push(chest);r.receipt(a,result);
    } else {
      while(r.q[0]?.kind!=='mc.dig')r.next();
      r.q.shift();r.event('mc.state',{pos:r.world.pos,scan:[chest]});
    }
    assert.equal(r.m.job.status,'needs-help');assert.equal(r.mutations.length,0);
    assert.ok(r.q.some(a=>a.kind==='mc.stop'));
  }
});
function invariant(r,kind) {
  const w=r.world;
  if(['mine','move-block','collect'].includes(kind)) {
    const count=Object.values(w.blocks).filter(b=>b===item).length+(w.held?.item===item?w.held.count:0)+(w.destination[item]??0);
    assert.equal(count,kind==='move-block'?1:12,'conserved blocks plus items');
    assert.equal(w.destination['minecraft:glass'],3);
    assert.equal(new Set(r.mutations.filter(a=>a.kind==='mc.dig').map(a=>a.pos)).size,r.mutations.filter(a=>a.kind==='mc.dig').length);
    assert.equal(new Set(r.mutations.filter(a=>a.kind==='mc.place').map(a=>a.pos)).size,r.mutations.filter(a=>a.kind==='mc.place').length);
  }
  assert.equal(new Set(r.sent.map(a=>a.correlation_id)).size,r.sent.length,'fresh IDs across rolled-back sequence');
}
for(const kind of Object.keys(params))test(`remaining ${kind}: baseline on recorded-only host`,()=>{
  const r=rig(kind);r.run();assert.equal(r.m.job.status,kind==='follow'?'running':kind==='give'?'unsupported':'done');invariant(r,kind);
});
// Twenty reproducible seeded uncertainty trials per family. JSON checkpoints,
// not claims of process kills, actual connection drops or server restarts.
for(const kind of ['mine','move-block','collect','come','follow']) {
  const base=rig(kind);base.run();const expected=copy(base.world);
  const eligible=base.sent.map((_,i)=>i).filter(i=>base.active[i]);assert.ok(eligible.length>0);
  let seed=56;const cuts=Array.from({length:20},()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return eligible[seed%eligible.length];});
  for(const [trial,cut] of cuts.entries())for(const committed of [false,true])test(`T-MIND-resume ${kind} trial ${trial+1}/20 boundary ${cut} committed=${committed}`,()=>{
    const r=rig(kind);
    for(let n=0;n<cut;n++){if(!r.q.length)r.state();r.next();}
    if(!r.q.length)r.state();const a=r.next(false),saved=copy(r.m);if(committed)r.apply(a);
    r.m={...saved,sequence:0};recover(r);const stopped=copy(r.m);
    r.receipt(a,{status:'done',code:'broken',evidence:{}});assert.deepEqual(r.m,stopped,'old receipt cannot advance');
    r.run();invariant(r,kind);assert.equal(r.m.job.status,kind==='follow'?'running':'done');
    if(['mine','move-block','collect'].includes(kind))assert.deepEqual(r.world,expected,'same final world/holdings as uninterrupted');
  });
}
for(const kind of ['wait','give'])for(let trial=0;trial<20;trial++)test(`T-MIND-resume ${kind} terminal boundary ${trial+1}/20`,()=>{
  const r=rig(kind);const before=copy(r.world);recover(r);r.run();assert.deepEqual(r.world,before);assert.equal(r.mutations.length,0);assert.equal(r.m.job.status,'stopped');
});
for(const kind of ['mine','move-block','collect','follow','come'])for(const patch of [{nowMs:201},{nowMs:99},{claimRevision:'changed'},{custodyRevision:'changed'}])test(`${kind} changed authority ${JSON.stringify(patch)} asks before effects`,()=>{
  const r=rig(kind);recover(r,patch);r.run();assert.equal(r.m.job.status,'needs-help');assert.equal(r.mutations.length,0);assert.equal(r.m.remainingContext,null);
});
test('mine/collect observed counters replace corrupted cursor and accounting',()=>{
  for(const kind of ['mine','collect']){const r=rig(kind);while(r.mutations.length<3)r.next();r.m={...r.m,job:{...r.m.job,cleared:999,stored:999,remaining:[],held:{item:'minecraft:glass',count:64}}};recover(r);r.run();assert.equal(r.m.job.status,'done');assert.equal(r.m.job.cleared,12);invariant(r,kind);}
});
test('mine loss after final store is not counted or stored twice',()=>{
  const r=rig('mine');while(!(r.q[0]?.kind==='mc.store'&&Object.values(r.world.blocks).every(v=>v===air)))r.next();const a=r.next(false);r.apply(a);recover(r);r.run();assert.equal(r.world.destination[item],12);assert.equal(r.world.held,null);invariant(r,'mine');
});
test('full-cell omission, changed block, unrelated hand and destination delta all fail closed',()=>{
  for(const change of [w=>delete w.blocks['0,78,0'],w=>w.blocks['0,78,0']='minecraft:gold_block',w=>w.held={item:'minecraft:glass',count:1},w=>w.destination[item]=1]) {
    const r=rig('mine');while(r.m.job.needsDestinationBaseline!==false)r.next();r.clear();change(r.world);recover(r);r.run();assert.equal(r.m.job.status,'needs-help');assert.equal(r.mutations.length,0);
  }
});
test('collect fixes original candidates and count before first dig',()=>{
  const r=rig('collect');while(!r.m.job.baseline)r.next();r.world.blocks['12,78,0']=item;r.m={...r.m,job:{...r.m.job,collected:999,visited:[]}};recover(r);r.run();assert.equal(r.world.held.count,12);assert.equal(r.world.blocks['12,78,0'],item);assert.equal(r.m.job.cleared,12);
});
test('failed stop, malformed admission, duplicate disconnect and terminal body never bypass barrier',()=>{
  const r=rig('mine');r.clear();r.event('body.appeared',{});r.event('job.start',{id:'steal',kind:'build',params:{}});assert.equal(r.q.length,0);
  r.event('body.appeared',admission);const stop=r.q.shift();r.receipt(stop,{status:'failed',code:'interrupted'});assert.equal(r.q.length,0);
  r.event('body.appeared',admission);assert.equal(r.q.length,0);r.event('transport.disconnected');r.event('transport.disconnected');r.event('body.appeared',{...admission,session:'again'});assert.equal(r.q[0].kind,'mc.stop');
  r.clear();r.event('body.gone');r.event('body.appeared',{...admission,session:'terminal'});r.event('resume.context',{...context,session:'revive'});assert.equal(r.q.length,0);assert.equal(r.m.available,false);
});
test('foreign body, contexts and different jobs cannot steal the owned controller',()=>{
  const r=rig('mine'),before=copy(r.m);
  r.feed({body:'h_other',kind:'body.gone'});
  for(const kind of ['build.context','mine.context','haul.context','resume.context'])r.event(kind,{...context,session:'steal'});
  for(const kind of ['build','haul','mine','move-block','collect'])r.event('job.start',{id:'steal',kind,params:{}});
  assert.deepEqual(r.m,before);
});
test('movement waits for new state and never trusts an old owner position after stop',()=>{
  const r=rig('come');recover(r);r.next();assert.equal(r.q.length,0);r.world.owner.pos={x:29,y:79,z:0};r.state();assert.equal(r.q[0].payload.player,context.owner);r.run();assert.equal(r.m.job.status,'done');
  const f=rig('follow');recover(f);f.next();f.world.owner.online=false;f.state();f.run();assert.equal(f.m.job.status,'stopped');f.world.owner.online=true;f.state();assert.equal(f.q.length,0,'owner return cannot resurrect stopped intent');
});
test('small-job context cannot widen configured owner, claims or capabilities',()=>{
  for(const patch of [{owner:'p_other'},{claim:[{min:{x:-10,y:70,z:0},max:{x:0,y:80,z:0}}]},{ops:[...context.ops,'mc.give']}]) {
    const r=rig('wait',{start:false});r.m={...r.m,remainingContext:null};r.event('resume.context',{...context,...patch,session:'new'});assert.equal(r.m.remainingContext,null);
  }
});
test('idle reconnect re-arms only fresh admission; old intent and IDs stay consumed',()=>{
  const r=rig('move-block');r.run();recover(r);r.run();r.event('job.start',{id:'new',kind:'move-block',params:params['move-block']});assert.equal(r.q.length,0);assert.equal(r.m.remainingContext,null);assert.ok(r.m.seenJobs.includes('move-block'));
});
test('session cap is retained and longest body/session IDs fit the wire',()=>{
  const r=rig('mine');r.clear();r.m={...r.m,body:'a'.repeat(72),sequence:Number.MAX_SAFE_INTEGER-100,remainingSessions:Array.from({length:128},(_,i)=>`s${i}`)};
  r.event('body.appeared',admission);assert.equal(r.q.length,0);assert.equal(r.m.remainingSessions.length,128);
  r.m={...r.m,remainingSessions:[]};r.event('body.appeared',{...admission,session:'s'.repeat(32)});assert.ok(r.q[0].correlation_id.length<=128);
});
test('retained semantic bans of both entrypoints stop recovery and preserve consumed IDs',()=>{
  for(const kind of ['mine','collect']){const r=rig(kind);while(r.q[0]?.kind!=='mc.dig')r.next();const a=r.q[0];
    const semantic={kind:a.kind,payload:a.payload};const canonical=v=>v&&typeof v==='object'?`{${Object.keys(v).sort().map(k=>`${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`:JSON.stringify(v);
    r.m={...r.m,banned:[kind==='mine'?canonical(semantic):semantic],seenJobs:[...r.m.seenJobs,'old-job']};const bans=copy(r.m.banned);recover(r);r.run();
    assert.equal(r.m.job.status,'needs-help');assert.equal(r.mutations.length,0);assert.deepEqual(r.m.banned,bans);assert.ok(r.m.seenJobs.includes('old-job'));
  }
});
test('mine mixed original cells and partial stores reconcile by item with real sparse scans',()=>{
  const r=rig('mine');r.world.blocks['1,78,0']='minecraft:stone';
  while(r.mutations.length<3)r.next();recover(r);r.run();assert.equal(r.m.job.status,'done');assert.equal(r.m.job.cleared,12);
  assert.equal(r.world.destination[item],11);assert.equal(r.world.destination['minecraft:stone'],1);assert.equal(r.world.held,null);
});
test('collect preserves preexisting cargo through a lost committed dig',()=>{
  const r=rig('collect');r.world.held={item,count:5};while(r.q[0]?.kind!=='mc.dig')r.next();const a=r.next(false);r.apply(a);recover(r);r.run();
  assert.equal(r.m.job.status,'done');assert.equal(r.world.held.count,17);assert.equal(r.m.job.cleared,12);assert.deepEqual(r.m.job.baseline.hand,{[item]:5});
});
test('refilled mined cells are not credited as permission to duplicate items',()=>{
  const r=rig('mine');while(r.mutations.length<2)r.next();r.world.blocks['0,78,0']=item;recover(r);r.run();assert.equal(r.m.job.status,'needs-help');assert.equal(r.mutations.filter(a=>a.kind==='mc.dig').length,1);
});
test('collect retains the original small-job ten-oak-log fixture',()=>{
  const r=rig('collect',{start:false});r.world.blocks=Object.fromEntries(Object.keys(r.world.blocks).map(p=>[p,'minecraft:oak_log']));
  r.event('job.start',{id:'ten-logs',kind:'collect',params:{block:'minecraft:oak_log',count:10}});
  while(r.mutations.length<3)r.next();recover(r);r.run();assert.equal(r.m.job.status,'done');assert.equal(r.world.held.item,'minecraft:oak_log');assert.equal(r.world.held.count,10);
  assert.equal(Object.values(r.world.blocks).filter(b=>b==='minecraft:oak_log').length,2);assert.equal(r.m.job.cleared,10);
});
test('observed small jobs preserve latest-intent stop-fenced preemption',()=>{
  for(const kind of ['follow','come','collect']) {
    const r=rig(kind);const old=r.q[0];r.event('job.start',{id:'replacement',kind:'collect',params:params.collect});
    assert.equal(r.q.filter(a=>a.kind==='mc.stop').length,1,'new intent must stop existing task');
    r.event('job.start',{id:'latest-wait',kind:'wait',params:{}});const stop=r.q.find(a=>a.kind==='mc.stop');
    r.clear();r.receipt(old,r.apply(old));assert.equal(r.q.length,0,'old completion cannot start queued work');
    r.receipt(stop,{status:'failed',code:'interrupted'});assert.equal(r.q.length,0,'failed stop keeps latest intent fenced');
    r.receipt(stop,{status:'done',code:'stopped'});r.run();assert.equal(r.m.job.kind,'wait');assert.equal(r.m.job.status,'done');
    r.state();assert.equal(r.q.length,0,'late wait must stay stationary');assert.ok(r.m.seenJobs.includes('replacement'));
  }
});
test('wait during reconnect cancels original resume without bypassing its stop',()=>{
  const r=rig('collect');recover(r);const stop=r.q.shift();r.event('job.start',{id:'wait-on-reconnect',kind:'wait',params:{}});
  assert.equal(r.q.length,0);r.receipt(stop,{status:'done',code:'stopped'});r.run();assert.equal(r.m.job.kind,'wait');assert.equal(r.mutations.length,0);
});
test('owner loss or disconnect drops queued replacement without resurrecting work',()=>{
  for(const loss of ['offline','disconnect']) {
    const r=rig('follow');r.event('job.start',{id:'queued',kind:'collect',params:params.collect});const stop=r.q.find(a=>a.kind==='mc.stop');r.clear();
    if(loss==='offline'){r.world.owner.online=false;r.state();r.receipt(stop,{status:'done',code:'stopped'});}
    else {r.event('transport.disconnected');r.event('body.appeared',admission);r.run();}
    r.world.owner.online=true;r.state();assert.equal(r.q.length,0);assert.equal(r.m.remainingReplacement,null);assert.equal(r.m.job.status,'stopped');
  }
});
test('wait while disconnected cancels old resume; no task is sent without a route',()=>{
  const r=rig('follow');r.clear();r.event('transport.disconnected');r.event('job.start',{id:'offline-wait',kind:'wait',params:{}});assert.equal(r.q.length,0);
  r.event('body.appeared',admission);r.run();r.state();assert.equal(r.q.length,0);assert.equal(r.m.job.status,'stopped');assert.ok(r.m.seenJobs.includes('offline-wait'));
});
test('queued replacement starts only after stop and requires fresh owner state',()=>{
  const r=rig('collect');r.event('job.start',{id:'new-come',kind:'come',params:{}});const stop=r.q.find(a=>a.kind==='mc.stop');r.clear();r.receipt(stop,{status:'done',code:'stopped'});
  assert.equal(r.q.length,0);assert.equal(r.m.job.kind,'come');r.state();assert.equal(r.q[0].kind,'mc.goto');r.run();assert.equal(r.m.job.status,'done');
});
test('normal follow wire timeout renews only after fresh state',()=>{
  const r=rig('follow');const a=r.q.shift();r.receipt(a,{status:'timed_out',code:'deadline',evidence:{pos:r.world.pos}});
  assert.equal(r.m.job.status,'running');assert.equal(r.q.length,0);r.state();assert.equal(r.q[0].kind,'mc.follow');
});
test('fresh accepted mine context releases a completed remaining controller',()=>{
  const r=rig('move-block');r.run();r.event('mine.context',{claim:context.claim[0],pos:{x:0,y:79,z:0},capabilities:{moves:'walk',reach:4,inventory_stacks:9}});
  assert.equal(r.m.remainingObserved,false);assert.equal(r.m.remainingContext,null);
  r.event('job.start',{id:'walking-next',kind:'mine',params:params.mine});assert.equal(r.m.job.binding,undefined);assert.equal(r.m.job.kind,'mine');assert.equal(r.m.mineContext.capabilities.moves,'walk');
});
test('sparse scan omission without matching item gain never grants progress',()=>{
  const r=rig('mine');while(!r.m.job.baseline||r.m.job.needsDestinationBaseline)r.next();
  recover(r);while(r.q[0]?.kind!=='mc.query'||r.q[0]?.payload.what!=='nearest_blocks')r.next();const query=r.q.shift(),result=r.apply(query);
  assert.equal(query.payload.what,'nearest_blocks');result.evidence.blocks=result.evidence.blocks.filter(b=>at(b.pos)!=='0,78,0');r.receipt(query,result);r.run();
  assert.equal(r.m.job.status,'needs-help');assert.equal(r.mutations.length,0);assert.equal(r.world.blocks['0,78,0'],item);
});
test('an unobserved move source cannot credit a destination before any placement admission',()=>{
  const r=rig('move-block');while(!r.m.job.baseline)r.next();r.clear();r.world.blocks[at(to)]=item;
  recover(r);r.next();r.next();const query=r.q.shift(),result=r.apply(query);result.evidence.blocks=result.evidence.blocks.filter(b=>at(b.pos)!==at(from));
  r.receipt(query,result);r.run();assert.equal(r.m.job.status,'needs-help');assert.equal(r.mutations.length,0);assert.equal(r.world.blocks[at(from)],item);
});
test('fresh adjacent hazard stops approach and active dig in every item family',()=>{
  for(const kind of ['mine','collect','move-block'])for(const phase of ['approach','dig']) {
    const r=rig(kind);
    while(r.q[0]?.kind!=='mc.dig')r.next();
    const dig=r.q.shift();
    // For approach replay, restore the reducer immediately before the target goto receipt.
    if(phase==='approach') {
      const q=rig(kind);
      while(!(q.q[0]?.kind==='mc.goto'&&q.m.job.phase==='dig-route'))q.next();
      const go=q.q.shift();
      q.event('mc.state',{pos:q.world.pos,scan:[{pos:{x:0,y:78,z:1},block:'minecraft:lava'}]});
      assert.equal(q.m.job.status,'needs-help');assert.ok(q.q.some(a=>a.kind==='mc.stop'));
      q.receipt(go,q.apply(go));assert.ok(!q.q.some(a=>a.kind==='mc.dig'));assert.equal(q.mutations.length,0);
    } else {
      r.event('mc.state',{pos:r.world.pos,scan:[{pos:{x:0,y:78,z:1},block:'minecraft:lava'}]});
      assert.equal(r.m.job.status,'needs-help');assert.ok(r.q.some(a=>a.kind==='mc.stop'));
      const stopped=copy(r.m);r.receipt(dig,{status:'done',code:'broken',evidence:{}});assert.deepEqual(r.m,stopped);
    }
  }
});
test('query hazards fence an omitted move destination before any mutation',()=>{
  const r=rig('move-block');r.world.blocks['6,78,1']='minecraft:lava';r.run();
  assert.equal(r.m.job.status,'needs-help');assert.equal(r.mutations.length,0);
  assert.ok(r.sent.some(a=>a.kind==='mc.stop'));invariant(r,'move-block');
});
test('query hazard after a committed lost dig fences placement on recovery',()=>{
  const r=rig('move-block');while(r.q[0]?.kind!=='mc.dig')r.next();
  const dig=r.next(false);r.apply(dig);r.world.blocks['6,78,1']='minecraft:lava';
  recover(r);r.run();assert.equal(r.m.job.status,'needs-help');
  assert.equal(r.mutations.filter(a=>a.kind==='mc.place').length,0);invariant(r,'move-block');
});
for(const kind of ['mine','collect','move-block'])test(`${kind} recovery retains pre-stop state hazards across sparse queries`,()=>{
  const r=rig(kind);while(r.q[0]?.kind!=='mc.dig')r.next();
  const dig=r.next(false);r.apply(dig);recover(r);const stop=r.q.shift();
  const hazard={pos:kind==='move-block'?{x:6,y:78,z:1}:{x:0,y:78,z:1},block:'minecraft:lava'};
  r.event('mc.state',{pos:r.world.pos,scan:[hazard]});
  // The sparse query producer does not report this hazard again.
  assert.equal(r.world.blocks[at(hazard.pos)],undefined);
  assert.equal(r.m.job.status,'needs-help');
  r.receipt(stop,{status:'failed',code:'interrupted'});r.receipt(dig,{status:'done',code:'broken'});
  assert.equal(r.m.job.status,'needs-help');
  r.receipt(stop,{status:'done',code:'stopped'});r.run();
  assert.equal(r.m.job.status,'needs-help');assert.equal(r.mutations.length,1);
  assert.equal(r.m.remainingRecovery,null);assert.equal(r.m.remainingEligible,false);invariant(r,kind);
  recover(r,{session:'after-hazard'});r.run();
  assert.equal(r.m.job.status,'stopped');assert.equal(r.mutations.length,1,'another reconnect must not revive unsafe intent');
});
test('distant pre-stop state hazard permits safe observed recovery',()=>{
  const r=rig('move-block');while(r.q[0]?.kind!=='mc.dig')r.next();r.apply(r.next(false));recover(r);
  r.event('mc.state',{scan:[{pos:{x:25,y:78,z:1},block:'minecraft:lava'}]});
  r.run();assert.equal(r.m.job.status,'done');invariant(r,'move-block');
});
test('distant query hazard does not cancel an unrelated move',()=>{
  const r=rig('move-block');r.world.blocks['12,78,1']='minecraft:lava';r.run();
  assert.equal(r.m.job.status,'done');invariant(r,'move-block');
});
test('early collect hazard survives later sparse-query omission; distant hazards do not cancel',()=>{
  const r=rig('collect');r.event('mc.state',{scan:[{pos:{x:0,y:78,z:1},block:'minecraft:lava'}]});r.run();
  assert.equal(r.m.job.status,'needs-help');assert.equal(r.mutations.length,0);
  const q=rig('collect');q.event('mc.state',{scan:[{pos:{x:25,y:78,z:1},block:'minecraft:lava'}]});q.run();
  assert.equal(q.m.job.status,'done');invariant(q,'collect');
});
test('give arbitrary resource items stays explicitly unsupported at admission and preemption',()=>{
  for(const small of [true,false])for(const active of [true,false]) {
    const r=rig(active?'follow':'give',{small,start:active});
    r.event('job.start',{id:'give-diamond',kind:'give',params:{item:'minecraft:diamond',count:1}});
    r.run();assert.equal(r.m.job.kind,'give');assert.equal(r.m.job.status,'unsupported');
    assert.ok(r.sent.some(a=>a.kind==='mc.reply'&&a.payload.text.includes('not supported')));assert.equal(r.mutations.length,0);
  }
});
test('mine returns from distant destination before every source scan including lost stores',()=>{
  for(const committed of [null,false,true]) {
    const r=rig('mine');
    if(committed!==null){while(r.q[0]?.kind!=='mc.store')r.next();const a=r.next(false);if(committed)r.apply(a);recover(r);}
    r.run();assert.equal(r.m.job.status,'done');assert.equal(r.world.destination[item],12);invariant(r,'mine');
    assert.ok(r.sent.filter(a=>a.kind==='mc.goto'&&a.payload.x===from.x).length>12);
  }
});
test('source occlusion and bounded query truncation cannot grant missing progress',()=>{
  for(const hide of [true,false]) {
    const r=rig('mine');while(!r.m.job.baseline||r.m.job.needsDestinationBaseline)r.next();r.clear();
    if(hide)r.world.hidden=['0,78,0'];
    else for(let n=0;n<300;n++)r.world.blocks[`${n%10},${79+Math.floor(n/100)},${Math.floor(n/10)%10}`]='minecraft:glass';
    recover(r);r.run();assert.equal(r.m.job.status,'needs-help');assert.equal(r.mutations.length,0);
  }
});

test('a completed remaining controller does not capture a new build controller',()=>{
  const r=rig('move-block');r.run();r.m={...r.m,job:{kind:'build',status:'running'},inFlight:null};const before=copy(r.m);r.event('resume.context',{...context,session:'steal'});assert.deepEqual(r.m,before);
});
