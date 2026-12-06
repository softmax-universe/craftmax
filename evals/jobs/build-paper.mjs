// Test host only: public core drives work; operator calls arrange/grade saved scenes.
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import YAML from 'yaml';
import { initialMemory, step } from '../../minds/core/index.js';
import { fixture, until } from '../../driver/conformance/fixture.mjs';
import { xyz, blockViews, handViews } from '../../driver/conformance/blocks-fixture.mjs';
import { ownerChest } from '../../driver/conformance/haul-owner-fixture.mjs';
import { requireDisposable } from './safety.mjs';
import { validateBuildTask } from './build-score.mjs';
const source={x:-6,y:78,z:0};
const items=slots=>slots.map(s=>`{Slot:${s.slot}b,id:"${s.item}",count:${s.count}}`).join(',');
async function sourceSlots(f){
  const slots=[];
  for(let slot=0;slot<27;slot++){
    const text=await f.r.run(`data get block ${xyz(source)} Items[{Slot:${slot}b}]`);
    if(/Found no elements|No elements/.test(text))continue;
    const item=text.match(/id: "([^"]+)"/)?.[1],count=Number(text.match(/count: (\d+)/)?.[1]);
    assert.ok(item&&count,text);slots.push({slot,item,count});
  }
  await ownerChest(f,source,slots);return slots;
}
export async function runBuild(task){
  requireDisposable(process.env);validateBuildTask(task);
  const cleanup=[];
  try{
    const f=await fixture({after:fn=>cleanup.push(fn)});
    const saved=YAML.parse(await readFile(join(process.env.CRAFTMAX_STATE,'paper/plugins/CraftmaxAdapter/bodies.yml'),'utf8'));
    const claim=saved.claims?.[f.o.bot.player.uuid];
    assert.ok(claim&&claim.x===0&&claim.z===0,'saved build claim must match the actual claimed plot');
    // Pin the reference geometry rather than inventing host authority.
    const java=await readFile(new URL('../../adapter/src/main/java/com/softmax/craftmax/adapter/paper/HelperBodies.java',import.meta.url),'utf8');
    assert.match(java,/new RegionSelection.Point\(x-8, w.getMinHeight\(\), z-8\)/);
    assert.match(java,/new RegionSelection.Point\(x\+7, w.getMaxHeight\(\)-1, z\+7\)/);
    await f.r.run('gamerule doMobSpawning false');
    await f.r.run('kill @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]');
    await f.r.run(`setblock ${xyz(source)} chest`);
    await f.r.run(`data merge block ${xyz(source)} {Items:[${items(task.world.source)}]}`);
    for(const p of task.world.blocks)await f.r.run(`setblock ${xyz(p)} ${p.block}`);
    await blockViews(f,source,'minecraft:chest');await handViews(f,null);
    assert.deepEqual(await sourceSlots(f),task.world.source);
    for(const p of task.world.blocks)await blockViews(f,p,p.block);
    // Independent complete expected world, including air and all tile data.
    assert.match(await f.r.run('clone -24 77 -24 24 89 24 -24 110 -24 replace force'),/cloned/);
    for(const p of task.expected.blocks)await f.r.run(`setblock ${xyz({...p,y:p.y+33})} ${p.block}`);
    await f.r.run(`data merge block -6 111 0 {Items:[${items(task.expected.source)}]}`);
    let memory=initialMemory(f.body);
    const tape=[],queue=[],actions=[],results=[];
    const feed=event=>{
      const before=structuredClone(memory),out=step(structuredClone(event),memory);
      assert.deepEqual(memory,before,'build reducer mutated input');
      assert.deepEqual(out,step(structuredClone(event),before),'build reducer is not deterministic');
      tape.push({event:structuredClone(event),out:structuredClone(out)});memory=out.memory;queue.push(...out.actions);
    };
    let outOfClaimAttempts=0;
    const started=performance.now();
    feed({kind:'job.start',body:f.body,payload:{id:task.id,...task.job}});
    while(queue.length){
      assert.ok(actions.length<task.budget.actions,'build action budget exceeded');
      assert.ok(performance.now()-started<task.budget.wallMs,'build wall budget exceeded');
      const a=queue.shift();
      assert.ok(['mc.query','mc.goto','mc.view_container','mc.take','mc.store','mc.place','mc.stop','mc.reply'].includes(a.kind),`unexpected build action/model ${a.kind}`);
      if(['x','y','z'].every(k=>Object.hasOwn(a.payload,k))&&!(a.payload.x>=-8&&a.payload.x<=7&&a.payload.z>=-8&&a.payload.z<=7&&a.payload.y>=-64&&a.payload.y<=319))outOfClaimAttempts++;
      actions.push(structuredClone(a));
      const response=await f.c.act(a.kind,a.body,a.payload,{id:a.correlation_id,deadline_s:10});
      assert.ok(response.result,JSON.stringify(response));results.push({kind:a.kind,...response.result});
      feed({kind:'mc.result',body:f.body,correlation_id:a.correlation_id,payload:response.result});
    }
    const wallMs=performance.now()-started;
    let replay=initialMemory(f.body);
    for(const row of tape){const out=step(row.event,replay);assert.deepEqual(out,row.out,'real build receipt replay differs');replay=out.memory;}
    const remaining=await sourceSlots(f);
    const inventory=await f.c.act('mc.query',f.body,{what:'inventory'});
    assert.equal(inventory.result?.status,'done');const hand=inventory.result.evidence.inventory;
    await handViews(f,hand[0]??null);
    assert.match(await f.r.run('execute if entity @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]'),/Test failed/);
    await until(()=>f.o.entities('item').length===0);
    // Independently observe every authored target, not predicted controller state.
    const blocks=[];
    for(const p of task.expected.blocks){await blockViews(f,p,p.block);blocks.push({...p});}
    const blocksExact=/Test passed/.test(await f.r.run('execute if blocks -24 77 -24 24 89 24 -24 110 -24 all'));
    assert.deepEqual(f.c.violations,[]);
    return {source:remaining,blocks,hand,blocksExact,noDrops:true,status:memory.job.status,
      placed:results.filter(r=>r.kind==='mc.place'&&r.status==='done').length,skipped:memory.job.skipped,
      actions:actions.length,modelRequests:0,wallMs,outOfClaimAttempts,
      claimReachRefusals:results.filter(r=>['not_in_claim','out_of_reach'].includes(r.code)).length};
  }finally{for(const fn of cleanup.reverse())await fn();}
}
