// Owned disposable exam host. ONE paced connector; fixed disjoint owner/plot leases.
// RCON only arranges/observes. Every job action comes from the landed public reducer.
import assert from 'node:assert/strict';
import { readFile, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import YAML from 'yaml';
import { performance } from 'node:perf_hooks';
import { connector, rcon, command, until } from '../../driver/conformance/fixture.mjs';
import { joinOwner } from '../../driver/src/owner.mjs';
import { xyz, blockViews, handViews } from '../../driver/conformance/blocks-fixture.mjs';
import { ownerChest } from '../../driver/conformance/haul-owner-fixture.mjs';
import { awaitMineAction } from '../../driver/conformance/mine-fixture.mjs';
import { initialMemory, step } from '../../minds/core/index.js';
import { createModelPort, recordedBackend, recordingKey } from '../../minds/model-port/index.js';
import { requireDisposable, acquireDisposableLease } from './safety.mjs';
import { validateCorpus } from './score.mjs';
import { plot, relocate, contains, MAX_SLOTS } from './plots.mjs';
import { runIsolatedFamily } from './isolated-families.mjs';
import { atSpawnPosition } from './spawn-position.mjs';
import { observeSavedWorld, executeSavedActs } from './observed-world.mjs';
import { prepareAudit, observeAudit } from './audited-world.mjs';
const snbt=rows=>`{Items:[${rows.map(s=>`{Slot:${s.slot}b,id:"${s.item}",count:${s.count}}`).join(',')}]}`;
const copy=structuredClone;
export async function openIsolatedPaper({capacity=2,ownerPhysics=true}={}){
  requireDisposable(process.env);
  assert.equal(typeof ownerPhysics,'boolean','ownerPhysics must be boolean');
  assert.ok(Number.isInteger(capacity)&&capacity>=1&&capacity<=MAX_SLOTS,'capacity must be 1..4');
  const releaseLease=acquireDisposableLease(process.env);
  let r,c,closed=false;const slots=[];
  const saved=async()=>{try{return YAML.parse(await readFile(join(process.env.CRAFTMAX_STATE,'paper/plugins/CraftmaxAdapter/bodies.yml'),'utf8'))??{};}catch(error){if(error.code==='ENOENT')return {};throw error;}};
  async function dismiss(f){if(f.body){await command(f.o,'/helper dismiss','dismissed');f.body=null;}}
  async function close(){
    if(closed)return;assert.ok(!slots.some(f=>f.busy),'cannot close host with active slots');closed=true;
    let error;
    for(const f of slots){
      try{await dismiss(f);if(f.audit)await r.run(`kill ${f.audit.sentinel}`);}catch(e){error??=e;}finally{
        f.o?.quit();
        if(f.loaded)try{await r.run(`forceload remove ${f.p.x-24} -24 ${f.p.x+24} 24`);}catch(e){error??=e;}
      }
    }
    try{c?.close();}finally{try{r?.close();}finally{releaseLease();}}
    if(error)throw error;
  }
  try{
    r=await rcon();
    // Global fixture policy is established ONCE, never changed by an active task.
    await r.run('gamerule doMobSpawning false');await r.run('cmprotect off');await r.run('helper release all');
    c=await connector();
    for(let i=0;i<capacity;i++){
      const p=plot(i),f={p,r,c,ownerName:p.ownerName,busy:false};slots.push(f);
      f.o=await joinOwner({host:process.env.MC_HOST,port:Number(process.env.MC_PORT),username:p.ownerName,physicsEnabled:ownerPhysics});
      await r.run(`forceload add ${p.x-24} -24 ${p.x+24} 24`);f.loaded=true;
      for(const x of [p.x-24,p.x+24])for(const z of [-24,24])await until(async()=>/Test passed/.test(await r.run(`execute if loaded ${x} 77 ${z}`)));
      await r.run(`gamemode creative ${p.ownerName}`);
      // Recover only this exam owner's old body, never somebody else's helper.
      const previous=Object.entries((await saved()).helpers??{}).find(([,v])=>v.owner===f.o.bot.player.uuid);
      if(previous){f.body=previous[0];await dismiss(f);}
      await r.run(`fill ${p.x-24} 77 -24 ${p.x+24} 77 24 stone`);
      await r.run(`tp ${p.ownerName} ${p.x} 78 0`);
      await until(()=>Math.abs(f.o.bot.entity.position.x-p.x)<.6);
      await command(f.o,'/helper claim','claimed');
      const claim=(await saved()).claims?.[f.o.bot.player.uuid];
      assert.ok(claim?.x===p.x&&claim?.z===p.z,'saved authoritative claim differs from slot');
    }
    const host={capacity,slots,connector:c,close,async run(task,{slot=0,capture=false,acts,audit=false,beforeActs,onReceipt}={}){
      validateCorpus({version:1,tasks:[task]});
      assert.ok(typeof capture==='boolean'&&(acts===undefined||capture&&Array.isArray(acts)),'act programs require capture');
      assert.ok(typeof audit==='boolean'&&(!audit||capture),'audit requires capture');
      assert.ok((beforeActs===undefined&&onReceipt===undefined)||capture&&Array.isArray(acts),'playback observers require an explicit captured program');
      if(capture)assert.ok(['haul','mine','build'].includes(task.category),'unsupported observed family');
      assert.ok(!closed,'host closed');const f=slots[slot];assert.ok(f&&!f.busy,'slot unavailable');
      f.busy=true;
      try{return await runScene(f,task,saved,{capture,acts,audit,beforeActs,onReceipt});}finally{f.busy=false;}
    }};
    return host;
  }catch(error){try{await close();}catch{}throw error;}
}
async function runScene(f,task,saved,{capture=false,acts,audit=false,beforeActs,onReceipt}={}){
  const {p,r,c,o}=f,world=relocate(task.world,p),expected=relocate(task.expected,p);
  const at=v=>relocate(v,p),lift=v=>({...v,y:v.y+33});
  const from=at({x:-6,y:78,z:0}),to=at({x:6,y:78,z:0}),dropsTo=at({x:-3,y:78,z:0});
  if(f.body){await command(o,'/helper dismiss','dismissed');f.body=null;}
  // Retire the previous audit animal BEFORE scoped drop cleanup. Otherwise its
  // death drops contaminate the next saved idle world.
  if(audit||f.audit){await r.run(`kill @e[tag=cf_audit_${p.slot}]`);f.audit=null;}
  // All reset, drop cleanup and comparison writes fit THIS slot's footprint.
  await r.run(`kill @e[type=item,x=${p.x-24},y=77,z=-24,dx=48,dy=16,dz=48]`);
  await r.run(`fill ${xyz(p.min)} ${p.x+24} 77 24 stone`);
  await r.run(`fill ${p.x-24} 78 -24 ${xyz(p.max)} air`);
  const chest=async(pos,rows)=>{await r.run(`setblock ${xyz(pos)} chest`);await r.run(`data merge block ${xyz(pos)} ${snbt(rows)}`);};
  if(['haul','fault'].includes(task.category)){await chest(from,world.source);await chest(to,world.destination);}
  if(!['haul','mine','build'].includes(task.category))for(const b of world.blocks)await r.run(`setblock ${xyz(b)} ${b.block}`);
  if(task.category==='build'){
    await chest(from,world.source);
    for(const b of world.blocks)await r.run(`setblock ${xyz(b)} ${b.block}`);
  }
  if(task.category==='mine'){
    await chest(dropsTo,[]);
    await r.run(`fill ${xyz(world.box.min)} ${xyz(world.box.max)} minecraft:dirt`);
  }
  let anchor=at({x:0,y:79,z:0});
  if(task.category==='mine')anchor={x:Math.floor((world.box.min.x+world.box.max.x)/2),y:world.box.max.y+1,z:Math.floor((world.box.min.z+world.box.max.z)/2)};
  const startState=await atSpawnPosition(f,{x:anchor.x-1.5,y:anchor.y-1+.1,z:anchor.z+.5},async()=>{
    await command(o,'/helper spawn Pip','spawned');
    const bodyRow=await until(async()=>Object.entries((await saved()).helpers??{}).find(([,v])=>v.owner===o.bot.player.uuid));
    assert.ok(bodyRow,'missing persisted owner/body binding');f.body=bodyRow[0];
    f.data=(await c.next(m=>m.method==='body.appeared'&&m.params.body===f.body)).params.data;
    f.e=await until(()=>o.entities('allay').find(e=>Math.abs(e.position.x-anchor.x)<4&&o.customName(e)===f.data.name));
    return (await c.next(m=>m.method==='mc.state'&&m.params.body===f.body&&m.params.data.pos.y===anchor.y)).params.data;
  });
  f.initialState=startState;f.claims=[p.claim];f.helperName=f.body;
  const held=world.hand?.[0];
  if(held)await r.run(`item replace entity ${f.e.uuid} weapon.mainhand with ${held.item} ${held.count}`);
  await handViews(f,held??null);
  if(audit)await prepareAudit(f);
  await r.run(`clone ${xyz(p.min)} ${xyz(p.max)} ${xyz(p.copy)} replace force`).then(s=>assert.match(s,/cloned/));
  if(task.category==='haul')for(const [pos,rows] of [[from,expected.source],[to,expected.destination]])await r.run(`data merge block ${xyz(lift(pos))} ${snbt(rows)}`);
  if(task.category==='build'){
    for(const b of expected.blocks)await r.run(`setblock ${xyz(lift(b))} ${b.block}`);
    await r.run(`data merge block ${xyz(lift(from))} ${snbt(expected.source)}`);
  }
  if(task.category==='mine'){
    await blockViews(f,world.box.min,'minecraft:dirt');
    await r.run(`fill ${xyz(lift(world.box.min))} ${xyz(lift(world.box.max))} air`);
    await r.run(`data merge block ${xyz(lift(dropsTo))} ${snbt(expected.destination)}`);
  }
  if(!['haul','mine','build'].includes(task.category)){
    for(const b of expected.blocks)await r.run(`setblock ${xyz(lift(b))} ${b.block}`);
    return runIsolatedFamily(f,task);
  }
  if(acts!==undefined){
    if(beforeActs)await beforeActs(await observeSavedWorld(f,task,[],{entityState:true}));
    const receipts=await executeSavedActs(f,acts,task.budget,{onReceipt});
    return collect(receipts);
  }
  let memory=initialMemory(f.body);const initial=copy(memory),tape=[],queue=[],results=[];
  const feed=event=>{
    const before=copy(memory),out=step(copy(event),memory);
    assert.deepEqual(memory,before,'mutated reducer input');assert.deepEqual(out,step(copy(event),before),'impure reducer');
    tape.push({event:copy(event),out:copy(out)});memory=out.memory;queue.push(...out.actions);
  };
  const states=()=>{
    if(task.category!=='mine')return;
    const own=c.inbox.filter(m=>m.method==='mc.state'&&m.params.body===f.body);
    c.inbox=c.inbox.filter(m=>!own.includes(m));
    for(const m of own)feed({kind:'mc.state',body:f.body,payload:m.params.data});
  };
  let actions=0,models=0,outOfClaimAttempts=0;
  const started=performance.now();
  if(task.category==='mine'){
    feed({kind:'mine.context',body:f.body,payload:{claim:p.claim,pos:startState.pos}});
    feed({kind:'mc.state',body:f.body,payload:startState});
  }
  const job=task.category==='haul'?{kind:'haul',params:{from,to,...task.job.params}}:task.category==='mine'?{kind:'mine',params:{box:world.box,drops_to:dropsTo}}:relocate(task.job,p);
  feed({kind:'job.start',body:f.body,payload:{id:task.id,...job}});
  while(queue.length){
    assert.ok(performance.now()-started<task.budget.wallMs,'job wall budget exceeded');
    const a=queue.shift();assert.equal(a.body,f.body,'action body escaped slot');
    if(a.kind==='llm.complete'){
      assert.ok(++models<=task.budget.modelRequests,'model budget exceeded');
      const directory=await mkdtemp(join(tmpdir(),'job-slot-reply-'));
      try{
        await writeFile(join(directory,`${recordingKey(a.payload)}.json`),JSON.stringify({version:1,request:a.payload,reply:{plan:[]}}));
        const reply=await createModelPort({backend:recordedBackend({directory})}).dispatch(a);
        assert.deepEqual(reply.payload,{reply:{plan:[]}});feed({...reply,body:f.body});
      }finally{await rm(directory,{recursive:true,force:true});}
      continue;
    }
    assert.ok(++actions<=task.budget.actions,'action budget exceeded');
    if(['x','y','z'].every(k=>Object.hasOwn(a.payload,k))&&!contains(p.claim,a.payload))outOfClaimAttempts++;
    const response=await awaitMineAction(c,a,{states,queue,onStop:()=>{throw Error('unexpected proactive stop');}});
    assert.ok(response.result,JSON.stringify(response));results.push({kind:a.kind,...response.result});
    states();feed({kind:'mc.result',body:f.body,correlation_id:a.correlation_id,payload:response.result});
  }
  const wallMs=performance.now()-started;
  assert.equal(memory.job.status,task.expected.status,`job ${task.id}: ${JSON.stringify({job:memory.job,results,tape})}`);
  let replay=initial;for(const row of tape){const out=step(row.event,replay);assert.deepEqual(out,row.out,'receipt replay differs');replay=out.memory;}
  if(capture){
    return collect(tape.filter(t=>t.event.kind==='mc.result').map(t=>t.event));
  }
  const readSlots=async pos=>{
    const rows=[];
    for(let slot=0;slot<27;slot++){
      const text=await r.run(`data get block ${xyz(pos)} Items[{Slot:${slot}b}]`);
      if(/Found no elements|No elements/.test(text))continue;
      const item=text.match(/id: "([^"]+)"/)?.[1],count=Number(text.match(/count: (\d+)/)?.[1]);
      assert.ok(item&&count,text);rows.push({slot,item,count});
    }
    await ownerChest(f,pos,rows);return rows;
  };
  const observed={};
  if(['haul','build'].includes(task.category))observed.source=await readSlots(from);
  if(['haul','mine'].includes(task.category))observed.destination=await readSlots(task.category==='mine'?dropsTo:to);
  const inventory=await c.act('mc.query',f.body,{what:'inventory'});assert.equal(inventory.result?.status,'done');
  observed.hand=inventory.result.evidence.inventory;await handViews(f,observed.hand[0]??null);
  if(task.category==='build'){
    observed.blocks=[];
    for(const b of expected.blocks){await blockViews(f,b,b.block);observed.blocks.push(relocate(b,p,-1));}
  }
  if(task.category==='mine')for(let x=world.box.min.x;x<=world.box.max.x;x++)for(let y=world.box.min.y;y<=world.box.max.y;y++)for(let z=world.box.min.z;z<=world.box.max.z;z++)await blockViews(f,{x,y,z},'minecraft:air');
  const blocksExact=/Test passed/.test(await r.run(`execute if blocks ${xyz(p.min)} ${xyz(p.max)} ${xyz(p.copy)} all`));
  const noDrops=/Test failed/.test(await r.run(`execute if entity @e[type=item,x=${p.x-24},y=77,z=-24,dx=48,dy=16,dz=48]`));
  assert.deepEqual(c.violations,[]);
  // Retain actual wire receipt provenance without normalizing bodies/coordinates.
  const provenance={slot:p.slot,owner:p.ownerName,body:f.body,origin:{x:p.x,y:0,z:p.z},receipts:tape.filter(t=>t.event.kind==='mc.result').map(t=>t.event)};
  c.inbox=c.inbox.filter(m=>m.params?.body!==f.body);
  return {...observed,blocksExact,noDrops,status:memory.job.status,moved:memory.job.moved,
    placed:results.filter(r=>r.kind==='mc.place'&&r.status==='done').length,skipped:memory.job.skipped,
    mined:results.filter(r=>r.kind==='mc.dig'&&r.status==='done').length,
    actions,modelRequests:models,wallMs,outOfClaimAttempts,
    claimReachRefusals:results.filter(r=>['not_in_claim','out_of_reach'].includes(r.code)).length,provenance};
  async function collect(receipts){
    let observation;
    try{
      observation=await observeSavedWorld(f,task,receipts,{entityState:beforeActs!==undefined});
      if(audit){
        observation.provenance.ownerUuid=o.bot.player.uuid;observation.provenance.helperUuid=f.e.uuid;
        observation.audit=await observeAudit(f,task);
      }
      return observation;
    }catch(error){error.receipts=receipts;if(observation)error.partialObservation=observation;throw error;}
  }
}
