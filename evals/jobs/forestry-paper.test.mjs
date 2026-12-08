// Opt-in forestry acceptance. RCON arranges terrain only; all helper effects use wire acts.
import {writeFileSync,readFileSync,mkdtempSync,renameSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fixture,connector,sleep} from '../../driver/conformance/fixture.mjs';
import {blockViews,setBlock,running,inventory} from '../../driver/conformance/blocks-fixture.mjs';
import {initialForestryMemory,forestryStep} from '../../minds/core/forestry.js';

for(const interruption of ['none','pause','disconnect','inflight-pause','inflight-disconnect'])test(`whole-tree forestry on owned Paper: ${interruption}`, {skip:process.env.CRAFTMAX_FORESTRY_PAPER!=='1',timeout:180000},async t=>{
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
 // Keep the observing owner outside the future sapling cell's entity box.
 await f.r.run('tp Owner 5 78 5');
 await f.r.run(`tp ${f.e.uuid} 0 78 -6`);await sleep(250);
 f.c.inbox=f.c.inbox.filter(m=>m.method!=='mc.state');
 await f.c.act('mc.query',f.body,{what:'inventory'});
 const initial=(await f.c.next(m=>m.method==='mc.state'&&m.params.body===f.body)).params.data;
 const arrival={result:{evidence:{pos:initial.pos}}};
 let memory=initialForestryMemory(f.body),queue=[],tape=[],interrupted=false,interruptedCut;
 const dir=mkdtempSync(join(tmpdir(),'forestry-')),checkpoint=join(dir,'memory.json');
 t.after(()=>{if(process.env.CRAFTMAX_FORESTRY_TRACE)writeFileSync(`${process.env.CRAFTMAX_FORESTRY_TRACE}.${interruption}`,JSON.stringify({memory,tape}));rmSync(dir,{recursive:true});});
 const send=(kind,payload={},correlation_id)=>{const out=forestryStep({kind,body:f.body,payload,correlation_id},memory);memory=JSON.parse(JSON.stringify(out.memory));assert.ok((memory.job?.pillar_blocks.length??0)<=4);writeFileSync(checkpoint+'.tmp',JSON.stringify(memory));renameSync(checkpoint+'.tmp',checkpoint);queue.push(...out.actions);};
 // This disposable server has one helper writer; the observing owner does not
 // edit scaffold cells. A production claim alone is NOT such a custody lease.
 send('forestry.context',{claim:{min:{x:-8,y:70,z:-8},max:{x:7,y:95,z:7}},pos:arrival.result.evidence.pos,moves:'walk',width:1.4,reach:4,atomicLogGuard:true,scaffoldCustody:true,treeCustody:true,inventorySlots:9,ops:['mc.query','mc.goto','mc.dig','mc.place','mc.pickup','mc.stop']});
 send('job.start',{id:'physical-tree',kind:'forestry',params:{base}});
 while(queue.length){
  const a=queue.shift();
  if(!interrupted&&interruption.startsWith('inflight-')&&a.kind==='mc.dig'&&a.payload.expectedBlock==='minecraft:oak_log'){
   f.c.inbox=f.c.inbox.filter(m=>m.method!=='mc.state');
   const pending=f.c.act(a.kind,a.body,a.payload,{id:a.correlation_id});
   interruptedCut=pending.then(result=>({action:a,result:result.result}),error=>({action:a,error:String(error)}));
   await f.c.next(m=>m.method==='mc.state'&&m.params.body===f.body&&m.params.data.task===a.correlation_id,{timeoutMs:5000}); // Actual native admission, not a queued reducer action.
   interrupted=true;assert.equal(memory.job.pillar_blocks.length,4);queue=[];
   send(interruption.endsWith('pause')?'job.pause':'transport.lost');
   memory=JSON.parse(readFileSync(checkpoint,'utf8'));
   if(interruption.endsWith('disconnect')){
    f.c.close();await interruptedCut;f.c=await connector();send('job.resume');
   }
   assert.equal(queue[0].kind,'mc.stop');continue;
  }
  const res=await f.c.act(a.kind,a.body,a.payload,{id:a.correlation_id});
  t.diagnostic(JSON.stringify({kind:a.kind,phase:memory.job.phase,args:a.payload,result:res.result?.evidence?.blocks?res.result.evidence.blocks.filter(b=>b.pos.x===0):res.result}));
  tape.push({action:a,result:res.result});
  send('mc.result',res.result,a.correlation_id);
  if(!interrupted&&['pause','disconnect'].includes(interruption)&&a.kind==='mc.dig'&&a.payload.expectedBlock==='minecraft:oak_log'&&res.result.code==='broken'){
   interrupted=true;assert.equal(memory.job.pillar_blocks.length,4);
   queue=[];send(interruption==='pause'?'job.pause':'transport.lost');
   memory=JSON.parse(readFileSync(checkpoint,'utf8'));
   if(interruption==='disconnect'){
    f.c.close();await sleep(100);f.c=await connector();
    send('job.resume');assert.equal(queue[0].kind,'mc.stop');
   }
  }
  if(memory.job.phase==='post-stop-position') {
   f.c.inbox=f.c.inbox.filter(m=>m.method!=='mc.state');
   const frame=await f.c.next(m=>m.method==='mc.state'&&m.params.body===f.body);
   send('mc.state',frame.params.data);
  }
  if(memory.job.status==='paused'){
   assert.deepEqual(memory.job.pillar_blocks,[]);
   for(const row of tape.filter(row=>row.action.kind==='mc.place'&&row.action.payload.block==='minecraft:dirt'))await blockViews(f,row.action.payload,'minecraft:air');
   memory=JSON.parse(readFileSync(checkpoint,'utf8'));send('job.resume');
  }
 }
 if(interruptedCut){
  const row=await interruptedCut;tape.push(row);
  if(interruption==='inflight-pause'){assert.equal(row.result?.status,'cancelled');assert.equal(row.result?.code,'stopped');}
  else assert.ok(row.error||row.result?.status==='cancelled','disconnect must not deliver a completed cut');
 }
 assert.equal(memory.job.status,'done',JSON.stringify(memory.job));
 assert.deepEqual(memory.job.pillar_blocks,[]);
 const placed=tape.filter(row=>row.action.kind==='mc.place'&&row.action.payload.block==='minecraft:dirt');
 assert.equal(placed.length,interruption==='none'?4:8);
 assert.equal(interrupted,interruption!=='none');
 for(const row of placed)await blockViews(f,row.action.payload,'minecraft:air');
 for(let y=80;y<=83;y++)await blockViews(f,{x:0,y,z:0},'minecraft:air');
 await blockViews(f,base,'minecraft:oak_sapling');
 await inventory(f,[{item:'minecraft:oak_log',count:5},{item:'minecraft:dirt',count:4}]);
});

