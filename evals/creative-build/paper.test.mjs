// Explicit owned Paper gate, never skipped. No provider/live-model selection.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {CASES,artifactFor,requestFor} from './cases.mjs';
import {gradeGeometry,assertWorld,assertConservation} from './rubric.mjs';
import {recordedVisual} from './visual.mjs';
import {critiqueDesign,recordedCritiquePort} from '../../minds/design/critique.js';
import {paperFixture,until,chat,act,preview,scan,stock} from './paper-fixture.mjs';
const origin={x:-4,y:78,z:-4};
const totals=cells=>{const out={};for(const c of cells)out[c.block]=(out[c.block]??0)+1;return out;};
async function populate(f,materials){
 const items=[];for(const [item,total] of Object.entries(materials)){let left=total;while(left){const count=Math.min(64,left);items.push(`{Slot:${items.length}b,id:"${item}",count:${count}}`);left-=count;}}
 assert.ok(items.length<=27);await f.rcon.run('setblock -6 78 7 chest');await f.rcon.run(`data merge block -6 78 7 {Items:[${items.join(',')}]}`);
}
async function approve(f,artifact,placements){
 const p=await preview(f,{op:'show',source:f.source,revision:artifact.revision,placements});
 await until(()=>f.owner.entities('block_display').length===placements.length);
 await chat(f,`/helper preview ${p.id} confirm`,'confirmed');return preview(f,{op:'status'});
}
async function settle(f,job){return until(()=>{const s=f.jobs.status({body:f.body,job_id:job.job_id});return !f.jobs.active(f.body)&&s;},undefined,180000);}
function evidence(f,job){
 const cells=[];let cursor=0;
 do{const p=f.jobs.status({body:f.body,job_id:job.job_id,cursor});cells.push(...p.cells);cursor=p.next_cursor;}while(cursor!==null&&cursor!==undefined);
 return cells;
}
for(const id of CASES)test(`CB-7 owned Paper: ${id} request -> critique -> ghost -> owner -> survival world`,{timeout:420000},async t=>{
 const f=await paperFixture(t),report={case:id,provenance:'authored recorded replies on owned survival Paper; not live-model or launch evidence'};
 const out=process.env.CRAFTMAX_CB7_OUT;
 try{
  const request=requestFor(id);f.owner.bot.chat(request);await until(()=>f.heard.includes(request));
  const initial=artifactFor(id);
  const draft=await critiqueDesign({artifact:initial,request,port:recordedCritiquePort(new URL('./recordings/',import.meta.url))});
  assert.equal(draft.reason,'reviewed');assert.equal(draft.buildReady,false);report.critique=draft.history;
  const a=draft.artifact;report.geometry=gradeGeometry(id,a.cells);const visual=recordedVisual(request,a.cells);
  assert.equal(visual.judgment.pass,true);report.designBinding=visual.binding;
  const placements=a.cells.map(({x,y,z,block})=>({x:x+origin.x,y:y+origin.y,z:z+origin.z,block}));
  await populate(f,a.materials);const before=await scan(f),stockBefore=await stock(f);report.stockBefore=stockBefore;
  const p=await preview(f,{op:'show',source:f.source,revision:a.revision,placements});
  await until(()=>f.owner.entities('block_display').length===placements.length);
  // Ghost is not a terrain build and cannot consume survival stock.
  assertWorld(before,await scan(f),[]);assert.deepEqual(await stock(f),stockBefore);
  await chat(f,`/helper preview ${p.id} confirm`,'confirmed');const grant=await preview(f,{op:'status'});report.grant=grant;assert.equal(grant.state,'confirmed',JSON.stringify(grant));assert.equal(typeof grant.approval,'string');
  const job=await f.jobs.start({body:f.body,source:f.source,design:{revision:a.revision,origin,cells:a.cells},approval:grant.approval,deadline_s:300});
  const done=await settle(f,job);report.done=done;assert.equal(done.done,true,JSON.stringify(done));
  const cells=evidence(f,job);assert.equal(cells.length,a.cells.length);assert.equal(done.placed,a.cells.length);
  for(const c of cells){assert.equal(c.receipt?.op,'mc.place');assert.equal(c.receipt.code,'placed');assert.ok(f.receipts.some(r=>r.id===c.receipt.id&&r.result?.code==='placed'));}
  await until(()=>f.owner.entities('block_display').length===0);
  const after=await scan(f);assertWorld(before,after,placements);report.world={cells:after.length,approved:placements.length,pass:true};
  const final=after.filter(c=>placements.some(p=>p.x===c.x&&p.y===c.y&&p.z===c.z)).map(c=>({...c,x:c.x-origin.x,y:c.y-origin.y,z:c.z-origin.z}));
  report.finalGeometry=gradeGeometry(id,final);const worldVisual=recordedVisual(request,final);
  assert.deepEqual(worldVisual.binding,visual.binding);assert.equal(worldVisual.judgment.pass,true);report.worldBinding=worldVisual.binding;
  if(out){mkdirSync(out,{recursive:true});for(let i=0;i<4;i++){writeFileSync(join(out,`${id}-design-${i}.png`),visual.frames[i].png);writeFileSync(join(out,`${id}-world-${i}.png`),worldVisual.frames[i].png);}}
  const stockAfter=await stock(f);report.stockAfter=stockAfter;assert.deepEqual(stockAfter.inventory,[]);assertConservation(stockBefore.totals,stockAfter.totals,totals(final));
  // Retained source extras must fail the independent conservation gate.
  const item=Object.keys(a.materials)[0];await f.rcon.run(`item replace block -6 78 7 container.0 with ${item} 1`);
  const extra=await stock(f);assert.throws(()=>assertConservation(stockBefore.totals,extra.totals,totals(final)),/survival conservation/);
  await f.rcon.run('item replace block -6 78 7 container.0 with minecraft:air');
  // Fresh owner approval of the same exact revision: correct cells are skipped.
  const repeatGrant=await approve(f,a,placements),repeat=await f.jobs.start({body:f.body,source:f.source,design:{revision:a.revision,origin,cells:a.cells},approval:repeatGrant.approval});
  const repeated=await settle(f,repeat);report.repeat=repeated;assert.equal(repeated.done,true);assert.equal(repeated.placed,0);assert.equal(repeated.skipped,a.cells.length);
  assertWorld(before,await scan(f),placements);assert.deepEqual((await stock(f)).totals,stockAfter.totals);
 }finally{
  report.receipts=f.receipts;
  if(out){mkdirSync(out,{recursive:true});writeFileSync(join(out,`${id}.json`),JSON.stringify(report,null,2)+'\n');}
 }
});
