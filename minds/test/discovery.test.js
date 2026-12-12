import test from 'node:test';
import assert from 'node:assert/strict';
import { initialMemory, step, walkedReturnPath, returnSupportProtected } from '../core/index.js';
const body='h_discovery', origin={x:0,y:64,z:0};
const p=(x,z=0,y=64)=>({x,y,z});
const clone=v=>JSON.parse(JSON.stringify(v));
const freeze=v=>{if(v && typeof v==='object'){Object.freeze(v);Object.values(v).forEach(freeze);}return v;};
function harness({budget={},claim={min:p(-8,-8,56),max:p(8,8,72)},waypoints=[p(1),p(2)],count=1}={}) {
  let m=initialMemory(body), actions=[];
  const event=(kind,payload,correlation_id)=>{
    const e={kind,body,...(payload===undefined?{}:{payload}),...(correlation_id?{correlation_id}:{})};
    const first=step(freeze(clone(e)),freeze(clone(m))),second=step(clone(e),clone(m));
    assert.deepEqual(first,second);m=first.memory;actions=first.actions;return first;
  };
  const result=(e,overrides={})=>event('mc.result',{status:'done',code:({'mc.query':'queried','mc.goto':'arrived','mc.dig':'broken','mc.stop':'stopped'}[(m.stop??m.inFlight)?.kind]),evidence:e,...overrides},(m.stop??m.inFlight)?.correlation_id);
  const inv=(n=0)=>result({what:'inventory',inventory:n?[{item:'minecraft:coal',count:n}]:[]});
  const world=(blocks=[])=>result({what:'nearest_blocks',blocks});
  const walk=()=>{const a=m.inFlight;return result({pos:p(a.payload.x,a.payload.z,a.payload.y),walked:[m.job.pos,p(a.payload.x,a.payload.z,a.payload.y)]});};
  event('discovery.context',{claim,pos:origin,budget:{horizontalRadius:8,verticalRadius:8,maxReachedPerSegment:8,maxRetained:16,...budget},revision:'claim1',session:'s1'});
  event('job.start',{id:'find-coal',kind:'discover',params:{block:'minecraft:coal_ore',count,waypoints}});
  return {event,result,inv,world,walk,get m(){return m;},get actions(){return actions;}};
}
const ore=pos=>({pos,block:'minecraft:coal_ore'});

test('discovery: plain and bounded stateful rows preserve fresh-target dig handling',()=>{
  for(const fields of [{},{state:'x'},{state:'x'.repeat(512)}]) {
    const h=harness({waypoints:[]}),target={...ore(p(1)),...fields};
    h.inv();h.world([target]);h.inv();h.world([target]);
    assert.equal(h.m.inFlight.kind,'mc.dig');assert.deepEqual(h.m.job.target,target);
    assert.deepEqual(h.m.inFlight.payload,{...p(1),expectedBlock:'minecraft:coal_ore'});
  }
});
test('discovery: invalid state and unknown row keys stop without a dig',()=>{
  for(const fields of [{state:''},{state:'x'.repeat(513)},{state:null},{state:1},{state:false},{state:{}},{state:[]},{extra:true},{state:'x',extra:true}]) {
    const h=harness();h.inv();h.world([{...ore(p(1)),...fields}]);
    assert.equal(h.m.job.blocker.code,'visibility_unconfirmed');assert.equal(h.m.job.status,'needs-help');
    assert.deepEqual(h.actions.map(a=>a.kind),['mc.stop']);
  }
});
test('discovery: stateful return supports remain protected',()=>{
  const h=harness();h.inv();h.world([{...ore(p(0,0,63)),state:'x'}]);
  assert.equal(h.m.job.blocker.code,'return_support_protected');
  assert.deepEqual(h.actions.map(a=>a.kind),['mc.stop']);
});

test('origin anchored circular/vertical caps and claim intersection stop before dispatch',()=>{
  for(const options of [
    {budget:{horizontalRadius:1},waypoints:[p(1),p(2)]},
    {budget:{horizontalRadius:1},waypoints:[p(1),p(1,1)]},
    {budget:{verticalRadius:0},waypoints:[p(1,0,65)]},
    {claim:{min:p(-1,-1,63),max:p(0,1,65)},waypoints:[p(1)]},
  ]){
    const h=harness(options);h.inv();h.world();
    if(h.m.inFlight){h.walk();h.world();}
    assert.equal(h.m.job.blocker.code,'search_exhausted');
    assert.ok(!h.actions.some(a=>a.kind==='mc.goto' && a.payload.x===2));
    assert.deepEqual(h.m.job.origin,origin);
  }
});

test('segment reached cap spends before dispatch; retained graph is capped without eviction',()=>{
  for(const budget of [{maxReachedPerSegment:1},{maxRetained:2}]){
    const h=harness({budget});h.inv();h.world();
    assert.equal(h.m.job.segmentSpent,1);assert.equal(h.m.job.nodes.length,1);
    h.walk();h.world();assert.equal(h.m.job.phase,'return');
    h.walk();assert.equal(h.m.job.status,'needs-help');
    assert.equal(h.m.job.blocker.code,'search_exhausted');
    assert.equal(h.m.job.totalSpent,1);assert.equal(h.m.job.nodes.length,2);
    assert.deepEqual(h.m.job.params.waypoints,[p(1),p(2)]);
    h.event('tick',{});assert.equal(h.m.job.blocker.code,'search_exhausted');
  }
});

