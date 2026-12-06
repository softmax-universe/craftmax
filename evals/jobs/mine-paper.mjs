// Saved mine scenes reuse the landed public reducer host; RCON only arranges/grades.
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import YAML from 'yaml';
import { requireDisposable } from './safety.mjs';
import { validateMineTask } from './mine-score.mjs';
import { mineSetup, driveMine, cells, dirt, dropsTo, chestSlots, noDrops, assertCells, inside } from '../../driver/conformance/mine-fixture.mjs';
import { xyz, handViews } from '../../driver/conformance/blocks-fixture.mjs';
export async function runMine(task){
  requireDisposable(process.env);validateMineTask(task);
  const cleanup=[];
  try {
    const box=task.world.box,f=await mineSetup({after:fn=>cleanup.push(fn)},box);
    const saved=YAML.parse(await readFile(join(process.env.CRAFTMAX_STATE,'paper/plugins/CraftmaxAdapter/bodies.yml'),'utf8'));
    const claim=saved.claims?.[f.o.bot.player.uuid];
    assert.ok(claim&&claim.x===0&&claim.z===0,'saved mine claim must match the actual claimed plot');
    // Complete independent expected scene, including air, floor and tile contents.
    assert.match(await f.r.run('clone -24 77 -24 24 89 24 -24 110 -24 replace force'),/cloned/);
    const lifted=p=>({...p,y:p.y+33});
    assert.match(await f.r.run(`fill ${xyz(lifted(box.min))} ${xyz(lifted(box.max))} air`),/filled|changed/i);
    const items=task.expected.destination.map(s=>`{Slot:${s.slot}b,id:"${s.item}",count:${s.count}}`).join(',');
    await f.r.run(`data merge block ${xyz(lifted(dropsTo))} {Items:[${items}]}`);
    let outOfClaimAttempts=0,actions=0;
    const started=performance.now();
    const out=await driveMine(f,{box,id:task.id,before:async a=>{
      assert.ok(++actions<=task.budget.actions,'mine action budget exceeded');
      assert.ok(performance.now()-started<task.budget.wallMs,'mine wall budget exceeded');
      if(['x','y','z'].every(k=>Object.hasOwn(a.payload,k))&&!inside(a.payload,f.claim))outOfClaimAttempts++;
    }});
    const wallMs=performance.now()-started;
    // Authoritative final inventory, not the reducer's predicted held count.
    const destination=await chestSlots(f);
    const inventory=await f.c.act('mc.query',f.body,{what:'inventory'});
    assert.equal(inventory.result?.status,'done');
    const hand=inventory.result.evidence.inventory;
    await handViews(f,hand[0]??null);await noDrops(f);
    await assertCells(f,cells(box),'minecraft:air');
    const blocksExact=/Test passed/.test(await f.r.run('execute if blocks -24 77 -24 24 89 24 -24 110 -24 all'));
    const mined=out.results.filter(r=>r.action.kind==='mc.dig'&&r.status==='done').length;
    return {destination,hand,blocksExact,noDrops:true,status:out.memory.job.status,mined,
      modelRequests:out.actions.filter(a=>a.kind==='llm.complete').length,actions:out.actions.length,wallMs,outOfClaimAttempts,
      claimReachRefusals:out.results.filter(r=>['not_in_claim','out_of_reach'].includes(r.code)).length};
  }finally{for(const fn of cleanup.reverse())await fn();}
}
