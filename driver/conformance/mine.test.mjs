// T-JOB-mine: public deterministic core, real Paper, wire + owner + RCON.
// Run with the env from an isolated demo/server.sh instance; no model backend.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handViews } from './blocks-fixture.mjs';
import {
  mineSetup, driveMine, cells, inside, dirt, dropsTo, chestSlots, noDrops,
  shellSnapshot, assertShell, assertCells,
} from './mine-fixture.mjs';
const box={min:{x:0,y:78,z:0},max:{x:4,y:80,z:4}};
const selected=process.env.CRAFTMAX_MINE_ONLY;
const replies=out=>out.actions.filter(a=>a.kind==='mc.reply').map(a=>a.payload.text);
async function delivered(f,out,expected) {
  const slots=await chestSlots(f);
  assert.ok(slots.every(s=>s.item===dirt),'destination contains unexpected items');
  assert.equal(slots.reduce((n,s)=>n+s.count,0),expected,'RCON + owner chest total');
  assert.equal(out.results.filter(r=>r.action.kind==='mc.store').reduce((n,r)=>n+r.evidence.count,0),expected,'wire store receipts');
  assert.equal(out.held,0);await handViews(f,null);await noDrops(f);
}
if(!selected||selected==='box') test('T-JOB-mine: all 75 dirt cells cleared, entire surrounding shell unchanged, all drops delivered',{timeout:300000},async t=>{
  const f=await mineSetup(t,box),shell=await shellSnapshot(f,box);
  const out=await driveMine(f,{box,id:'mine-75'});
  assert.equal(out.memory.job?.status,'done',JSON.stringify(out.memory.job));
  assert.equal(out.remaining.size,0);
  assert.equal(out.actions.filter(a=>a.kind==='mc.dig').length,75);
  await assertCells(f,cells(box),'minecraft:air');await assertShell(f,shell);
  await delivered(f,out,75);
  assert.deepEqual(out.results.filter(r=>r.action.kind==='mc.store').map(r=>r.evidence.count),[64,11],'full hand and completion must both deposit');
  assert.ok(replies(out).length>0);
  t.diagnostic(`75/75 real digs; full-hand deposits=64+11; shell cells=${shell.owner.length}; every dig fresh-scanned; no world drops, models or claim/reach refusals`);
});
if(!selected||selected==='lava') test('T-JOB-mine-lava: owner question precedes any adjacent dig; hazardous neighbor remains intact',{timeout:300000},async t=>{
  const lava={x:5,y:80,z:2};
  const f=await mineSetup(t,box,{lava}),shell=await shellSnapshot(f,box);
  let questionSeen=false;
  const adjacent=p=>Math.abs(p.x-lava.x)+Math.abs(p.y-lava.y)+Math.abs(p.z-lava.z)===1;
  const out=await driveMine(f,{box,id:'mine-lava',before:async (a,{memory,results})=>{
    if(a.kind==='mc.reply'&&/\?/.test(a.payload.text)&&/lava/i.test(a.payload.text)) questionSeen=true;
    if(a.kind==='mc.dig'&&adjacent(a.payload)) {
      if(!questionSeen) t.diagnostic(JSON.stringify({target:a.payload,pos:memory.job.pos,query:results.filter(r=>r.action.kind==='mc.query').at(-1).evidence.blocks.filter(b=>/lava|glass/.test(b.block)),state:memory.observation.scan.filter(b=>/lava|glass/.test(b.block))}));
      assert.ok(questionSeen,'adjacent dig was attempted before asking owner');
    }
  }});
  assert.equal(out.memory.job?.status,'needs-help',JSON.stringify(out.memory.job));
  assert.ok(questionSeen,`expected a fixed lava question: ${JSON.stringify(replies(out))}`);
  assert.ok(out.actions.some(a=>a.kind==='mc.stop'),'hazard must stop the body');
  assert.equal(out.actions.filter(a=>a.kind==='mc.dig'&&adjacent(a.payload)).length,0,'no owner authorization was supplied, so adjacent dirt must never be dug');
  await assertCells(f,cells(box).filter(adjacent),dirt);await assertShell(f,shell);
  await noDrops(f);
  const actualDigs=out.actions.filter(a=>a.kind==='mc.dig').length;
  const slots=await chestSlots(f);
  assert.equal(slots.reduce((n,s)=>n+s.count,0)+out.held,actualDigs,'all pre-hazard drops accounted for');
  await handViews(f,out.held?{item:dirt,count:out.held}:null);
  t.diagnostic(`lava question=${JSON.stringify(replies(out))}; adjacent digs=0; shell cells=${shell.owner.length}; pre-hazard digs=${actualDigs}; no models`);
});
if(!selected||selected==='claim') test('T-JOB-mine-claim: real claim-edge box clipped before mutations and owner told',{timeout:240000},async t=>{
  const requested={min:{x:6,y:78,z:0},max:{x:9,y:79,z:1}};
  const f=await mineSetup(t,requested),shell=await shellSnapshot(f,requested);
  const effective=cells(requested).filter(p=>inside(p,f.claim));
  const outside=cells(requested).filter(p=>!inside(p,f.claim));
  assert.equal(effective.length,8);assert.equal(outside.length,8);
  let clipSaid=false;
  const out=await driveMine(f,{box:requested,id:'mine-claim',before:async a=>{
    if(a.kind==='mc.reply'&&/clip/i.test(a.payload.text)&&/claim/i.test(a.payload.text)) clipSaid=true;
    if(a.kind==='mc.dig') assert.ok(clipSaid,'owner must be told about clipping before the first dig');
  }});
  assert.equal(out.memory.job?.status,'done',JSON.stringify(out.memory.job));
  assert.ok(clipSaid,JSON.stringify(replies(out)));
  assert.equal(out.actions.filter(a=>a.kind==='mc.dig').length,effective.length);
  await assertCells(f,effective,'minecraft:air');await assertCells(f,outside,dirt);
  await assertShell(f,shell);await delivered(f,out,effective.length);
  assert.equal(out.results.filter(r=>r.code==='not_in_claim').length,0,'clipping is proactive, not discovered by adapter rejection');
  t.diagnostic(`real claim x=-8..7; requested x=6..9; inside cleared=8; outside unchanged=8; drops chest=${JSON.stringify(dropsTo)}; clipping reply=${JSON.stringify(replies(out))}`);
});
