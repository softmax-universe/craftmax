// Optional owned disposable Paper host. Acquire ONE evals/jobs fixture/lease.
import assert from 'node:assert/strict';
import {acquireDisposableLease} from '../jobs/safety.mjs';
import {BLOCK,SUPPLY,STORAGE,CELLS} from './run.mjs';
const xyz=p=>`${p.x} ${p.y} ${p.z}`;

export async function openPaperHost() {
  const release=acquireDisposableLease(process.env); // before import, connect or mutation
  const cleanup=[];
  const close=async()=>{
    const errors=[];
    for(const fn of cleanup.reverse()) try {await fn();} catch(e) {errors.push(e);}
    try {release();} catch(e) {errors.push(e);}
    if(errors.length) throw new AggregateError(errors,'Paper fixture cleanup failed');
  };
  try {
    const {fixture}=await import('../../driver/conformance/fixture.mjs');
    const {blockViews,handViews}=await import('../../driver/conformance/blocks-fixture.mjs');
    const {ownerChest}=await import('../../driver/conformance/haul-owner-fixture.mjs');
    const f=await fixture({after:fn=>cleanup.push(fn)});
    await f.r.run('gamerule doMobSpawning false');
    await f.r.run('kill @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]');
    // Initial arrangement only. No chest replacement, inventory rewrite, helper
    // respawn, kill sweep, or plot normalization is allowed between episodes.
    for(const [p,count] of [[SUPPLY,20],[STORAGE,0]]) {
      await f.r.run(`setblock ${xyz(p)} chest`);
      await f.r.run(`data merge block ${xyz(p)} {Items:[${count?`{Slot:0b,id:"${BLOCK}",count:${count}}`:''}]}`);
      await blockViews(f,p,'minecraft:chest');
    }
    const slots=async p=>{
      const rows=[];
      for(let slot=0;slot<27;slot++) {
        const text=await f.r.run(`data get block ${xyz(p)} Items[{Slot:${slot}b}]`);
        if(/Found no elements|No elements/.test(text)) continue;
        const item=text.match(/id: "([^"]+)"/)?.[1],count=Number(text.match(/count: (\d+)/)?.[1]);
        assert.ok(item&&count,text);rows.push({slot,item,count});
      }
      await ownerChest(f,p,rows);
      assert.ok(rows.every(s=>s.item===BLOCK),'foreign material in retained inventory');
      return rows.reduce((n,s)=>n+s.count,0);
    };
    const entities=async()=>{
      const text=await f.r.run('execute as @e[type=!player,x=-24,y=77,z=-24,dx=48,dy=16,dz=48] run data get entity @s UUID');
      return [...text.matchAll(/\[I;\s*(-?\d+),\s*(-?\d+),\s*(-?\d+),\s*(-?\d+)\]/g)].map(m=>m.slice(1).join(',')).sort();
    };
    const baseline=await entities();assert.ok(baseline.length,'must observe helper UUID before sequence');
    return {
      body:f.body,scope:'owned-disposable-Paper; deterministic reducers; no live models',
      async act(a) {
        const r=await f.c.act(a.kind,a.body,a.payload,{id:a.correlation_id,deadline_s:10});
        assert.ok(r.result,JSON.stringify(r));return r.result;
      },
      async damage() {
        await blockViews(f,CELLS[1],BLOCK);
        assert.match(await f.r.run(`setblock ${xyz(CELLS[1])} air`),/changed/);
        await blockViews(f,CELLS[1],'minecraft:air');
      },
      async observe() {
        const supply=await slots(SUPPLY),storage=await slots(STORAGE);
        const q=await f.c.act('mc.query',f.body,{what:'inventory'});
        assert.equal(q.result?.status,'done');const hand=q.result.evidence.inventory;
        await handViews(f,hand[0]??null);
        const cells=[];
        for(const p of CELLS) {
          const isBlock=/Test passed/.test(await f.r.run(`execute if block ${xyz(p)} ${BLOCK}`));
          const block=isBlock?BLOCK:'minecraft:air';
          // Foreign material is failure, never projected to air.
          await blockViews(f,p,block);cells.push(block);
        }
        const live=await entities();
        assert.ok(baseline.every(id=>live.includes(id)),'persistent helper entity disappeared');
        assert.deepEqual(f.c.violations,[]);
        return {supply,storage,hand,cells,orphanedEntities:live.filter(id=>!baseline.includes(id))};
      },
      close,
    };
  } catch(error) {
    try {await close();} catch(cleanupError) {throw new AggregateError([error,cleanupError],'Paper acquisition and cleanup failed');}
    throw error;
  }
}
