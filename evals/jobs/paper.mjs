// Disposable Paper host for saved haul scenes, not a production runtime.
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir, homedir } from 'node:os';
import { readFile } from 'node:fs/promises';
import YAML from 'yaml';
import { join } from 'node:path';
import { fixture, until } from '../../driver/conformance/fixture.mjs';
import { ownerChest } from '../../driver/conformance/haul-owner-fixture.mjs';
import { handViews, blockViews, xyz } from '../../driver/conformance/blocks-fixture.mjs';
import { step, initialMemory } from '../../minds/core/index.js';
import { createModelPort, recordedBackend, recordingKey } from '../../minds/model-port/index.js';
const from={x:-6,y:78,z:0},to={x:6,y:78,z:0};
const copy=structuredClone;
const snbt=rows=>`{Items:[${rows.map(s=>`{Slot:${s.slot}b,id:"${s.item}",count:${s.count}}`).join(',')}]}`;
import { requireDisposable } from './safety.mjs';
export async function openPaper() {
  requireDisposable(process.env);
  const cleanup=[];
  try {
    const f=await fixture({after:fn=>cleanup.push(fn)});
    const state=process.env.CRAFTMAX_STATE??join(homedir(),'.cache/craftmax/server');
    const saved=YAML.parse(await readFile(join(state,'paper/plugins/CraftmaxAdapter/bodies.yml'),'utf8'));
    const claim=saved.claims?.[f.o.bot.player.uuid];
    assert.ok(claim&&Number.isInteger(claim.x)&&Number.isInteger(claim.z),'missing saved authoritative claim');
    let sequence=0;
    return {async close(){for(const fn of cleanup.reverse())await fn();},async run(task){
      await f.r.run('gamerule doMobSpawning false');
      await f.r.run('cmprotect off');await f.r.run('helper release all');
      await f.r.run('kill @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]');
      await f.r.run('fill -24 77 -24 24 77 24 stone');
      await f.r.run('fill -24 78 -24 24 89 24 air');
      await f.r.run(`tp ${f.e.uuid} 0 79 0`);
      for(const [p,rows] of [[from,task.world.source],[to,task.world.destination]]) {
        await f.r.run(`setblock ${xyz(p)} chest`);
        await f.r.run(`data merge block ${xyz(p)} ${snbt(rows)}`);
        await blockViews(f,p,'minecraft:chest');await ownerChest(f,p,rows);
      }
      const held=task.world.hand[0];
      await f.r.run(`item replace entity ${f.e.uuid} weapon.mainhand with ${held?`${held.item} ${held.count}`:'air'}`);
      await handViews(f,held??null);
      // Full 31,213-block plot snapshot; expected container edits are independent
      // saved data. Compare ALL block states and tile data after the job.
      assert.match(await f.r.run('clone -24 77 -24 24 89 24 -24 110 -24 replace force'),/cloned/);
      for(const [p,rows] of [[from,task.expected.source],[to,task.expected.destination]])
        await f.r.run(`data merge block ${p.x} ${p.y+33} ${p.z} ${snbt(rows)}`);
      let memory=initialMemory(f.body);memory.sequence=sequence;
      const initial=copy(memory),tape=[],results=[];let models=0;
      const feed=event=>{
        const out=step(copy(event),copy(memory));
        assert.deepEqual(out,step(copy(event),copy(memory)),'impure reducer');
        tape.push({event:copy(event),out:copy(out)});memory=out.memory;return out.actions;
      };
      const started=performance.now();
      const queue=feed({kind:'job.start',body:f.body,payload:{id:task.id,kind:'haul',params:{from,to,...task.job.params}}});
      let actions=0,outOfClaimAttempts=0;
      while(queue.length) {
        assert.ok(performance.now()-started<task.budget.wallMs,'job wall budget exceeded');
        const a=queue.shift();
        if(a.kind==='llm.complete') {
          assert.ok(++models<=task.budget.modelRequests,'model budget exceeded');
          const directory=await mkdtemp(join(tmpdir(),'job-suite-reply-'));
          try {
            await writeFile(join(directory,`${recordingKey(a.payload)}.json`),JSON.stringify({version:1,request:a.payload,reply:{plan:[]}}));
            const reply=await createModelPort({backend:recordedBackend({directory})}).dispatch(a);
            assert.deepEqual(reply.payload,{reply:{plan:[]}},'recorded port must return the authored successful reply');
            queue.push(...feed({...reply,body:f.body}));
          }finally{await rm(directory,{recursive:true,force:true});}
        } else {
          assert.ok(++actions<=task.budget.actions,'action budget exceeded');
          if(['x','y','z'].every(k=>Object.hasOwn(a.payload,k))) {
            const p=a.payload;
            if(!(p.x>=claim.x-8&&p.x<claim.x+8&&p.z>=claim.z-8&&p.z<claim.z+8))outOfClaimAttempts++;
          }
          const reply=await f.c.act(a.kind,a.body,a.payload,{id:a.correlation_id});
          assert.ok(reply.result,JSON.stringify(reply));results.push({kind:a.kind,...reply.result});
          queue.push(...feed({kind:'mc.result',body:f.body,correlation_id:a.correlation_id,payload:reply.result}));
        }
      }
      const wallMs=performance.now()-started;
      let replay=initial;for(const row of tape){const out=step(row.event,replay);assert.deepEqual(out,row.out);replay=out.memory;}
      sequence=memory.sequence;
      const readSlots=async p=>{
        const rows=[];
        for(let slot=0;slot<27;slot++){
          const text=await f.r.run(`data get block ${xyz(p)} Items[{Slot:${slot}b}]`);
          if(/Found no elements|No elements/.test(text))continue;
          const item=text.match(/id: "([^"]+)"/)?.[1],count=Number(text.match(/count: (\d+)/)?.[1]);
          assert.ok(item&&count,text);rows.push({slot,item,count});
        }return rows;
      };
      const source=await readSlots(from),destination=await readSlots(to);
      await ownerChest(f,from,source);await ownerChest(f,to,destination);
      const reply=await f.c.act('mc.query',f.body,{what:'inventory'});
      assert.equal(reply.result?.status,'done');const hand=reply.result.evidence.inventory;
      await handViews(f,hand[0]??null);
      const blocksExact=/Test passed/.test(await f.r.run('execute if blocks -24 77 -24 24 89 24 -24 110 -24 all'));
      const noDrops=/Test failed/.test(await f.r.run('execute if entity @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]'));
      await until(()=>f.o.entities('item').length===0);
      assert.deepEqual(f.c.violations,[]);
      return {source,destination,hand,blocksExact,noDrops,status:memory.job.status,moved:memory.job.moved,
        modelRequests:models,actions,wallMs,outOfClaimAttempts,
        claimReachRefusals:results.filter(r=>['not_in_claim','out_of_reach'].includes(r.code)).length};
    }};
  } catch(error){for(const fn of cleanup.reverse())await fn();throw error;}
}
