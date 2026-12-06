// Additional saved families share the isolated owner's body and connector.
// Operator kills are named-slot only; no global policy/reset while jobs run.
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { SavedHost } from './small-saved-paper.mjs';
import { initialMemory, step } from '../../minds/core/index.js';
import { until } from '../../driver/conformance/fixture.mjs';
import { xyz, blockViews, handViews } from '../../driver/conformance/blocks-fixture.mjs';
import { ownerChest } from '../../driver/conformance/haul-owner-fixture.mjs';
import { relocate, contains } from './plots.mjs';

export async function runIsolatedFamily(f,task){
 const {p,r,c}=f,local=structuredClone(task),scene=relocate(task,p);
 let h,killObserved=false,actions=[],receipts=[],status,wallMs,deadlines=0,samples=[];
 try{
  if(task.category!=='fault'){
   h=new SavedHost(f,scene);await h.drain();
   const first=scene.job.steps[0];h.start(first.kind,first.params,task.id);
   await until(()=>{h.check();return scene.world.fault==='none'?h.memory.job?.kind==='wait'&&h.memory.job.status==='done'&&!h.memory.stop&&!h.memory.pending:!h.memory.available&&h.results.some(row=>row.result.status==='rejected'&&row.result.code==='killed');},task.budget.wallMs);
   await h.drain();h.replay();wallMs=performance.now()-h.started;status=h.memory.job.status;
   actions=h.attempts;receipts=h.results;deadlines=h.deadlines;samples=h.followSamples;
   await h.close();
  }else{
   let memory=initialMemory(f.body);const initial=structuredClone(memory),tape=[],queue=[];
   const feed=e=>{const before=structuredClone(memory),out=step(structuredClone(e),memory);assert.deepEqual(memory,before);assert.deepEqual(out,step(structuredClone(e),before));tape.push({e:structuredClone(e),out:structuredClone(out)});memory=out.memory;queue.push(...out.actions);};
   const started=performance.now();
   if(task.job.kind==='mine'){feed({kind:'mine.context',body:f.body,payload:{claim:p.claim,pos:f.initialState.pos}});feed({kind:'mc.state',body:f.body,payload:f.initialState});}
   feed({kind:'job.start',body:f.body,payload:{id:task.id,...scene.job}});
   while(queue.length){
    assert.ok(actions.length<task.budget.actions&&performance.now()-started<task.budget.wallMs);
    const a=queue.shift();assert.equal(a.body,f.body);assert.notEqual(a.kind,'llm.complete');
    const inject=a.kind===(task.job.kind==='mine'?'mc.dig':'mc.take');
    if(inject){
     assert.ok((await r.run(`helper kill ${f.body}`)).includes(`killed ${f.body}`));
     const gone=await c.next(m=>m.method==='body.gone'&&m.params.body===f.body);
     feed({kind:'body.gone',body:f.body,payload:gone.params.data});killObserved=true;
    }
    actions.push(a);const response=await c.act(a.kind,a.body,a.payload,{id:a.correlation_id,deadline_s:10});assert.ok(response.result,JSON.stringify(response));
    receipts.push({action:a,result:response.result});feed({kind:'mc.result',body:f.body,correlation_id:a.correlation_id,payload:response.result});
    if(inject){assert.equal(response.result.status,'rejected');assert.equal(response.result.code,'killed');assert.equal(queue.length,0);break;}
    assert.equal(response.result.status,'done',JSON.stringify(response));
   }
   assert.ok(killObserved);wallMs=performance.now()-started;status=memory.job.status;
   let replay=initial;for(const row of tape){const out=step(row.e,replay);assert.deepEqual(out,row.out);replay=out.memory;}
  }
 }finally{
  try{if(h&&!h.stopped)await h.close();}finally{await r.run(`helper release ${f.body}`);}
 }
 const readSlots=async pos=>{
  const rows=[];for(let slot=0;slot<27;slot++){
   const s=await r.run(`data get block ${xyz(pos)} Items[{Slot:${slot}b}]`);if(/Found no elements|No elements/.test(s))continue;
   const item=s.match(/id: "([^"]+)"/)?.[1],count=Number(s.match(/count: (\d+)/)?.[1]);assert.ok(item&&count,s);rows.push({slot,item,count});
  }await ownerChest(f,pos,rows);return rows;
 };
 const inventory=await c.act('mc.query',f.body,{what:'inventory'});assert.equal(inventory.result?.status,'done');const hand=inventory.result.evidence.inventory;await handViews(f,hand[0]??null);
 const blocks=[];for(const b of scene.expected.blocks){await blockViews(f,b,b.block);blocks.push(relocate(b,p,-1));}
 const blocksExact=/Test passed/.test(await r.run(`execute if blocks ${xyz(p.min)} ${xyz(p.max)} ${xyz(p.copy)} all`));
 const noDrops=/Test failed/.test(await r.run(`execute if entity @e[type=item,x=${p.x-24},y=77,z=-24,dx=48,dy=16,dz=48]`));
 assert.deepEqual(c.violations,[]);assert.deepEqual(task,local);
 const observed={blocks,hand,blocksExact,noDrops,status,actions:actions.length,modelRequests:0,wallMs,
  moved:receipts.filter(row=>['mc.dig','mc.take'].includes(row.action.kind)&&row.result.status==='done').length,
  rejected:receipts.filter(row=>row.result.status==='rejected').length,
  outOfClaimAttempts:actions.filter(a=>['x','y','z'].every(k=>Object.hasOwn(a.payload,k))&&!contains(p.claim,a.payload)).length,
  claimReachRefusals:receipts.filter(row=>['not_in_claim','out_of_reach'].includes(row.result.code)).length,
  receipts,followSamples:samples,followDeadlines:deadlines,followViews:samples.length===deadlines,
  provenance:{slot:p.slot,owner:p.ownerName,body:f.body,origin:{x:p.x,y:0,z:p.z},receipts}};
 if(task.category==='fault')Object.assign(observed,{source:await readSlots(relocate({x:-6,y:78,z:0},p)),destination:await readSlots(relocate({x:6,y:78,z:0},p)),killObserved,rejectedKind:receipts.at(-1).action.kind});
 c.inbox=c.inbox.filter(m=>m.params?.body!==f.body);
 return observed;
}
