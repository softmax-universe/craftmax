// Required integrated safety controls: real preview/owner bridge and native acts.
import test from 'node:test';
import assert from 'node:assert/strict';
import {paperFixture,until,chat,act,preview,scan,stock} from './paper-fixture.mjs';
import {journal,observe,pages} from './paper-evidence.mjs';
import {assertWorld,assertConservation} from './rubric.mjs';
const block='minecraft:oak_planks';
const cells=Array.from({length:4},(_,x)=>({x,y:78,z:0,block}));
async function supply(f,n){
 f.save('fixture-stock-add-or-replace',{item:block,count:n});
 await f.rcon.run('setblock -6 78 7 chest');
 await f.rcon.run(`data merge block -6 78 7 {Items:${n?`[{Slot:0b,id:"${block}",count:${n}}]`:'[]'}}`);
}
async function approve(f,placements=cells,revision='safety'){
 const p=await preview(f,{op:'show',source:f.source,revision,placements});
 await chat(f,`/helper preview ${p.id} confirm`,'confirmed');
 const grant=await preview(f,{op:'status'});assert.equal(grant.state,'confirmed');return {p,grant,placements,revision};
}
const start=(f,a)=>f.jobs.start({body:f.body,source:f.source,design:{revision:a.revision,origin:{x:0,y:0,z:0},cells:a.placements},approval:a.grant.approval,deadline_s:120});
async function settle(f,j){return until(()=>{const s=f.jobs.status({body:f.body,job_id:j.job_id});f.save('progress',s);return !f.jobs.active(f.body)&&s;},undefined,150000);}
async function fixture(t,name){const f=await paperFixture(t);observe(f,journal(name));t.after(()=>f.save('receipts',f.receipts));return f;}
async function unchanged(f,before,inventory){assertWorld(before,await scan(f),[]);assert.deepEqual((await stock(f)).totals,inventory.totals);}

test('CB-7 safety: same-job restock then fresh approved repeat places zero',{timeout:300000},async t=>{
 const f=await fixture(t,'safety-restock');await supply(f,0);
 const before=await scan(f),empty=await stock(f),a=await approve(f),j=await start(f,a);
 await until(()=>f.jobs.status({body:f.body,job_id:j.job_id}).status==='waiting-material',undefined,60000);
 f.save('waiting-pages',pages(f,j));await unchanged(f,before,empty);
 // Stock arrival only: no new chat, preview, approval or start.
 await supply(f,4);const done=await settle(f,j);assert.equal(done.job_id,j.job_id);assert.equal(done.done,true);assert.equal(done.placed,4);pages(f,j);
 const after=await scan(f);assertWorld(before,after,cells);const final=await stock(f);
 assertConservation({[block]:4},final.totals,{[block]:4});
 const repeat=await approve(f,cells,'repeat'),at=f.receipts.length,r=await start(f,repeat),out=await settle(f,r);
 assert.equal(out.done,true);assert.equal(out.placed,0);assert.equal(out.skipped,4);
 assert.ok(pages(f,r).every(c=>c.outcome==='observed-already-correct'));
 assert.equal(f.receipts.slice(at).filter(r=>r.result?.code==='placed').length,0);
 await unchanged(f,after,final);
});

