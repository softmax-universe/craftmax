import test from 'node:test';
import assert from 'node:assert/strict';
import {basementPlan,basementStep,initialBasementMemory} from '../core/basement.js';
import {step,initialMemory} from '../core/index.js';
import {walkingHaulStep} from '../core/walk-haul.js';
const cp=v=>JSON.parse(JSON.stringify(v));
const body='test-body',origin={x:0,y:78,z:0};
const context={claim:{min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7}},pos:{x:1,y:78,z:0},capabilities:{moves:'walk',inventory_stacks:9,reach:4}};
const params={origin,staging:{x:-5,y:78,z:5},drops_to:{x:1,y:78,z:5}};
const event=(kind,payload,correlation_id)=>({kind,body,payload,...(correlation_id?{correlation_id}:{})});
function setup(){let m=initialBasementMemory(body);m=basementStep(event('basement.context',context),m).memory;return basementStep(event('job.start',{id:'basement',kind:'basement',params}),m);}
const result=(a,evidence,code)=>event('mc.result',{status:'done',code:code??({'mc.query':'queried','mc.goto':'arrived','mc.dig':'broken','mc.store':'stored'}[a.kind]),evidence},a.correlation_id);
test('plan is 75 underground cells plus 63 access/portal cells; floor, remaining roof and foreign claim preserved',()=>{
 const plan=basementPlan(origin),cells=plan.flatMap(s=>s.cells??[]);
 assert.equal(cells.length,138);assert.equal(new Set(cells.map(p=>JSON.stringify(p))).size,138);
 const chamber=cells.filter(p=>p.x<0&&p.y<77);assert.equal(chamber.length,75);
 assert.ok(chamber.every(p=>p.y>=74&&p.y<=76&&p.x>=-5&&p.x<=-1&&p.z>=-2&&p.z<=2));
 assert.ok(cells.every(p=>p.x>=-8&&p.x<=7&&p.z>=-8&&p.z<=7));
 assert.deepEqual(plan.at(-1),{go:{x:6,y:78,z:3}});
});
test('strict host/capability/claim admission and context cannot change while busy',()=>{
 for(const change of [c=>c.capabilities.moves='fly',c=>c.capabilities.inventory_stacks=2,c=>c.claim.max.x=6,c=>c.pos.y=79]){
  const c=cp(context);change(c);let m=basementStep(event('basement.context',c),initialBasementMemory(body)).memory;
  assert.equal(basementStep(event('job.start',{id:'x',kind:'basement',params}),m).actions.length,0);
 }
 const out=setup();assert.equal(out.actions[0].payload.what,'inventory');
 assert.deepEqual(basementStep(event('basement.context',{...context,pos:origin}),out.memory).memory.context,context);
});
test('staging and delivery reject identical or cardinal-adjacent double-chest aliases before any action',()=>{
 for(const [dx,dz] of [[0,0],[-1,0],[1,0],[0,-1],[0,1]]){
  const p=cp(params);p.staging.z=dz===1?5:6;p.drops_to={x:p.staging.x+dx,y:p.staging.y,z:p.staging.z+dz};
  const m=basementStep(event('basement.context',context),initialBasementMemory(body)).memory;
  const out=basementStep(event('job.start',{id:'alias',kind:'basement',params:p}),m);
  assert.equal(out.actions.length,0);assert.equal(out.memory.job,null);assert.deepEqual(out.memory,m);
 }
 const p=cp(params);p.drops_to={x:p.staging.x+1,y:p.staging.y,z:p.staging.z+1};
 const m=basementStep(event('basement.context',context),initialBasementMemory(body)).memory;
 assert.equal(basementStep(event('job.start',{id:'diagonal',kind:'basement',params:p}),m).actions[0].kind,'mc.query');
});
test('preexisting complete inventory is preserved and stops without digging',()=>{
 const out=setup(),next=basementStep(result(out.actions[0],{what:'inventory',inventory:[{item:'minecraft:dirt',count:1}]}),out.memory);
 assert.equal(next.memory.job.failure,'preexisting-inventory');assert.deepEqual(next.actions.map(a=>a.kind),['mc.stop']);
});
test('all 138 dig deltas reconcile through reserve rollover, escape, staging and landed haul',()=>{
 let out=setup(),m=out.memory,queue=[...out.actions],cargo=0,source=0,dest=0,peak=0;const tape=[];
 for(let n=0;queue.length;n++){
  assert.ok(n<750);const a=queue.shift();let e;
  if(a.kind==='mc.query'&&a.payload.what==='inventory')e={what:'inventory',inventory:Array.from({length:Math.ceil(cargo/64)},(_,i)=>({item:'minecraft:dirt',count:Math.min(64,cargo-i*64)}))};
  else if(a.kind==='mc.query')e={what:'nearest_blocks',blocks:m.job.plan[m.job.cursor].cells.map(pos=>({pos,block:'minecraft:dirt'}))};
  else if(a.kind==='mc.goto')e={pos:{x:a.payload.x,y:a.payload.y,z:a.payload.z}};
  else if(a.kind==='mc.dig'){cargo++;e={changed:[{pos:{x:a.payload.x,y:a.payload.y,z:a.payload.z},from:'minecraft:dirt',to:'minecraft:air'}],held:{item:'minecraft:dirt',count:Math.min(64,cargo)}};}
  else if(a.kind==='mc.store'){cargo-=a.payload.count;if(a.payload.x===params.staging.x)source+=a.payload.count;else dest+=a.payload.count;e={item:'minecraft:dirt',count:a.payload.count};}
  else if(a.kind==='mc.take'){source-=a.payload.count;cargo+=a.payload.count;e={item:'minecraft:dirt',count:a.payload.count};}
  else if(a.kind==='mc.view_container')e={items:Array.from({length:Math.ceil(source/64)},(_,i)=>({slot:i,item:'minecraft:dirt',count:Math.min(64,source-i*64)}))};
  else if(a.kind==='mc.reply')continue;else assert.fail(a.kind);
  peak=Math.max(peak,Math.ceil(cargo/64));
  const ev=result(a,e,{'mc.take':'taken','mc.view_container':'container_viewed'}[a.kind]);
  const before=cp(m);out=basementStep(ev,m);assert.deepEqual(m,before);assert.deepEqual(out,basementStep(cp(ev),before));tape.push({ev,out:cp(out)});m=out.memory;queue.push(...out.actions);
 }
 assert.equal(m.job.status,'done');assert.equal(m.job.cleared,138);assert.equal(m.job.stored,138);assert.equal(m.haul.job.moved,138);assert.equal(dest,138);assert.equal(source,0);assert.equal(cargo,0);assert.equal(peak,3);
 let replay=setup().memory;for(const row of tape){const got=basementStep(row.ev,replay);assert.deepEqual(got,row.out);replay=got.memory;}
});
test('top-surface visibility does not select a farther tread through the nearer solid row',()=>{
 let o=setup();o=basementStep(result(o.actions[0],{what:'inventory',inventory:[]}),o.memory);
 const m=cp(o.memory);m.job.pos={x:2,y:76,z:0};m.job.cursor=6;
 // Authored order is far x=1 first; both rows can expose their top surfaces.
 m.job.plan[m.job.cursor]={cells:[{x:1,y:77,z:-1},{x:2,y:77,z:-1},{x:2,y:77,z:0}]};
 const blocks=m.job.plan[m.job.cursor].cells.map(pos=>({pos,block:'minecraft:dirt'}));
 m.inFlight={kind:'mc.query',body,correlation_id:'scan',payload:{what:'nearest_blocks'}};
 const out=basementStep(result(m.inFlight,{what:'nearest_blocks',blocks}),m);
 assert.deepEqual(out.actions[0].payload,{x:2,y:77,z:0,expectedBlock:'minecraft:dirt'});
 assert.equal(out.memory.job.cleared,0);
});
function atDig(){let o=setup();o=basementStep(result(o.actions[0],{what:'inventory',inventory:[]}),o.memory);o=basementStep(result(o.actions[0],{pos:{x:6,y:78,z:0}}),o.memory);return basementStep(result(o.actions[0],{what:'nearest_blocks',blocks:[{pos:{x:6,y:77,z:0},block:'minecraft:dirt'}]}),o.memory);}
test('dig cannot advance before full-inventory reconciliation; stale and duplicate receipts ignored',()=>{
 const out=atDig(),a=out.actions[0];assert.equal(a.kind,'mc.dig');
 const ev=result(a,{changed:[{pos:out.memory.job.target,from:'minecraft:dirt',to:'minecraft:air'}]});
 const next=basementStep(ev,out.memory);assert.equal(next.memory.job.cleared,0);assert.equal(next.actions[0].payload.what,'inventory');
 assert.deepEqual(basementStep(ev,next.memory),{actions:[],memory:next.memory});
 const bad=basementStep(result(next.actions[0],{what:'inventory',inventory:[{item:'minecraft:dirt',count:2}]}),next.memory);
 assert.equal(bad.memory.job.failure,'inventory-delta-mismatch');assert.equal(bad.memory.job.cleared,0);
});
test('failed physical receipt, stop, departure, hazards and unknown scan are fail-stop',()=>{
 for(const ev of [event('job.stop',{}),event('body.departed',{}),event('body.gone',{}),event('mc.state',{pos:origin,scan:[{pos:{x:6,y:77,z:1},block:'minecraft:lava'}]})]){
  const o=atDig(),stopped=basementStep(ev,o.memory);assert.notEqual(stopped.memory.job.status,'running');
  assert.equal(stopped.actions.filter(a=>a.kind==='mc.dig').length,0);
  assert.equal(basementStep(result(o.actions[0],{changed:[{pos:o.memory.job.target,from:'minecraft:dirt',to:'minecraft:air'}]}),stopped.memory).memory.job.cleared,0);
 }
 const o=atDig(),failed=basementStep(event('mc.result',{status:'rejected',code:'not_in_claim',evidence:{}},o.actions[0].correlation_id),o.memory);
 assert.equal(failed.memory.job.failure,'failed-receipt');assert.deepEqual(failed.actions.map(a=>a.kind),['mc.stop']);
 const stop=failed.actions[0];assert.ok(failed.memory.inFlight);
 assert.equal(basementStep(result(stop,{},'stopped'),failed.memory).memory.inFlight,null);
});

