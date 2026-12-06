import test from 'node:test';
import assert from 'node:assert/strict';
import {step,initialMemory} from '../core/index.js';
const cp=v=>JSON.parse(JSON.stringify(v));
const body='bolt',from={x:0,y:78,z:0},to={x:12,y:78,z:0};
const context={claim:{min:{x:-8,y:-64,z:-8},max:{x:20,y:319,z:7}},pos:{x:3,y:78,z:0},capabilities:{moves:'walk',inventory_stacks:9,reach:4}};
const kinds=['dirt','stone','glass','oak_planks','cobblestone','netherrack','deepslate','gold_block','iron_block','diamond_block'].map(s=>`minecraft:${s}`);
const stacks=kinds.map(item=>({item,count:64}));
function host({capacity=9,source=stacks,params={},partial=64,occupied=[],alter=()=>{},onAction=()=>{}}={}){
 let memory=initialMemory(body),cargo=cp(occupied),src=cp(source),dest=[],peak=0,reads=0;
 const queue=[],actions=[],tape=[];
 const feed=event=>{
  const before=cp(memory),out=step(cp(event),memory);
  assert.deepEqual(memory,before);assert.deepEqual(out,step(cp(event),before));
  memory=out.memory;queue.push(...out.actions);tape.push({event:cp(event),out:cp(out)});return out;
 };
 feed({kind:'haul.context',body,payload:{...cp(context),capabilities:{...context.capabilities,inventory_stacks:capacity}}});
 feed({kind:'job.start',body,payload:{id:'h',kind:'haul',params:{from,to,...params}}});
 const change=(rows,item,n)=>{
  if(n<0){let left=-n;for(const s of rows.filter(s=>s.item===item)){const count=Math.min(s.count,left);s.count-=count;left-=count;}assert.equal(left,0);return rows.filter(s=>s.count);}
  for(const s of rows.filter(s=>s.item===item)){const count=Math.min(64-s.count,n);s.count+=count;n-=count;}
  while(n){const count=Math.min(64,n);rows.push({item,count});n-=count;}return rows;
 };
 for(let i=0;queue.length;i++){
  assert.ok(i<650);const a=queue.shift();actions.push(a);onAction(a,memory,feed);
  let evidence={},code={'mc.query':'queried','mc.goto':'arrived','mc.view_container':'container_viewed','mc.take':'taken','mc.store':'stored','mc.stop':'stopped','mc.reply':'shown'}[a.kind];assert.ok(code,a.kind);
  if(a.kind==='mc.query'){reads++;evidence={what:'inventory',inventory:cp(cargo)};}
  if(a.kind==='mc.goto')evidence={pos:{x:a.payload.x,y:a.payload.y,z:a.payload.z}};
  if(a.kind==='mc.view_container')evidence={items:src.map((s,slot)=>({...s,slot}))};
  if(['mc.take','mc.store'].includes(a.kind)){
   const p=a.payload,n=Math.min(p.count,partial);
   if(a.kind==='mc.take'){src=change(src,p.item,-n);cargo=change(cargo,p.item,n);}else {cargo=change(cargo,p.item,-n);dest=change(dest,p.item,n);}
   evidence={item:p.item,count:n,held:cp(cargo[0]??null)};peak=Math.max(peak,cargo.length);
  }
  const result={status:'done',code,evidence};alter(a,result,memory,feed);
  feed({kind:'mc.result',body,correlation_id:a.correlation_id,payload:result});
 }
 let replay=initialMemory(body);for(const {event,out} of tape){const got=step(event,replay);assert.deepEqual(got,out);replay=got.memory;}
 return {memory,actions,src,dest,cargo,peak,reads,tape,feed};
}
test('walking capacity9: ten mixed stacks, nine occupied at once, two trips and full conservation',()=>{
 const o=host();assert.equal(o.memory.job.status,'done');assert.equal(o.memory.job.moved,640);assert.equal(o.peak,9);assert.deepEqual(o.dest,stacks);assert.deepEqual(o.cargo,[]);assert.deepEqual(o.src,[]);
 assert.equal(o.actions.filter(a=>a.kind==='mc.goto').length,4);assert.ok(o.actions.filter(a=>a.kind==='mc.goto').every(a=>a.payload.y===78));
 assert.equal(o.reads,21);assert.equal(o.actions.filter(a=>a.kind.startsWith('llm.')).length,0);
});
test('same algorithm respects one advertised stack',()=>{const o=host({capacity:1});assert.equal(o.peak,1);assert.equal(o.memory.job.moved,640);assert.equal(o.actions.filter(a=>a.kind==='mc.goto').length,20);});
test('partial receipts reconcile every actual count, including mixed partial-stack packing',()=>{const o=host({source:stacks.slice(0,3),partial:17});assert.equal(o.memory.job.moved,192);assert.deepEqual(o.dest,stacks.slice(0,3));assert.equal(o.memory.job.status,'done');});
test('filtered count preserves other source materials',()=>{const o=host({params:{item:kinds[2],count:31}});assert.equal(o.memory.job.moved,31);assert.deepEqual(o.dest,[{item:kinds[2],count:31}]);assert.equal(o.src.find(s=>s.item===kinds[2]).count,33);});
test('empty source completes without take/store',()=>{const o=host({source:[]});assert.equal(o.memory.job.status,'done');assert.equal(o.memory.job.moved,0);assert.ok(!o.actions.some(a=>['mc.take','mc.store'].includes(a.kind)));});
test('preexisting reserve items preserved, no transfer',()=>{const o=host({occupied:stacks.slice(0,9)});assert.equal(o.memory.job.status,'needs-help');assert.deepEqual(o.cargo,stacks.slice(0,9));assert.deepEqual(o.memory.banned,[]);assert.ok(!o.actions.some(a=>a.kind==='mc.goto'||a.kind==='mc.take'));});
test('successful transfer without exact fresh full inventory stops before next transfer',()=>{
 let changed=false;const o=host({alter:(a,r,m)=>{if(a.kind==='mc.query'&&m.job.phase==='reconcile'&&!changed){changed=true;r.evidence.inventory=[];}}});
 assert.equal(o.memory.job.status,'needs-help');assert.equal(o.memory.job.moved,0);assert.equal(o.actions.filter(a=>a.kind==='mc.take').length,1);assert.ok(!o.actions.some(a=>a.kind==='mc.store'));
});
test('incomplete store reconciliation never credits delivered progress',()=>{const o=host({source:stacks.slice(0,1),alter:(a,r,m)=>{if(a.kind==='mc.query'&&m.job.transfer?.kind==='mc.store')r.evidence.inventory=cp(stacks.slice(0,1));}});assert.equal(o.memory.job.moved,0);assert.equal(o.memory.job.status,'needs-help');});
test('failed transfer is banned, stop fenced and never replayed',()=>{const o=host({alter:(a,r)=>{if(a.kind==='mc.take'){r.status='failed';r.code='timeout';}}});assert.equal(o.memory.job.status,'needs-help');assert.equal(o.actions.filter(a=>a.kind==='mc.take').length,1);assert.equal(o.memory.banned.length,1);});
test('duplicate transfer receipts cannot double-credit',()=>{const o=host({source:stacks.slice(0,1),alter:(a,r,m,feed)=>{if(a.kind==='mc.store')feed({kind:'mc.result',body,correlation_id:a.correlation_id,payload:cp(r)});}});assert.equal(o.memory.job.status,'done');assert.equal(o.memory.job.moved,64);});
test('permanent gone suppresses late receipts and future jobs',()=>{const o=host({onAction:(a,m,feed)=>{if(a.kind==='mc.take')feed({kind:'body.gone',body,payload:{}});}});assert.equal(o.memory.available,false);assert.equal(o.memory.job.status,'stopped');assert.equal(o.actions.filter(a=>a.kind==='mc.take').length,1);});
test('trusted context is strict and immutable during active work; cannot steal other controllers',()=>{
 let m=initialMemory(body);for(const payload of [{...context,kind:'golem'},{...context,capabilities:{...context.capabilities,moves:'fly'}}])assert.equal(step({kind:'haul.context',body,payload},m).memory.haulContext,undefined);
 m=step({kind:'haul.context',body,payload:context},m).memory;m=step({kind:'job.start',body,payload:{id:'a',kind:'haul',params:{from,to}}},m).memory;
 assert.deepEqual(step({kind:'haul.context',body,payload:{...context,pos:{x:5,y:78,z:0}}},m).memory,m);
 for(const status of ['running','waiting-material','stopping-material'])assert.equal(step({kind:'haul.context',body,payload:context},{...initialMemory(body),job:{kind:'build',status}}).memory.haulContext,undefined);
});
test('wrong-body, out-of-claim, sloped containers, overbudget and duplicate jobs rejected',()=>{
 let m=step({kind:'haul.context',body,payload:context},initialMemory(body)).memory;
 for(const params of [{from,to:{...to,x:21}},{from,to:{...to,y:79}},{from,to,count:3457},{from,to,bodyKind:'golem'}])assert.deepEqual(step({kind:'job.start',body,payload:{id:'bad',kind:'haul',params}},m).actions,[]);
 assert.deepEqual(step({kind:'haul.context',body:'foreign',payload:context},initialMemory(body)).actions,[]);
 const o=host({source:[]});assert.deepEqual(o.feed({kind:'job.start',body,payload:{id:'h',kind:'haul',params:{from,to}}}).actions,[]);
});
test('fresh shortfall on source return does not silently shrink remaining admitted job',()=>{
 let views=0;const o=host({capacity:1,alter:(a,r)=>{if(a.kind==='mc.view_container'&&++views===2)r.evidence.items=[];}});assert.equal(o.memory.job.status,'needs-help');assert.equal(o.memory.job.moved,64);assert.equal(o.memory.job.total,640);
});
test('invalid/failed receipts stop once and an unacknowledged stop fences replacement and context',()=>{
 for(const mode of ['arrival','transfer-count','store-count','stop']){
  const o=host({source:stacks.slice(0,1),alter:(a,r)=>{
   if(mode==='arrival'&&a.kind==='mc.goto')r.evidence.pos={x:900,y:78,z:900};
   if(mode==='transfer-count'&&a.kind==='mc.take')r.evidence.count=0;
   if(mode==='store-count'&&a.kind==='mc.store')r.evidence.count=65;
   if(mode==='stop'&&(a.kind==='mc.goto'||a.kind==='mc.stop')){r.status='failed';r.code='timeout';}
  }});
  assert.equal(o.memory.job.status,'needs-help');assert.equal(o.actions.filter(a=>a.kind==='mc.stop').length,1);
  if(mode==='stop'){
   assert.ok(o.memory.stop);
   assert.deepEqual(o.feed({kind:'job.start',body,payload:{id:'replacement',kind:'haul',params:{from,to}}}).actions,[]);
   assert.deepEqual(o.feed({kind:'haul.context',body,payload:{...context,pos:{x:9,y:78,z:0}}}).memory.haulContext,context);
  }
 }
});
test('malformed multi-slot inventory and duplicate source slots fail closed',()=>{
 for(const mode of ['inventory','slots']){const o=host({alter:(a,r)=>{if(mode==='inventory'&&a.kind==='mc.query')r.evidence.inventory=Array(10).fill(stacks[0]);if(mode==='slots'&&a.kind==='mc.view_container')r.evidence.items[1].slot=0;}});assert.equal(o.memory.job.status,'needs-help');assert.ok(!o.actions.some(a=>a.kind==='mc.take'));}
});