test('JSON resume keeps spent reservation, fixed origin/claim, goal and exhaustion blocker',()=>{
  const h=harness({budget:{maxReachedPerSegment:1}});h.inv();h.world();
  const old=h.m.inFlight.correlation_id;
  h.event('transport.disconnected');h.event('transport.disconnected');
  assert.equal(h.m.job.status,'paused');assert.equal(h.m.job.segmentSpent,1);
  h.event('discovery.resume',{session:'s2',revision:'claim1',pos:origin});
  assert.equal(h.actions[0].kind,'mc.stop');assert.equal(h.m.job.totalSpent,1);
  h.event('mc.result',{status:'done',code:'arrived',evidence:{pos:p(1),walked:[origin,p(1)]}},old);
  assert.equal(h.m.job.nodes.length,1);
  h.result({});h.inv();h.world();
  assert.equal(h.m.job.status,'needs-help');assert.equal(h.m.job.blocker.code,'search_exhausted');
  assert.equal(h.m.job.totalSpent,1);assert.deepEqual(h.m.job.origin,origin);
  h.event('transport.disconnected');h.event('discovery.resume',{session:'s3',revision:'claim1',pos:origin});
  assert.equal(h.m.job.blocker.code,'search_exhausted');
});

test('return walks only recorded branch edges, never the adjacent but unwalked branch shortcut',()=>{
  // O-A-B-A-O-C-D; D is adjacent to B, but D-B was never walked.
  const route=[p(1),p(2),p(1),origin,p(0,1),p(1,1)];
  const h=harness({waypoints:route,budget:{maxReachedPerSegment:8}});h.inv();h.world();
  for(const target of route){assert.deepEqual(h.m.inFlight.payload,{...target,r:1});h.walk();h.world();}
  assert.deepEqual(walkedReturnPath(h.m.job),[p(1,1),p(0,1),origin]);
  const returned=[];
  while(h.m.inFlight){returned.push(h.m.inFlight.payload);h.walk();}
  assert.deepEqual(returned,[{...p(0,1),r:1},{...origin,r:1}]);
  assert.equal(h.m.job.status,'needs-help');assert.equal(h.m.job.blocker.code,'search_exhausted');
});

test('arrival endpoints, stale/misrouted results and non-adjacent or detoured paths cannot invent edges',()=>{
  for(const evidence of [
    {pos:p(1)}, {pos:p(1),walked:[p(-1),p(1)]},
    {pos:p(1),walked:[origin,p(0,1),p(1,1),p(1)]},
    {pos:p(2),walked:[origin,p(2)]},
  ]){
    const h=harness();h.inv();h.world();
    h.event('mc.result',{status:'done',code:'arrived',evidence},'stale');assert.equal(h.m.job.edges.length,0);
    const foreign=step({kind:'mc.result',body:'h_other',correlation_id:h.m.inFlight.correlation_id,payload:{status:'done',code:'arrived',evidence}},h.m);
    assert.deepEqual(foreign.actions,[]);assert.equal(foreign.memory.job.edges.length,0);
    h.result(evidence);assert.equal(h.m.job.blocker.code,'walk_unconfirmed');assert.equal(h.m.job.edges.length,0);
  }
});

test('floor/stair supports are protected, including the riser under recorded ascending edge',()=>{
  const h=harness({waypoints:[p(1,0,65),p(2,0,65)]});h.inv();h.world();h.walk();
  for(const pos of [p(0,0,63),p(0,0,64),p(1,0,63),p(1,0,64)])assert.equal(returnSupportProtected(h.m.job,pos),true);
  h.world([ore(p(1,0,64))]);
  assert.equal(h.m.job.blocker.code,'return_support_protected');
  assert.ok(!h.actions.some(a=>a.kind==='mc.dig'));
  assert.equal(h.actions[0].kind,'mc.stop');
});

test('only fresh visible targets are dug; pre-carried stock and dig held receipts do not count as pickups',()=>{
  const h=harness({waypoints:[]});h.inv(10);
  h.event('mc.state',{scan:[ore(p(1))]});
  h.world();assert.equal(h.m.job.status,'needs-help');assert.equal(h.m.job.picked,0);
  const f=harness({waypoints:[]});f.inv(10);f.world([ore(p(1))]);f.inv(10);f.world([ore(p(1))]);
  assert.equal(f.actions[0].kind,'mc.dig');
  f.result({changed:[{pos:p(1),from:'minecraft:coal_ore',to:'minecraft:air'}],held:{item:'minecraft:coal',count:11}});
  assert.equal(f.actions[0].kind,'mc.query');assert.equal(f.m.job.picked,0);
  f.inv(10);assert.equal(f.m.job.blocker.code,'pickup_unconfirmed');assert.equal(f.m.job.picked,0);
});

