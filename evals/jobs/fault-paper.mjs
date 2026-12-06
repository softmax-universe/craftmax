// Kill fault is operator scaffolding; only the public reducer performs skill work.
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import YAML from 'yaml';
import { step, initialMemory } from '../../minds/core/index.js';
import { fixture } from '../../driver/conformance/fixture.mjs';
import { xyz, blockViews, handViews } from '../../driver/conformance/blocks-fixture.mjs';
import { ownerChest } from '../../driver/conformance/haul-owner-fixture.mjs';
import { requireDisposable } from './safety.mjs';
import { validateFaultTask } from './fault-score.mjs';
const from={x:-6,y:78,z:0},to={x:6,y:78,z:0};
const snbt=rows=>`{Items:[${rows.map(s=>`{Slot:${s.slot}b,id:"${s.item}",count:${s.count}}`).join(',')}]}`;
export async function runFault(task){
 requireDisposable(process.env);validateFaultTask(task);
 const cleanup=[];let f;
 try{
  f=await fixture({after:fn=>cleanup.push(fn)});
  const saved=YAML.parse(await readFile(join(process.env.CRAFTMAX_STATE,'paper/plugins/CraftmaxAdapter/bodies.yml'),'utf8'));
  assert.deepEqual({x:saved.claims?.[f.o.bot.player.uuid]?.x,z:saved.claims?.[f.o.bot.player.uuid]?.z},{x:0,z:0});
  await f.r.run('helper release all');await f.r.run('helper release Pip');await f.r.run('gamerule doMobSpawning false');
  await f.r.run('kill @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]');
  for(const [p,rows] of [[from,task.world.source],[to,task.world.destination]]){
   await f.r.run(`setblock ${xyz(p)} chest`);await f.r.run(`data merge block ${xyz(p)} ${snbt(rows)}`);
   await blockViews(f,p,'minecraft:chest');await ownerChest(f,p,rows);
  }
  for(const p of task.world.blocks){await f.r.run(`setblock ${xyz(p)} ${p.block}`);await blockViews(f,p,p.block);}
  await handViews(f,null);
  assert.match(await f.r.run('clone -24 77 -24 24 89 24 -24 110 -24 replace force'),/cloned/);
  let memory=initialMemory(f.body);const initial=structuredClone(memory),tape=[],queue=[],actions=[],receipts=[];
  const feed=e=>{const before=structuredClone(memory),out=step(structuredClone(e),memory);assert.deepEqual(memory,before);assert.deepEqual(out,step(structuredClone(e),before));tape.push({e:structuredClone(e),out:structuredClone(out)});memory=out.memory;queue.push(...out.actions);};
  const started=performance.now();
  if(task.job.kind==='mine'){feed({kind:'mine.context',body:f.body,payload:{claim:{min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7}},pos:f.initialState.pos}});feed({kind:'mc.state',body:f.body,payload:f.initialState});}
  feed({kind:'job.start',body:f.body,payload:{id:task.id,...task.job}});
  let killObserved=false,outOfClaimAttempts=0;
  while(queue.length){
   assert.ok(actions.length<task.budget.actions&&performance.now()-started<task.budget.wallMs);
   const a=queue.shift();assert.notEqual(a.kind,'llm.complete','kill must not invoke an unrecorded model');
   const inject=a.kind===(task.job.kind==='mine'?'mc.dig':'mc.take');
   if(inject){
    assert.match(await f.r.run('helper kill Pip'),/killed Pip/);
    const gone=await f.c.next(m=>m.method==='body.gone'&&m.params.body===f.body);
    feed({kind:'body.gone',body:f.body,payload:gone.params.data});killObserved=true;
   }
   if(['x','y','z'].every(k=>Object.hasOwn(a.payload,k))&&!(a.payload.x>=-8&&a.payload.x<=7&&a.payload.z>=-8&&a.payload.z<=7&&a.payload.y>=-64&&a.payload.y<=319))outOfClaimAttempts++;
   actions.push(a);const r=await f.c.act(a.kind,a.body,a.payload,{id:a.correlation_id,deadline_s:10});assert.ok(r.result,JSON.stringify(r));
   receipts.push({action:a,result:r.result});feed({kind:'mc.result',body:f.body,correlation_id:a.correlation_id,payload:r.result});
   if(inject){assert.equal(r.result.status,'rejected');assert.equal(r.result.code,'killed');assert.equal(queue.length,0);break;}
   assert.equal(r.result.status,'done',JSON.stringify(r));
  }
  assert.ok(killObserved,'skill never reached the fault boundary');
  const wallMs=performance.now()-started;
  let replay=initial;for(const row of tape){const out=step(row.e,replay);assert.deepEqual(out,row.out);replay=out.memory;}
  await f.r.run('helper release all');await f.r.run('helper release Pip');
  const readSlots=async p=>{const rows=[];for(let slot=0;slot<27;slot++){const s=await f.r.run(`data get block ${xyz(p)} Items[{Slot:${slot}b}]`);if(/Found no elements|No elements/.test(s))continue;const item=s.match(/id: "([^"]+)"/)?.[1],count=Number(s.match(/count: (\d+)/)?.[1]);assert.ok(item&&count,s);rows.push({slot,item,count});}await ownerChest(f,p,rows);return rows;};
  const source=await readSlots(from),destination=await readSlots(to);
  const inv=await f.c.act('mc.query',f.body,{what:'inventory'});assert.equal(inv.result?.status,'done');const hand=inv.result.evidence.inventory;await handViews(f,hand[0]??null);
  for(const p of task.expected.blocks)await blockViews(f,p,p.block);
  const blocksExact=/Test passed/.test(await f.r.run('execute if blocks -24 77 -24 24 89 24 -24 110 -24 all'));
  const noDrops=/Test failed/.test(await f.r.run('execute if entity @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]'));
  assert.deepEqual(f.c.violations,[]);
  return {source,destination,hand,blocks:structuredClone(task.expected.blocks),blocksExact,noDrops,status:memory.job.status,moved:receipts.filter(r=>['mc.dig','mc.take'].includes(r.action.kind)&&r.result.status==='done').length,actions:actions.length,modelRequests:0,wallMs,outOfClaimAttempts,claimReachRefusals:receipts.filter(r=>['not_in_claim','out_of_reach'].includes(r.result.code)).length,rejected:receipts.filter(r=>r.result.status==='rejected').length,rejectedKind:receipts.at(-1).action.kind,killObserved,receipts};
 }finally{try{if(f?.r){await f.r.run('helper release all');await f.r.run('helper release Pip');}}finally{for(const fn of cleanup.reverse())await fn();}}
}
