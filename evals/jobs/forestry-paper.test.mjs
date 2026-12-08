// Opt-in forestry acceptance. RCON arranges terrain only; all helper effects use wire acts.
import {writeFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fixture,connector,serverPos,sleep} from '../../driver/conformance/fixture.mjs';
import {setInventory,blockViews,xyz} from '../../driver/conformance/blocks-fixture.mjs';
import {initialForestryMemory,forestryStep} from '../../minds/core/forestry.js';

test('whole-tree forestry on owned Paper', {skip:process.env.CRAFTMAX_FORESTRY_PAPER!=='1',timeout:180000},async t=>{
 const f=await fixture(t,{kind:'golem'});
 await f.r.run('gamerule randomTickSpeed 0');
 await f.r.run('fill -7 77 -5 5 77 5 grass_block');
 // A raised natural-soil ledge exposes the original support's side: no x-ray.
 await f.r.run('fill -5 78 -3 -1 78 1 grass_block');
 await f.r.run('setblock 0 78 0 grass_block');
 const base={x:0,y:79,z:0};
 await f.r.run('fill 0 79 0 0 83 0 oak_log');
 await f.r.run('setblock 1 83 0 oak_leaves[persistent=true]');
 await f.r.run('setblock -3 78 2 chest');
 await f.r.run('data merge block -3 78 2 {Items:[{Slot:0b,id:"minecraft:dirt",count:4},{Slot:1b,id:"minecraft:oak_sapling",count:1}]}');
 await f.r.run(`tp ${f.e.uuid} -3 78 3`);await sleep(250);
 for(const item of ['minecraft:dirt','minecraft:oak_sapling']) {
  const r=await f.c.act('mc.take',f.body,{x:-3,y:78,z:2,item,count:item==='minecraft:dirt'?4:1});
  assert.equal(r.result.status,'done',JSON.stringify(r));
 }
 await f.r.run('setblock -3 78 2 air');
 await f.r.run(`tp ${f.e.uuid} 0 78 -6`);await sleep(250);
 f.c.inbox=f.c.inbox.filter(m=>m.method!=='mc.state');
 await f.c.act('mc.query',f.body,{what:'inventory'});
 const initial=(await f.c.next(m=>m.method==='mc.state'&&m.params.body===f.body)).params.data;
 const arrival={result:{evidence:{pos:initial.pos}}};
 let memory=initialForestryMemory(f.body),queue=[],tape=[];
 t.after(()=>{if(process.env.CRAFTMAX_FORESTRY_TRACE)writeFileSync(process.env.CRAFTMAX_FORESTRY_TRACE,JSON.stringify({memory,tape}));});
 const send=(kind,payload={},correlation_id)=>{const out=forestryStep({kind,body:f.body,payload,correlation_id},memory);memory=JSON.parse(JSON.stringify(out.memory));queue.push(...out.actions);};
 send('forestry.context',{claim:{min:{x:-8,y:70,z:-8},max:{x:7,y:95,z:7}},pos:arrival.result.evidence.pos,moves:'walk',width:1.4,reach:4,ops:['mc.query','mc.goto','mc.dig','mc.place','mc.pickup','mc.stop']});
 send('job.start',{id:'physical-tree',kind:'forestry',params:{base}});
 while(queue.length){
  const a=queue.shift();const res=await f.c.act(a.kind,a.body,a.payload,{id:a.correlation_id});
  t.diagnostic(JSON.stringify({kind:a.kind,phase:memory.job.phase,args:a.payload,result:res.result?.evidence?.blocks?res.result.evidence.blocks.filter(b=>b.pos.x===0):res.result}));
  tape.push({action:a,result:res.result});
  send('mc.result',res.result,a.correlation_id);
  if(memory.job.phase==='post-stop-position') {
   f.c.inbox=f.c.inbox.filter(m=>m.method!=='mc.state');
   const frame=await f.c.next(m=>m.method==='mc.state'&&m.params.body===f.body);
   send('mc.state',frame.params.data);
  }
 }
 assert.equal(memory.job.status,'done',JSON.stringify(memory.job));
 assert.deepEqual(memory.job.pillar_blocks,[]);
 for(let y=80;y<=83;y++)await blockViews(f,{x:0,y,z:0},'minecraft:air');
 await blockViews(f,base,'minecraft:oak_sapling');
});