test('fresh inventory delta followed by walked return completes the original resource goal',()=>{
  const h=harness();h.inv(10);h.world();h.walk();h.world([ore(p(2))]);h.inv(10);h.world([ore(p(2))]);
  h.result({changed:[{pos:p(2),from:'minecraft:coal_ore',to:'minecraft:air'}]});h.inv(11);
  assert.equal(h.m.job.picked,1);h.world();
  assert.equal(h.m.job.phase,'return');h.walk();assert.equal(h.m.job.status,'done');
  assert.deepEqual(h.m.job.pos,origin);assert.equal(h.m.job.params.block,'minecraft:coal_ore');
});

test('Stop, owner loss and stuck fence late receipts behind a stop barrier',()=>{
  for(const kind of ['job.stop','owner.offline','session.closed','mc.stuck']) {
    const h=harness();h.inv();h.world();const old=h.m.inFlight.correlation_id;
    h.event(kind,{},kind==='mc.stuck'?old:undefined);
    assert.equal(h.actions[0].kind,'mc.stop');assert.equal(h.m.inFlight,null);
    h.event('mc.result',{status:'done',code:'arrived',evidence:{pos:p(1),walked:[origin,p(1)]}},old);
    assert.deepEqual(h.actions,[]);h.result({});assert.deepEqual(h.actions,[]);
    assert.notEqual(h.m.job.status,'running');
  }
});

test('explicit return is latched during an in-flight query and retraces the walked edge',()=>{
  const h=harness();h.inv();h.world();h.walk();h.event('discovery.return',{});
  assert.equal(h.m.job.returnRequested,true);h.world([ore(p(2))]);
  assert.deepEqual(h.m.inFlight.payload,{...origin,r:1});h.walk();
  assert.equal(h.m.job.status,'needs-help');assert.equal(h.m.job.totalSpent,1);
});

test('terminal route reconnect rearms only after Stop, never restarts or resets old goal/budget',()=>{
  const h=harness({waypoints:[]});h.inv();h.world();const old=clone(h.m.job);
  h.event('transport.disconnected');h.event('discovery.resume',{session:'s2',revision:'claim1',pos:origin});
  assert.equal(h.actions[0].kind,'mc.stop');h.result({});
  assert.equal(h.m.available,true);assert.deepEqual(h.m.job,old);assert.deepEqual(h.actions,[]);
  h.event('discovery.context',{claim:{min:p(-8,-8,56),max:p(8,8,72)},pos:origin,budget:old.budget,revision:'claim1',session:'s3'});
  h.event('job.start',{id:'fresh-search',kind:'discover',params:old.params});
  assert.equal(h.m.job.id,'fresh-search');assert.equal(h.actions[0].kind,'mc.query');
});

test('return failure retains search_exhausted as primary blocker and original goal',()=>{
  const h=harness({budget:{maxReachedPerSegment:1}});h.inv();h.world();h.walk();h.world();
  h.result({}, {status:'failed',code:'blocked'});
  assert.equal(h.m.job.blocker.code,'search_exhausted');assert.equal(h.m.job.returnBlocker.code,'action_unconfirmed');
  assert.equal(h.m.job.params.block,'minecraft:coal_ore');assert.equal(h.m.job.totalSpent,1);
});

test('walking pickups are excluded by a fresh pre-dig baseline and target visibility is rechecked',()=>{
  const h=harness();h.inv(10);h.world();h.walk();h.world([ore(p(2))]);h.inv(11);h.world([ore(p(2))]);
  h.result({changed:[{pos:p(2),from:'minecraft:coal_ore',to:'minecraft:air'}]});h.inv(11);
  assert.equal(h.m.job.picked,0);assert.equal(h.m.job.blocker.code,'pickup_unconfirmed');
  const f=harness({waypoints:[]});f.inv();f.world([ore(p(1))]);f.inv();f.world();
  assert.equal(f.m.job.status,'needs-help');assert.ok(!f.actions.some(a=>a.kind==='mc.dig'));
});

test('claim changes, death and uncertain digs never revive on resume; busy controller cannot be stolen',()=>{
  const h=harness();h.inv();h.world([ore(p(1))]);h.inv();h.world([ore(p(1))]);
  h.event('job.start',{id:'steal',kind:'mine',params:{box:{min:p(1),max:p(1)}}});
  assert.equal(h.m.job.kind,'discover');
  h.event('transport.disconnected');h.event('discovery.resume',{session:'s2',revision:'claim1',pos:origin});
  assert.equal(h.m.job.blocker.code,'resume_unconfirmed');
  const f=harness();f.inv();f.world();f.event('transport.disconnected');
  f.event('discovery.resume',{session:'s2',revision:'changed',pos:origin});assert.equal(f.m.job.blocker.code,'resume_unconfirmed');
  const g=harness();g.event('body.gone');g.event('discovery.resume',{session:'s2',revision:'claim1',pos:origin});
  assert.equal(g.m.available,false);assert.equal(g.m.job.status,'stopped');
});