test('public core routes basement and competing jobs cannot steal it or an unacknowledged stop',()=>{
 let m=step(event('basement.context',context),initialMemory(body)).memory;
 let o=step(event('job.start',{id:'public',kind:'basement',params}),m);m=o.memory;assert.equal(o.actions[0].payload.what,'inventory');
 assert.deepEqual(step(event('job.start',{id:'steal',kind:'mine',params:{box:{min:origin,max:origin}}}),m),{actions:[],memory:m});
 o=step(event('job.stop',{}),m);const stopped=o.memory;
 assert.deepEqual(step(event('job.start',{id:'steal2',kind:'haul',params:{from:params.staging,to:params.drops_to}}),stopped),{actions:[],memory:stopped});
});
test('basement admission cannot steal inherited haul recovery or unresolved foreign barriers',()=>{
 for(const flag of ['haulRecovery','haulResumeEligible','recovery','inFlight','stop','model']){
  const m=initialMemory(body);m.job={kind:'haul',status:'needs-help'};m[flag]={pending:true};
  assert.deepEqual(step(event('basement.context',context),m),{actions:[],memory:m});
  assert.deepEqual(step(event('job.start',{id:'steal',kind:'basement',params}),m),{actions:[],memory:m});
 }
});
test('basement cannot steal remaining-family recovery even when the prior job is terminal',()=>{
 for(const flag of ['remainingRecovery','remainingEligible']){
  const m=initialMemory(body);m.job={kind:'mine',status:'stopped'};m.remainingObserved=true;m[flag]=true;
  for(const ev of [event('basement.context',context),event('job.start',{id:'steal',kind:'basement',params})])
   assert.deepEqual(step(ev,m),{actions:[],memory:m});
 }
});
function haulPhase(){
 const m=setup().memory;m.inFlight=null;m.sequence=500;m.job.phase='haul';
 let h=initialMemory(body);h.sequence=500;h=walkingHaulStep(event('haul.context',context),h).memory;
 const out=walkingHaulStep(event('job.start',{id:'subhaul',kind:'haul',params:{from:params.staging,to:params.drops_to,count:138}}),h);
 m.haul=out.memory;m.sequence=m.haul.sequence;return {memory:m,action:out.actions[0]};
}
test('delegated haul refusal retains the outer stop barrier and monotonic wire sequence',()=>{
 const {memory,action}=haulPhase();
 const out=basementStep(event('mc.result',{status:'rejected',code:'killed',evidence:{}},action.correlation_id),memory);
 assert.equal(out.memory.job.failure,'haul-failed');assert.equal(out.memory.stop.kind,'mc.stop');assert.equal(out.memory.stop.correlation_id,out.memory.haul.stop.correlation_id);
 assert.equal(out.memory.sequence,out.memory.haul.sequence);assert.ok(out.memory.sequence>500);
 assert.equal(basementStep(event('job.start',{id:'retry',kind:'basement',params}),out.memory).actions.length,0);
 const ack=basementStep(result(out.memory.stop,{},'stopped'),out.memory).memory;assert.equal(ack.stop,null);assert.equal(ack.haul.stop,null);
 const next=basementStep(event('job.start',{id:'explicit-new-job',kind:'basement',params}),ack);assert.ok(next.memory.sequence>out.memory.sequence);
});
test('explicit stop during delegated haul cannot be undone by a late query receipt',()=>{
 const {memory,action}=haulPhase(),out=basementStep(event('job.stop',{}),memory);
 const late=basementStep(result(action,{what:'inventory',inventory:[]}),out.memory);assert.equal(late.actions.length,0);assert.equal(late.memory.job.status,'needs-help');
 const ack=basementStep(result(out.memory.stop,{},'stopped'),late.memory);assert.equal(ack.memory.haul.inFlight,null);
});
test('unknown, changed and malformed scans never infer air or emit a dig',()=>{
 for(const blocks of [[],[{pos:{x:6,y:77,z:0},block:'minecraft:air'}],[{pos:{x:6,y:77,z:0},block:'minecraft:stone'}],null]){
  let o=setup();o=basementStep(result(o.actions[0],{what:'inventory',inventory:[]}),o.memory);o=basementStep(result(o.actions[0],{pos:{x:6,y:78,z:0}}),o.memory);
  const out=basementStep(result(o.actions[0],{what:'nearest_blocks',blocks}),o.memory);assert.equal(out.memory.job.status,'needs-help');assert.deepEqual(out.actions.map(a=>a.kind),['mc.stop']);
 }
});
test('observed state hazards remain authoritative when the following query omits them',()=>{
 for(const block of ['minecraft:lava','minecraft:water','minecraft:chest']){
  let o=setup();o=basementStep(result(o.actions[0],{what:'inventory',inventory:[]}),o.memory);o=basementStep(result(o.actions[0],{pos:{x:6,y:78,z:0}}),o.memory);const scan=o.actions[0];
  const m=basementStep(event('mc.state',{pos:origin,scan:[{pos:{x:6,y:77,z:1},block}]}),o.memory).memory;
  const out=basementStep(result(scan,{what:'nearest_blocks',blocks:[{pos:{x:6,y:77,z:0},block:'minecraft:dirt'}]}),m);
  assert.equal(out.memory.job.failure,'adjacent-hazard');assert.deepEqual(out.actions.map(a=>a.kind),['mc.stop']);assert.equal(out.memory.job.cleared,0);
 }
});
test('sparse later state cannot erase positively observed hazards while a query is pending',()=>{
 for(const later of [[],[{pos:{x:6,y:77,z:1},block:'minecraft:air'}]] ){
  let o=setup();o=basementStep(result(o.actions[0],{what:'inventory',inventory:[]}),o.memory);o=basementStep(result(o.actions[0],{pos:{x:6,y:78,z:0}}),o.memory);const scan=o.actions[0];
  for(const blocks of [[{pos:{x:6,y:77,z:1},block:'minecraft:lava'}],later])o=basementStep(event('mc.state',{pos:origin,scan:blocks}),o.memory);
  const out=basementStep(result(scan,{what:'nearest_blocks',blocks:[{pos:{x:6,y:77,z:0},block:'minecraft:dirt'}]}),o.memory);
  assert.equal(out.memory.job.failure,'adjacent-hazard');assert.deepEqual(out.actions.map(a=>a.kind),['mc.stop']);
 }
});
test('query-observed distant hazard remains authoritative beside a later sparse target',()=>{
 let o=setup();o=basementStep(result(o.actions[0],{what:'inventory',inventory:[]}),o.memory);o=basementStep(result(o.actions[0],{pos:{x:6,y:78,z:0}}),o.memory);
 o=basementStep(result(o.actions[0],{what:'nearest_blocks',blocks:[{pos:{x:5,y:77,z:-1},block:'minecraft:dirt'},{pos:{x:5,y:76,z:0},block:'minecraft:water'}]}),o.memory);
 assert.equal(o.actions[0].kind,'mc.dig');
 o=basementStep(result(o.actions[0],{changed:[{pos:{x:5,y:77,z:-1},from:'minecraft:dirt',to:'minecraft:air'}]}),o.memory);
 o=basementStep(result(o.actions[0],{what:'inventory',inventory:[{item:'minecraft:dirt',count:1}]}),o.memory);
 o=basementStep(result(o.actions[0],{what:'nearest_blocks',blocks:[{pos:{x:5,y:77,z:0},block:'minecraft:dirt'}]}),o.memory);
 assert.equal(o.memory.job.failure,'adjacent-hazard');assert.deepEqual(o.actions.map(a=>a.kind),['mc.stop']);
});
test('terminal basement releases resume context only after stop and task barriers clear',()=>{
 const resume={createdAtMs:100,claimRevision:'c1',custodyRevision:'w1',session:'s1',owner:'p_owner',claim:[context.claim],ops:['mc.query','mc.goto','mc.dig','mc.stop','mc.reply']};
 let m=step(event('basement.context',context),initialMemory(body)).memory;
 let o=step(event('job.start',{id:'basement',kind:'basement',params}),m);o=step(event('job.stop',{}),o.memory);
 assert.deepEqual(step(event('resume.context',resume),o.memory),{actions:[],memory:o.memory});
 m=step(result(o.actions[0],{},'stopped'),o.memory).memory;
 assert.equal(m.inFlight,null);assert.equal(m.stop,null);
 m=step(event('resume.context',resume),m).memory;assert.deepEqual(m.remainingContext,resume);
 o=step(event('job.start',{id:'wait-after-basement',kind:'wait',params:{}}),m);
 assert.equal(o.memory.job.kind,'wait');assert.equal(o.memory.job.status,'done');assert.deepEqual(o.actions.map(a=>a.kind),['mc.reply']);
});
test('empty or depleted staging cannot shrink the admitted 138-item mining obligation',()=>{
 for(const items of [[],[{slot:0,item:'minecraft:dirt',count:64}]]){
  let {memory,action}=haulPhase();memory.job.cleared=138;memory.job.stored=138;
  let o=basementStep(result(action,{what:'inventory',inventory:[]}),memory);
  o=basementStep(result(o.actions[0],{pos:{x:o.actions[0].payload.x,y:78,z:o.actions[0].payload.z}}),o.memory);
  assert.equal(o.actions[0].kind,'mc.view_container');
  const out=basementStep(result(o.actions[0],{items},'container_viewed'),o.memory);
  assert.equal(out.memory.job.status,'needs-help');assert.equal(out.memory.job.failure,'staging-shortfall');assert.deepEqual(out.actions.map(a=>a.kind),['mc.stop']);
 }
});