test('Paper commit guard refuses a log when an occluded build marker appears mid-dig', {skip:process.env.CRAFTMAX_FORESTRY_PAPER!=='1',timeout:30000},async t=>{
 const f=await fixture(t),target={x:4,y:78,z:0},marker={x:5,y:78,z:0};
 await setBlock(f,target,'minecraft:oak_log');await setBlock(f,marker,'minecraft:glass');
 const refused=await f.c.act('mc.dig',f.body,{...target,expectedBlock:'minecraft:oak_log'});
 assert.equal(refused.result.status,'rejected');assert.equal(refused.result.code,'unbreakable');
 await setBlock(f,marker,'minecraft:air');
 const pending=f.c.act('mc.dig',f.body,{...target,expectedBlock:'minecraft:oak_log'},{id:'guarded-log',deadline_s:10});
 await running(f,'guarded-log');
 await setBlock(f,marker,'minecraft:glass');
 const stopped=await pending;assert.equal(stopped.result.status,'failed');assert.equal(stopped.result.code,'interrupted');
 await blockViews(f,target,'minecraft:oak_log');await blockViews(f,marker,'minecraft:glass');await inventory(f,[]);
 await setBlock(f,marker,'minecraft:air');
 await f.r.run('cmprotect forestry-break-marker');
 try {
  const final=await f.c.act('mc.dig',f.body,{...target,expectedBlock:'minecraft:oak_log'});
  assert.equal(final.result.status,'failed');assert.equal(final.result.code,'interrupted');
  assert.match(await f.r.run('cmprotect status'),/last=forestry:break:marker/);
  await blockViews(f,target,'minecraft:oak_log');await blockViews(f,marker,'minecraft:glass');await inventory(f,[]);
 } finally {await f.r.run('cmprotect off');}
});
