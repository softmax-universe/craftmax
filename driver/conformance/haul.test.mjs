// Actual pure mind against Paper. RCON only arranges/asserts the disposable world.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ownerChest } from './haul-owner-fixture.mjs';
import { fixture, until } from './fixture.mjs';
import { xyz, blockViews, handViews, setHand } from './blocks-fixture.mjs';
import { step, initialMemory } from '../../minds/core/index.js';
import { createModelPort, recordedBackend, recordingKey } from '../../minds/model-port/index.js';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const from={x:-6,y:78,z:0}, to={x:6,y:78,z:0};
const dirt='minecraft:dirt', stone='minecraft:stone';
const clone=v=>JSON.parse(JSON.stringify(v));
async function chest(f,p,items) {
  await f.r.run(`setblock ${xyz(p)} air`);
  await f.r.run(`setblock ${xyz(p)} chest`);
  await f.r.run(`data merge block ${xyz(p)} {Items:[${items.map((s,i)=>`{Slot:${i}b,id:"${s.item}",count:${s.count}}`).join(',')}]}`);
  await blockViews(f,p,'minecraft:chest');
}
async function slots(f,p) {
  if(!/Test passed/.test(await f.r.run(`execute if block ${xyz(p)} chest`))) return [];
  const out=[];
  // A single long SNBT response truncates: read each actual slot separately.
  for(let i=0;i<27;i++) {
    const s=await f.r.run(`data get block ${xyz(p)} Items[{Slot:${i}b}]`);
    if(/Found no elements|No elements/.test(s)) continue;
    const item=s.match(/id: "([^"]+)"/)?.[1], count=Number(s.match(/count: (\d+)/)?.[1]);
    assert.ok(item&&count,s); out.push({slot:i,item,count});
  }
  return out;
}
function totals(...lists) {
  const out={}; for(const s of lists.flat()) out[s.item]=(out[s.item]??0)+s.count; return out;
}
async function hand(f) {
  const r=await f.c.act('mc.query',f.body,{what:'inventory'});
  assert.equal(r.result.status,'done');
  const h=r.result.evidence.inventory;
  await handViews(f,h[0]??null);
  return h;
}
async function views(f,world) {
  const a=await slots(f,from),b=await slots(f,to),h=await hand(f);
  if(world.sourceExists!==false) await ownerChest(f,from,a);
  if(world.destExists!==false) await ownerChest(f,to,b);
  const drops=await f.r.run('execute if entity @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]');
  assert.match(drops,/Test failed/,'no dropped items may hide outside container/hand accounting');
  await until(()=>f.o.entities('item').length===0);
  assert.deepEqual(f.c.violations,[]);
  return totals(a,b,h);
}
async function drive(f,{id='haul',params={from,to},before=async()=>{}}={}) {
  let memory=initialMemory(f.body),models=0;
  memory.sequence=f.haulSequence??0;
  const initial=clone(memory);
  const tape=[],results=[];
  const feed=event=>{
    const input=clone(memory), first=step(clone(event),input),second=step(clone(event),clone(memory));
    assert.deepEqual(first,second,'pure mind differs on identical inputs');
    tape.push({event:clone(event),output:clone(first)}); memory=first.memory; return first.actions;
  };
  const queue=feed({kind:'job.start',body:f.body,payload:{id,kind:'haul',params}});
  for(let n=0;queue.length;n++) {
    assert.ok(n<1000,'bounded haul'); const a=queue.shift();
    await before(a,memory);
    if(a.kind==='llm.complete') {
      models++;
      // Authored empty-plan recording, keyed to this real body's failure. No live model.
      const directory=await mkdtemp(join(tmpdir(),'haul-reply-'));
      try {
        await writeFile(join(directory,`${recordingKey(a.payload)}.json`),JSON.stringify({version:1,request:a.payload,reply:{plan:[]}}));
        const reply=await createModelPort({backend:recordedBackend({directory})}).dispatch(a);
        assert.deepEqual(reply.payload,{reply:{plan:[]}});
        queue.push(...feed({...reply,body:f.body}));
      } finally {await rm(directory,{recursive:true,force:true});}
    } else {
      const response=await f.c.act(a.kind,a.body,a.payload,{id:a.correlation_id});
      assert.ok(response.result,JSON.stringify(response)); results.push({kind:a.kind,...response.result});
      queue.push(...feed({kind:'mc.result',body:f.body,correlation_id:a.correlation_id,payload:response.result}));
    }
  }
  // Every real receipt replays byte-for-byte through the same public reducer.
  let replay=initial;
  for(const row of tape) {const out=step(row.event,replay);assert.deepEqual(out,row.output);replay=out.memory;}
  f.haulSequence=memory.sequence;
  return {memory,results,models,recording:{version:1,initial,rows:tape,results}};
}
async function setup(t) {
  const f=await fixture(t);
  await f.r.run('gamerule doMobSpawning false');
  await f.r.run('kill @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]');
  for(const op of ['mc.goto','mc.take','mc.store','mc.view_container','mc.query','mc.stop','mc.reply']) assert.ok(f.data.capabilities.ops.includes(op));
  return f;
}
const selected=process.env.CRAFTMAX_HAUL_ONLY;
if(!selected||selected==='haul') test('T-JOB-haul: ten mixed stacks, twelve blocks apart, three real views; zero claim/reach refusals',{timeout:240000},async t=>{
  const f=await setup(t);
  const items=Array.from({length:10},(_,i)=>({item:i%2?stone:dirt,count:64}));
  await chest(f,from,items);await chest(f,to,[]);
  const before=await views(f,{});
  const out=await drive(f);
  assert.equal(out.memory.job.status,'done',JSON.stringify(out.memory.job));
  assert.equal(out.memory.job.moved,640); assert.equal(out.memory.job.total,640); assert.equal(out.models,0);
  assert.deepEqual(await slots(f,from),[]); assert.deepEqual(await hand(f),[]);
  assert.deepEqual(await views(f,{}),before);
  const destination=await slots(f,to);assert.deepEqual(totals(destination),before);
  assert.equal(out.results.filter(r=>['not_in_claim','out_of_reach'].includes(r.code)).length,0);
  assert.equal(out.results.filter(r=>r.status!=='done').length,0);
  // Publish only after all three world views and refusal checks passed.
  if(process.env.CRAFTMAX_HAUL_TAPE) await writeFile(process.env.CRAFTMAX_HAUL_TAPE,
    JSON.stringify(out.recording,null,2)+'\n',{flag:'wx',mode:0o600});
  t.diagnostic('640/640 delivered; 10 mixed stacks; chest separation=12; claim/reach rejections=0; wire/owner/RCON agree');
});
if(!selected||selected==='conservation') test('T-JOB-conservation: fifty seeded real Paper haul jobs with injected faults conserve per-item totals',{timeout:900000},async t=>{
  let f;let seed=0x50c0ffee;
  t.after(async()=>{if(f){await f.r.run('cmprotect off');await f.r.run('helper release all');}});
  f=await setup(t);
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed;};
  const modes=['clean','deny','missing','full','partial','held','empty','kill','replace','short-count'];
  const seen={};let escalations=0;
  for(let i=0;i<50;i++) {
    const mode=modes[i%modes.length];seen[mode]=(seen[mode]??0)+1;
    await f.r.run('cmprotect off'); await f.r.run('helper release all');
    await f.r.run(`item replace entity ${f.e.uuid} weapon.mainhand with air`);
    const source=mode==='empty'?[]:Array.from({length:1+random()%3},()=>({item:random()%2?dirt:stone,count:1+random()%64}));
    const destination=['full','partial'].includes(mode)?Array.from({length:27},(_,n)=>({item:n===0&&mode==='partial'?source[0].item:'minecraft:cobblestone',count:n===0&&mode==='partial'?63:64})):[];
    await chest(f,from,source);await chest(f,to,destination);
    if(mode==='held') await setHand(f,'minecraft:oak_log',3);
    const world={},before=await views(f,world);let injected=false;
    const out=await drive(f,{id:`fault-${i}`,params:{from,to,...(mode==='short-count'?{count:1+random()%16}:{})},before:async a=>{
      if(injected||a.kind!=='mc.store')return;
      injected=true;
      if(mode==='deny')assert.match(await f.r.run('cmprotect click-deny'),/protection mode=click-deny/);
      if(mode==='replace')assert.match(await f.r.run('cmprotect open-replace'),/protection mode=open-replace/);
      if(mode==='missing'){await f.r.run(`setblock ${xyz(to)} air`);world.destExists=false;}
      if(mode==='kill')await f.r.run('helper kill all');
    }});
    await f.r.run('cmprotect off');await f.r.run('helper release all');
    assert.deepEqual(await views(f,world),before,`job ${i} mode ${mode}`);
    const stored=(await slots(f,to)).reduce((n,s)=>n+s.count,0)-destination.reduce((n,s)=>n+s.count,0);
    assert.equal(out.memory.job.moved,stored,`actual destination delta vs progress, mode ${mode}`);
    assert.ok(['done','needs-help'].includes(out.memory.job.status),JSON.stringify(out.memory.job));
    if(['deny','missing','full','partial','held','kill'].includes(mode)) {
      assert.equal(out.memory.job.status,'needs-help',`mode ${mode}`);assert.equal(out.models,1);escalations++;
    } else {assert.equal(out.memory.job.status,'done',`mode ${mode}`);assert.equal(out.models,0);}
    t.diagnostic(`job=${i} mode=${mode} status=${out.memory.job.status} moved=${out.memory.job.moved} conserved=true`);
  }
  assert.deepEqual(Object.values(seen),Array(10).fill(5));
  t.diagnostic(`50/50 real jobs conserved; seed=0x50c0ffee; modes=${JSON.stringify(seen)}; single recorded escalations=${escalations}`);
});