test('CB-7 safety: refusal, resize, reach, Stop and claim controls',{timeout:480000},async t=>{
 const f=await fixture(t,'safety-controls');
 for(const scenario of ['conflict','unsupported','resize','reach','stop','claim'])await t.test(scenario,async()=>{
  f.save('scenario',scenario);
  // Explicit fixture disposal between controls; never part of a running job.
  await f.rcon.run('fill -5 78 -5 5 86 5 air');
  await until(()=>cells.every(c=>f.owner.bot.blockAt(new f.owner.bot.entity.position.constructor(c.x,c.y,c.z))?.name==='air'));
  const entity=f.owner.entities('allay')[0];assert.ok(entity);
  await f.rcon.run(`item replace entity ${entity.uuid} weapon.mainhand with minecraft:air`);
  await supply(f,4);
  const before=await scan(f),inventory=await stock(f);
  if(scenario==='unsupported'){
   const floating=cells.map(c=>({...c,y:82}));const p=await preview(f,{op:'show',source:f.source,revision:'floating',placements:floating});
   await chat(f,`/helper preview ${p.id} confirm`,'unsupported draft');
   assert.equal((await preview(f,{op:'status'})).approval,undefined);
   await assert.rejects(()=>f.jobs.start({body:f.body,source:f.source,placements:floating,approval:'absent'}),/approval/);
   await preview(f,{op:'cancel'});await unchanged(f,before,inventory);return;
  }
  const a=await approve(f);
  if(scenario==='resize'){
   await chat(f,`/helper preview ${a.p.id} scale 2`,'Ghost draft');
   const resized=await preview(f,{op:'status'});assert.notEqual(resized.id,a.p.id);assert.equal(resized.state,'draft');
   await chat(f,`/helper preview ${a.p.id} confirm`,'stale or foreign preview');
   assert.equal((await preview(f,{op:'status'})).approval,undefined);
   await assert.rejects(()=>start(f,a),/approval|authority/);
   await preview(f,{op:'cancel'});await unchanged(f,before,inventory);return;
  }
  const original=f.connector.act.bind(f.connector);let triggered=false;
  // Perturb the real world at native placement admission; never replace receipts.
  f.connector.act=async(op,...args)=>{
   if(op==='mc.place'&&!triggered&&['reach','claim'].includes(scenario)){
    triggered=true;
    if(scenario==='reach')await f.rcon.run(`tp ${entity.uuid} -9 84 -9`);
    else {await f.rcon.run('tp Owner 40 78 40');await until(()=>f.owner.bot.entity.position.x>39);await chat(f,'/helper claim','claimed');}
   }
   const result=await original(op,...args);
   if(scenario==='conflict'&&op==='mc.preview'&&args[1]?.op==='consume'&&result.result?.status==='done'){
    await f.rcon.run('setblock 0 78 0 glass');
    before.find(c=>c.x===0&&c.y===78&&c.z===0).block='minecraft:glass';
    f.save('fixture-conflict-after-consume',{x:0,y:78,z:0,block:'minecraft:glass'});
   }
   if(op==='mc.place'&&!triggered&&scenario==='stop'&&result.result?.code==='placed'){
    triggered=true;const stopped=await f.jobs.stop(f.body);assert.equal(stopped.result.code,'stopped');f.save('stop-receipt',stopped);
   }
   return result;
  };
  try{
   const j=await start(f,a);
   if(scenario==='claim'){
    const revoked=await until(()=>{const s=f.jobs.status({body:f.body,job_id:j.job_id});return ['authority_revoked','cleanup_failed','needs-help'].includes(s.status)&&s;},undefined,60000);
    f.save('revoked-before-cleanup',revoked);assert.equal(revoked.done,false);
    assert.equal((await f.jobs.stop(f.body)).result.code,'stopped');
   }
   const done=await settle(f,j),outcomes=pages(f,j);assert.equal(done.done,false);
   if(scenario==='conflict'){assert.equal(done.placed,0);assert.ok(outcomes.some(c=>c.receipt?.reason==='occupied_destination'));}
   if(scenario==='reach'){assert.equal(triggered,true);assert.ok(f.receipts.some(r=>r.result?.code==='out_of_reach'));assert.equal(done.placed,0);}
   if(scenario==='claim'){assert.equal(triggered,true);assert.equal(done.placed,0);}
   if(scenario==='stop')assert.equal(triggered,true);
   if(scenario==='claim'){
    await f.rcon.run('tp Owner 0 78 0');await until(()=>f.owner.bot.entity.position.x<1);await chat(f,'/helper claim','claimed');
    await f.rcon.run('tp Owner 6.5 78 6.5');
   }
   const after=await scan(f),placed=after.filter(c=>c.block===block&&before.some(b=>b.x===c.x&&b.y===c.y&&b.z===c.z&&b.block!==block));
   assert.ok(placed.every(p=>cells.some(c=>c.x===p.x&&c.y===p.y&&c.z===p.z)));
   assertWorld(before,after,placed);
   if(scenario!=='stop')assert.equal(placed.length,0);else assert.equal(placed.length,1);
   const at=f.receipts.filter(r=>r.result?.code==='placed').length;
   await new Promise(r=>setTimeout(r,1500));assert.equal(f.receipts.filter(r=>r.result?.code==='placed').length,at);
   assertWorld(after,await scan(f),[]);
   const final=await stock(f);assertConservation(inventory.totals,final.totals,placed.length?{[block]:placed.length}:{});
  }finally{f.connector.act=original;}
 });
});
