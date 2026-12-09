import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {Vec3} from 'vec3';
import {validateMessage} from '../src/schema.mjs';
import {createSurvivalSkills} from '../../client-adapter/survival-skills.mjs';
import {createPlayerLifecycle} from '../../client-adapter/player.mjs';
import {createSurvivalObserver} from '../../client-adapter/survival-observer.mjs';
import {portalCells} from '../../minds/survival/verify.js';
const p={x:1,y:64,z:1},bodyId='h_survival';
const dirt={item:'minecraft:dirt',count:3};
const lease={id:'fence',dimension:'minecraft:overworld',bounds:{min:{x:0,y:60,z:0},max:{x:4,y:70,z:4}}};
const caps=['mc.goto','mc.pickup','mc.query','mc.stop','mc.feed','mc.breed','mc.interact','mc.ignite','mc.place','mc.trade'];
const offer={index:0,give:[{item:'minecraft:wheat',count:3}],get:{item:'minecraft:emerald',count:1},remaining:5};
function harness(extra={}) {
  let sequence=0,time=0;
  const calls=[],saves=[],f={body:bodyId,pos:{...p},dimension:'minecraft:overworld',live:true,grounded:true,inventory:[],drops:[],blocks:[],animals:[]};
  const options={bodyId,capabilities:caps,now:()=>time,wait:async ms=>{time+=ms;},observe:async()=>({...structuredClone(f),sequence:++sequence}),
    persist:async s=>saves.push(structuredClone(s)),exclusiveRecovery:()=>lease,resumeJob:async()=>{},
    session:()=>({act:async req=>{
      assert.equal(validateMessage('to_adapter',req).ok,true,JSON.stringify(validateMessage('to_adapter',req)));
      calls.push(req);
      assert.ok(req.method==='mc.stop'||saves.at(-1)?.pending?.id===req.id,'persist before dispatch');
      const e=await extra.effect?.(req,f);
      if(e)return e;
      if(req.method==='mc.goto')f.pos={x:req.params.args.x,y:req.params.args.y,z:req.params.args.z};
      if(req.method==='mc.pickup'){f.inventory=[dirt];f.drops=[];}
      if(req.method==='mc.trade'){
        if(req.params.args.mode==='list')return {status:'done',code:'traded',evidence:{offers:[offer]}};
        f.inventory=[offer.get];return {status:'done',code:'traded',evidence:{delta:[{item:'minecraft:emerald',count:1},{item:'minecraft:wheat',count:-3}]}};
      }
      return {status:'done',code:{'mc.goto':'arrived','mc.pickup':'picked_up','mc.stop':'stopped','mc.interact':'interacted','mc.feed':'fed','mc.breed':'bred','mc.place':'placed','mc.ignite':'ignited'}[req.method],evidence:{}};
    }}),...extra.options};
  const skills=createSurvivalSkills(options);
  return {skills,f,calls,saves,options,setTime:t=>{time=t;}};
}
const capture=h=>h.skills.recordDeath({pos:p,dimension:'minecraft:overworld',inventory:[dirt],job:{id:'unfinished',kind:'mine',remaining:2},fence:'fence'});
test('death recovery reconciles own exclusive drops and resumes only verified unfinished work',async()=>{
  let resumed=0;const h=harness({options:{resumeJob:async(job,e)=>{assert.equal(job.remaining,2);assert.deepEqual(e.inventory,[dirt]);resumed++;}}});
  await capture(h);h.f.drops=[{id:1,pos:p,...dirt,visible:true}];
  assert.equal((await h.skills.recover()).status,'resumed');assert.equal(resumed,1);
  assert.deepEqual(h.calls.map(r=>r.method),['mc.pickup']);
  await assert.rejects(h.skills.recover());assert.equal(resumed,1);
});
for(const mode of ['foreign','merged','absent-lease'])test(`death recovery ${mode} cannot pick up or resume`,async()=>{
  let resumed=0;const h=harness({options:{resumeJob:async()=>{resumed++;}}});await capture(h);
  h.f.drops=[{id:1,pos:p,...dirt,visible:true,...(mode==='merged'?{mixed:true}:{})}];
  if(mode==='foreign'||mode==='absent-lease')h.options.exclusiveRecovery=()=>null;
  // Reconstruct as a restart so no mutable configuration shortcut can authorize.
  const s=createSurvivalSkills({...h.options,checkpoint:h.skills.checkpoint()});
  await assert.rejects(s.recover());assert.equal(h.calls.some(r=>r.method==='mc.pickup'),false);assert.equal(resumed,0);
  assert.equal(s.checkpoint().death.status,'open');
});
test('pending effects survive JSON restart and are never replayed',async()=>{
  const h=harness();const checkpoint={...h.skills.checkpoint(),pending:{id:'old',method:'mc.pickup',args:{}}};
  const s=createSurvivalSkills({...h.options,checkpoint:JSON.parse(JSON.stringify(checkpoint))});
  await assert.rejects(s.trade({...offer}),/fenced/);assert.equal(h.calls.length,0);
});
for(const op of ['mc.feed','mc.breed','mc.trade'])test(`absent ${op} refuses with zero native effects`,async()=>{
  const h=harness({options:{capabilities:caps.filter(c=>c!==op)}});
  await assert.rejects(op==='mc.trade'?h.skills.trade(offer):h.skills.pasture({pen:{},mob:'cow',breed:op==='mc.breed'}),/unsupported/);
  assert.equal(h.calls.length,0);
});
function penFrame() {
  const blocks=[];for(let x=0;x<=2;x++)for(let z=0;z<=2;z++) {
    blocks.push({pos:{x,y:63,z},block:'minecraft:stone',solid:true,visible:true});
    blocks.push({pos:{x,y:64,z},block:x===1&&z===1?'minecraft:air':x===1&&z===0?'minecraft:oak_fence_gate':'minecraft:oak_fence',visible:true,...(x===1&&z===0?{open:true,facing:'north'}:{})});
    blocks.push({pos:{x,y:65,z},block:'minecraft:air',visible:true});
  }
  return {blocks,animals:[{id:1,mob:'cow',pos:p,visible:true},{id:2,mob:'cow',pos:p,visible:true}]};
}
const pen={min:{x:0,y:64,z:0},max:{x:2,y:64,z:2}};
test('pasture closes gates before care and at completion, reserves breeding population',async()=>{
  const h=harness({effect:async(req,f)=>{if(req.method==='mc.interact')f.blocks.find(b=>Object.hasOwn(b,'open')).open=false;}});
  Object.assign(h.f,penFrame());await h.skills.pasture({pen,mob:'cow',breed:true,count:1,cap:4});
  assert.deepEqual(h.calls.map(r=>r.method),['mc.interact','mc.breed']);
  assert.equal(h.f.blocks.find(b=>Object.hasOwn(b,'open')).open,false);
});
test('pasture cannot breed over cap or care in an incomplete pen',async()=>{
  for(const invalid of ['cap','gap']) {
    const h=harness({effect:async(req,f)=>{if(req.method==='mc.interact')f.blocks.find(b=>Object.hasOwn(b,'open')).open=false;}});
    Object.assign(h.f,penFrame());if(invalid==='gap')h.f.blocks.pop();
    await assert.rejects(h.skills.pasture({pen,mob:'cow',breed:true,count:2,cap:3}));
    assert.equal(h.calls.some(r=>r.method==='mc.breed'),false);
  }
});
test('trade uses visible offers, bounded purchases and verified whole inventory deltas',async()=>{
  const h=harness();h.f.inventory=offer.give;assert.deepEqual(await h.skills.trade(offer),{traded:1});
  assert.equal(h.calls.at(-1).params.args.times,1);
});
test('trade accepts semantically identical reordered stack keys without fencing',async()=>{
  const h=harness();h.f.inventory=offer.give;
  assert.deepEqual(await h.skills.trade({give:[{count:3,item:'minecraft:wheat'}],get:{count:1,item:'minecraft:emerald'}}),{traded:1});
  assert.deepEqual(h.calls.map(r=>r.method),['mc.trade','mc.trade']);
  assert.equal(h.skills.checkpoint().blocked,undefined);
});
test('trade mismatch fences future effects and does not count success',async()=>{
  const h=harness({effect:async(req,f)=>{if(req.method==='mc.trade'&&req.params.args.mode==='buy'){f.inventory=[offer.get,dirt];return {status:'done',code:'traded',evidence:{delta:[]}};}}});
  h.f.inventory=offer.give;await assert.rejects(h.skills.trade(offer),/unreconciled/);
  assert.equal(h.skills.checkpoint().blocked,true);
});
function exit(f,safe=true){f.blocks=[{pos:{...f.pos,y:f.pos.y-1},block:'minecraft:obsidian',solid:true,visible:true,hazard:!safe},{pos:{...f.pos},block:'minecraft:nether_portal',visible:true},{pos:{...f.pos,y:f.pos.y+1},block:'minecraft:nether_portal',visible:true}];}
test('unsafe Nether exit keeps original return obligation through JSON restoration',async()=>{
  const h=harness({effect:async(req,f)=>{if(req.method==='mc.goto'){f.pos={...p};f.dimension='minecraft:the_nether';exit(f,false);}}});
  h.f.blocks=portalCells(p,'x').interior.map(pos=>({pos,block:'minecraft:nether_portal',visible:true}));
  await assert.rejects(h.skills.visitPortal({entry:p,axis:'x'}),/unsafe_portal_exit/);
  const s=createSurvivalSkills({...h.options,checkpoint:JSON.parse(JSON.stringify(h.skills.checkpoint()))});
  assert.deepEqual(s.checkpoint().returnTo.portal,p);assert.equal(s.checkpoint().returnTo.status,'open');
  assert.ok(h.saves.find(s=>s.returnTo&&!s.pending),'obligation persisted before entry');
});
test('coordinate-only arrival cannot falsely prove a dimension crossing',async()=>{
  const h=harness();h.f.blocks=portalCells(p,'x').interior.map(pos=>({pos,block:'minecraft:nether_portal',visible:true}));
  await assert.rejects(h.skills.visitPortal({entry:p,axis:'x',budget:1000}),/deadline/);
  assert.notEqual(h.skills.checkpoint().returnTo,null);
});
test('portal build/light is separate and never creates a visit obligation',async()=>{
  const h=harness({options:{observe:async cells=>({...h.f,sequence:h.saves.length+h.calls.length+1,blocks:cells.map(pos=>({pos,block:'minecraft:air',visible:true}))})}});
  await h.skills.buildPortal({origin:p,axis:'x'});
  assert.equal(h.calls.filter(r=>r.method==='mc.place').length,14);assert.equal(h.calls.at(-1).method,'mc.ignite');
  assert.equal(h.skills.checkpoint().returnTo,null);
});
test('persistence failure precedes dispatch and permanently fences the host',async()=>{
  const h=harness({options:{persist:async()=>{throw new Error('disk failure');}}});
  h.f.inventory=offer.give;await assert.rejects(h.skills.trade(offer),/disk failure/);
  assert.equal(h.calls.filter(r=>r.method!=='mc.stop').length,0);
});
test('opt-in native death lifecycle captures last live manifest, awaits respawn and never sends respawn controls',async()=>{
  const bot=Object.assign(new EventEmitter(),{inventory:{slots:[]},player:{uuid:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'},health:20,entity:{position:new Vec3(1,64,1),onGround:true},game:{dimension:'overworld'},entities:{},world:{raycast:()=>null},blockAt:()=>({name:'air'})});
  let inventory=[{slot:9,name:'dirt',count:3}],captured,quits=0,closed=0;
  const dependencies={joinOwner:async()=>({bot,quit:()=>{quits++;}}),createBridge:async()=>({observe:()=>({connected:true,own:{dead:false},inventory}),inspectDrops:()=>[],close:async()=>{closed++;}}),
    createSession:({bridge})=>({close:()=>bridge.close()})};
  const player=await createPlayerLifecycle({ownerUuid:'11111111-2222-3333-4444-555555555555',upstream:{},events:{},authorize:()=>true,
    deathRecovery:{timeoutMs:1000,capture:async f=>{captured=f;}}},dependencies);
  await player.createSession();bot.health=0;inventory=[];bot.emit('death');
  const pending=player.createSession();await new Promise(r=>setImmediate(r));
  assert.equal(closed,1);assert.deepEqual(captured.inventory,[{...dirt,complex:false}]);assert.equal(quits,0);
  bot.health=20;bot.emit('spawn');await pending;assert.equal(player.closed,false);
  await player.close();assert.equal(quits,1);assert.equal(bot.listenerCount('spawn'),0);
});
test('bounded portal round-trip clears obligation only after actual dimension and supported home observations',async()=>{
  let legs=0,seq=0;
  const h=harness({effect:async(req,f)=>{
    if(req.method==='mc.goto') {
      legs++;f.pos={x:req.params.args.x,y:req.params.args.y,z:req.params.args.z};
      if(legs===1)f.dimension='minecraft:the_nether';
      if(legs===3)f.dimension='minecraft:overworld';
    }
  },options:{observe:async cells=>{
    const f=structuredClone(h.f);
    f.sequence=++seq;
    f.blocks=cells.map(pos=>({pos,visible:true,block:pos.y===63?'minecraft:obsidian':pos.x>=p.x&&pos.x<=p.x+1&&pos.z===p.z?'minecraft:nether_portal':'minecraft:air',solid:pos.y===63}));
    return f;
  }}});
  assert.deepEqual(await h.skills.visitPortal({entry:p,axis:'x'}),{returned:true});
  assert.equal(legs,4);assert.equal(h.skills.checkpoint().returnTo,null);
});
for(const fault of ['neighbor-portal','short-budget'])test(`portal ${fault} retains the original obligation`,async()=>{
  let legs=0,seq=0,waited=0,h;
  h=harness({effect:async(req,f)=>{
    if(req.method==='mc.goto') {
      legs++;f.pos={x:req.params.args.x,y:req.params.args.y,z:req.params.args.z};
      if(legs===1)f.dimension='minecraft:the_nether';
      if(legs===3){f.dimension='minecraft:overworld';f.pos={...p,z:p.z+2};}
      return {status:'done',code:'arrived',evidence:{}};
    }
  },options:{wait:async ms=>{waited+=ms;h.setTime(waited);},observe:async cells=>({
    ...structuredClone(h.f),sequence:++seq,
    blocks:cells.map(pos=>({pos,visible:true,block:pos.y===63?'minecraft:obsidian':pos.x>=p.x&&pos.x<=p.x+1?'minecraft:nether_portal':'minecraft:air',solid:pos.y===63}))
  })}});
  await assert.rejects(h.skills.visitPortal({entry:p,axis:'x',budget:fault==='short-budget'?1000:60000}),fault==='short-budget'?/deadline/:/wrong_return_portal/);
  assert.ok(h.skills.checkpoint().returnTo);
  assert.equal(legs,fault==='short-budget'?2:3);
  if(fault==='short-budget')assert.equal(waited,0,'never start cooldown beyond the remaining budget');
});
test('death capture survives a failed native cleanup while actor reuse remains fenced',async()=>{
  const bot=Object.assign(new EventEmitter(),{inventory:{slots:[]},player:{uuid:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'},health:20,entity:{position:new Vec3(1,64,1),onGround:true},game:{dimension:'overworld'},entities:{},world:{raycast:()=>null},blockAt:()=>({name:'air'})});
  let captured,quits=0;
  const player=await createPlayerLifecycle({ownerUuid:'11111111-2222-3333-4444-555555555555',upstream:{},events:{},authorize:()=>true,
    deathRecovery:{timeoutMs:1000,capture:async f=>{captured=f;}}},{
    joinOwner:async()=>({bot,quit:()=>{quits++;}}),
    createBridge:async()=>({observe:()=>({connected:true,own:{dead:false},inventory:[{slot:9,name:'dirt',count:3}]}),inspectDrops:()=>[],close:async()=>{}}),
    createSession:()=>({close:async()=>{throw new Error('cleanup failed');}})
  });
  await player.createSession();bot.health=0;bot.emit('death');
  await new Promise(r=>setImmediate(r));
  assert.deepEqual(captured.inventory,[{...dirt,complex:false}]);assert.deepEqual(captured.pos,p);
  await assert.rejects(player.createSession(),/cleanup failed|closed/);
  await assert.rejects(player.close(),/cleanup failed/);assert.equal(quits,1);
});
test('blocked Nether return keeps obligation without attempting an unobserved escape',async()=>{
  const h=harness({effect:async(req,f)=>{if(req.method==='mc.goto'){f.dimension='minecraft:the_nether';exit(f);}}});
  h.f.blocks=portalCells(p,'x').interior.map(pos=>({pos,block:'minecraft:nether_portal',visible:true}));
  await assert.rejects(h.skills.visitPortal({entry:p,axis:'x'}),/return_blocked/);
  assert.equal(h.calls.filter(r=>r.method==='mc.goto').length,1);assert.ok(h.skills.checkpoint().returnTo);
});

test('native equipment/offhand/cursor custody is retained and cannot resume dirt-only recovery',async()=>{
  const slots=[];slots[5]={name:'iron_helmet',count:1};slots[45]={name:'shield',count:1};
  const bot={inventory:{slots,selectedItem:{name:'stone',count:2}},health:20,entity:{position:new Vec3(1,64,1),onGround:true},game:{dimension:'overworld'},entities:{},world:{raycast:()=>null},blockAt:()=>({name:'air'})};
  const observe=createSurvivalObserver(bot,()=>({observe:()=>({connected:true,own:{dead:false},inventory:[{slot:9,name:'dirt',count:3}]}),inspectDrops:()=>[]}),bodyId);
  const snapshot=observe();assert.equal(snapshot.custody.unsupported.length,2);assert.equal(snapshot.custody.cursor.item,'minecraft:stone');
  const h=harness();await h.skills.recordDeath({...snapshot,job:{id:'equipped'},fence:'fence'});
  assert.equal(h.saves.at(-1).death.status,'unresolved');assert.deepEqual(h.saves.at(-1).death.custody,snapshot.custody);
  await assert.rejects(h.skills.recover());assert.equal(h.calls.some(r=>r.method==='mc.pickup'),false);
});
test('complex inventory capture is durable even though native recovery is unsupported',async()=>{
  const h=harness();await h.skills.recordDeath({pos:p,dimension:'minecraft:overworld',inventory:[{...dirt,complex:true}],job:{id:'complex'}});
  assert.equal(h.saves.at(-1).death.status,'unresolved');assert.equal(h.saves.at(-1).death.inventory[0].complex,true);
});
for(const exclusiveRecovery of [undefined,()=>null,()=>({...lease,id:'revoked'})])test('death capture persists without pickup authorization',async()=>{
  const h=harness({options:{exclusiveRecovery}});await capture(h);
  assert.deepEqual(h.saves.at(-1).death.manifest,{'minecraft:dirt':3});
  await assert.rejects(h.skills.recover(),/ownership/);assert.equal(h.calls.some(r=>r.method==='mc.pickup'),false);
});
test('successive deaths of the same unfinished job have distinct resume keys',async()=>{
  const keys=[],h=harness({options:{resumeJob:async(_,e)=>keys.push(e.key)}});
  for(let i=0;i<2;i++) {await capture(h);h.f.inventory=[];h.f.drops=[{id:i+1,pos:p,...dirt,visible:true}];await h.skills.recover();}
  assert.equal(keys.length,2);assert.notEqual(keys[0],keys[1]);
});
test('a second unresolved death never overwrites the first obligation',async()=>{
  const h=harness();await capture(h);const first=h.skills.checkpoint().death;await capture(h);
  const s=h.saves.at(-1);assert.deepEqual(s.death,first);assert.equal(s.additionalDeaths.length,1);assert.equal(s.blocked,true);
  await assert.rejects(h.skills.recover(),/fenced/);
});
test('explicit Stop is terminal through JSON restore with zero subsequent effects',async()=>{
  const h=harness();await h.skills.stop();assert.equal(h.saves.at(-1).stopped,true);
  const s=createSurvivalSkills({...h.options,checkpoint:JSON.parse(JSON.stringify(h.saves.at(-1)))});
  await assert.rejects(s.trade(offer),/fenced/);assert.deepEqual(h.calls.map(r=>r.method),['mc.stop']);
});
for(const phase of ['reconciled','resuming','lease'])test(`reentrant Stop at ${phase} cannot resume unfinished work`,async()=>{
  let resumed=0,stopping=false,h;
  h=harness({options:{resumeJob:async()=>{resumed++;},persist:async s=>{
    h.saves.push(structuredClone(s));
    if(phase!=='lease'&&s.death?.status===phase&&!stopping){stopping=true;await h.skills.stop();}
  },exclusiveRecovery:async()=>{
    if(phase==='lease'&&h.skills.checkpoint().death?.status==='resuming'&&!stopping){stopping=true;await h.skills.stop();}
    return lease;
  }}});
  await capture(h);h.f.inventory=[dirt];await assert.rejects(h.skills.recover(),/fenced/);
  assert.equal(resumed,0);assert.equal(h.saves.at(-1).stopped,true);
});
for(const unsafe of ['missing','hazard','headroom','radius-only'])test(`recovery route refuses ${unsafe} rather than treating radius receipt as a walked edge`,async()=>{
  const target={...p,x:2};
  const h=harness({effect:async(req)=>{if(unsafe==='radius-only'&&req.method==='mc.goto')return {status:'done',code:'arrived'};}});
  await h.skills.recordDeath({pos:target,dimension:'minecraft:overworld',inventory:[dirt],job:{id:'route'},fence:'fence'});
  h.f.drops=[{id:1,pos:target,...dirt,visible:true}];
  h.f.blocks=[{pos:target,block:'minecraft:air',visible:true},{pos:{...target,y:65},block:unsafe==='headroom'?'minecraft:stone':'minecraft:air',visible:true}];
  if(unsafe!=='missing')h.f.blocks.push({pos:{...target,y:63},block:'minecraft:stone',solid:true,visible:true,hazard:unsafe==='hazard'});
  await assert.rejects(h.skills.recover({route:[target]}),/unsafe_route|route_arrival_unconfirmed/);
  assert.equal(h.calls.some(r=>r.method==='mc.pickup'),false);
  assert.equal(h.calls.some(r=>r.method==='mc.goto'),unsafe==='radius-only');
});
test('observed safe neighboring route reconciles incidental pickups before job resume',async()=>{
  const target={...p,x:2},h=harness({effect:async(req,f)=>{
    if(req.method==='mc.goto'){f.inventory=[dirt];f.drops=[];}
  }});
  await h.skills.recordDeath({pos:target,dimension:'minecraft:overworld',inventory:[dirt],job:{id:'walked'},fence:'fence'});
  h.f.drops=[{id:1,pos:target,...dirt,visible:true}];
  h.f.blocks=[{pos:target,block:'minecraft:air',visible:true},{pos:{...target,y:65},block:'minecraft:air',visible:true},{pos:{...target,y:63},block:'minecraft:stone',solid:true,visible:true}];
  assert.equal((await h.skills.recover({route:[target]})).status,'resumed');
  assert.deepEqual(h.calls.map(r=>r.method),['mc.goto']);
});
test('Stop reaches native cancellation even while durable writer is delayed',async()=>{
  let release;const pending=new Promise(resolve=>{release=resolve;});
  const h=harness({options:{persist:async()=>pending}});
  const stopping=h.skills.stop();await new Promise(r=>setImmediate(r));
  assert.deepEqual(h.calls.map(r=>r.method),['mc.stop']);
  release();await stopping;
});
test('missing native equipment view is captured unresolved, not inferred empty',async()=>{
  const h=harness();await h.skills.recordDeath({pos:p,dimension:'minecraft:overworld',inventory:[dirt],custody:{confirmed:false,unsupported:[],cursor:null},job:{id:'unknown'}});
  assert.equal(h.saves.at(-1).death.status,'unresolved');await assert.rejects(h.skills.recover());
});
for(const phase of ['cleanup','factory','publish'])test(`death during session ${phase} cannot publish a replacement before durable capture`,async()=>{
  const bot=Object.assign(new EventEmitter(),{inventory:{slots:[]},player:{uuid:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'},health:20,entity:{position:new Vec3(1,64,1),onGround:true},game:{dimension:'overworld'},entities:{},world:{raycast:()=>null},blockAt:()=>({name:'air'})});
  let release,entered,captured=0,bridges=0,created=0,quits=0;
  const waiting=new Promise(resolve=>{entered=resolve;});
  const held=new Promise(resolve=>{release=resolve;});
  const die=()=>{bot.health=0;bot.emit('death');bot.health=20;bot.emit('spawn');};
  const player=await createPlayerLifecycle({ownerUuid:'11111111-2222-3333-4444-555555555555',upstream:{},events:{},authorize:()=>true,deathRecovery:{timeoutMs:1000,capture:async()=>{captured++;}}},{
    joinOwner:async()=>({bot,quit:()=>{quits++;}}),
    createBridge:async()=>{
      bridges++;if(bridges===2&&phase==='factory'){entered();await held;}
      return {observe:()=>({connected:true,own:{dead:false},inventory:[]}),inspectDrops:()=>[],close:async()=>{}};
    },
    createSession:({bridge})=>{
      created++;if(created===2&&phase==='publish')die();
      const first=created===1;
      return {close:async()=>{if(first&&phase==='cleanup'){entered();await held;}await bridge.close();}};
    }
  });
  await player.createSession();const replacement=player.createSession();
  const refused=assert.rejects(replacement,/superseded/);
  if(phase!=='publish'){await waiting;die();release();}
  await refused;
  await player.createSession();assert.equal(captured,1);assert.equal(player.closed,false);
  await player.close();assert.equal(quits,1);
});
for(const phase of ['observation','completion-save'])for(const cancel of ['stop','expiry'])test(`portal ${phase} ${cancel} retains the open return obligation`,async()=>{
  let legs=0,seq=0,triggered=false,h;
  const cancelNow=async()=>{
    if(triggered)return;triggered=true;
    if(cancel==='stop')await h.skills.stop();else h.setTime(60001);
  };
  h=harness({effect:async(req,f)=>{
    if(req.method==='mc.goto'){
      legs++;f.pos={x:req.params.args.x,y:req.params.args.y,z:req.params.args.z};
      if(legs===1)f.dimension='minecraft:the_nether';if(legs===3)f.dimension='minecraft:overworld';
    }
  },options:{observe:async cells=>{
    if(phase==='observation'&&legs===4)await cancelNow();
    return {...structuredClone(h.f),sequence:++seq,blocks:cells.map(pos=>({pos,visible:true,block:pos.y===63?'minecraft:obsidian':pos.x>=p.x&&pos.x<=p.x+1&&pos.z===p.z?'minecraft:nether_portal':'minecraft:air',solid:pos.y===63}))};
  },persist:async s=>{
    h.saves.push(structuredClone(s));
    if(phase==='completion-save'&&legs===4&&s.returnTo===null)await cancelNow();
  }}});
  await assert.rejects(h.skills.visitPortal({entry:p,axis:'x'}),cancel==='stop'?/fenced/:/deadline/);
  assert.equal(triggered,true);assert.deepEqual(h.saves.at(-1).returnTo.portal,p);assert.equal(h.saves.at(-1).returnTo.status,'open');
});
test('feeding cannot induce love mode at the population cap',async()=>{
  const h=harness({effect:async(req,f)=>{if(req.method==='mc.interact')f.blocks.find(b=>Object.hasOwn(b,'open')).open=false;}});
  Object.assign(h.f,penFrame());await assert.rejects(h.skills.pasture({pen,mob:'cow',cap:2}),/population_cap/);
  assert.equal(h.calls.some(r=>r.method==='mc.feed'),false);
});
test('pair feeding reserves two possible births when other partners may already be in love',async()=>{
  const h=harness({effect:async(req,f)=>{if(req.method==='mc.interact')f.blocks.find(b=>Object.hasOwn(b,'open')).open=false;}});
  Object.assign(h.f,penFrame());h.f.animals.push({id:3,mob:'cow',pos:p,visible:true},{id:4,mob:'cow',pos:p,visible:true});
  await assert.rejects(h.skills.pasture({pen,mob:'cow',breed:true,cap:5}),/population_cap/);
  assert.equal(h.calls.some(r=>r.method==='mc.breed'),false);
});
test('pasture verifies closed gates without redundant interactions after food is equipped',async()=>{
  let fed=false;
  const h=harness({effect:async(req,f)=>{
    if(req.method==='mc.interact'){assert.equal(fed,false,'native interaction requires an empty hand');f.blocks.find(b=>Object.hasOwn(b,'open')).open=false;}
    if(req.method==='mc.feed')fed=true;
  }});
  Object.assign(h.f,penFrame());
  assert.deepEqual(await h.skills.pasture({pen,mob:'cow',cap:3}),{cared:1,closed:true});
  assert.deepEqual(h.calls.map(r=>r.method),['mc.interact','mc.feed']);
});
for(const event of ['updateSlot','set_slot','window_items','set_player_inventory'])test(`native ${event} refreshes death custody between physics ticks`,async()=>{
  const inventory=Object.assign(new EventEmitter(),{slots:[]});
  const bot=Object.assign(new EventEmitter(),{inventory,_client:new EventEmitter(),player:{uuid:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'},health:20,entity:{position:new Vec3(1,64,1),onGround:true},game:{dimension:'overworld'},entities:{},world:{raycast:()=>null},blockAt:()=>({name:'air'})});
  let captured,slots=[{slot:9,name:'dirt',count:3}];
  const player=await createPlayerLifecycle({ownerUuid:'11111111-2222-3333-4444-555555555555',upstream:{},events:{},authorize:()=>true,
    deathRecovery:{timeoutMs:1000,capture:async f=>{captured=f;}}},{
    joinOwner:async()=>({bot,quit:()=>{}}),
    createBridge:async()=>({observe:()=>({connected:true,own:{dead:false},inventory:slots}),inspectDrops:()=>[],close:async()=>{}}),
    createSession:({bridge})=>({close:()=>bridge.close()})
  });
  await player.createSession();slots=[...slots,{slot:10,name:'stone',count:2}];
  (event==='updateSlot'?inventory:bot._client).emit(event);
  bot.health=0;bot.emit('death');await new Promise(r=>setImmediate(r));
  assert.deepEqual(captured.inventory,[{...dirt,complex:false},{item:'minecraft:stone',count:2,complex:false}]);
  bot.health=20;bot.emit('spawn');await player.createSession();await player.close();
  assert.equal(inventory.listenerCount('updateSlot'),0);assert.equal(bot._client.listenerCount('window_items'),0);
});
for(const fault of ['crowded-herd','drop-read','custody-read'])test(`death capture is independent of ${fault} observation failure`,async()=>{
  const bot=Object.assign(new EventEmitter(),{inventory:{slots:[]},player:{uuid:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'},health:20,entity:{position:new Vec3(1,64,1),onGround:true},game:{dimension:'overworld'},entities:{},world:{raycast:()=>null},blockAt:()=>({name:'air'})});
  if(fault==='crowded-herd')bot.entities=Object.fromEntries(Array.from({length:65},(_,id)=>[id,{id,name:'cow',position:new Vec3(1,64,1)}]));
  let captured,failed=false;
  const player=await createPlayerLifecycle({ownerUuid:'11111111-2222-3333-4444-555555555555',upstream:{},events:{},authorize:()=>true,
    deathRecovery:{timeoutMs:1000,capture:async f=>{captured=f;}}},{
    joinOwner:async()=>({bot,quit:()=>{}}),
    createBridge:async()=>({observe:()=>{if(failed)throw new Error('custody unavailable');return {connected:true,own:{dead:false},inventory:[{slot:9,name:'dirt',count:3}]};},
      inspectDrops:()=>{if(fault==='drop-read')throw new Error('drops unavailable');return [];},close:async()=>{}}),
    createSession:({bridge})=>({close:()=>bridge.close()})
  });
  await player.createSession();failed=fault==='custody-read';bot.emit('physicsTick');
  bot.health=0;bot.emit('death');await new Promise(r=>setImmediate(r));
  assert.deepEqual(captured.inventory,[{...dirt,complex:false}]);assert.deepEqual(captured.pos,p);
  assert.equal(captured.custody.confirmed,fault!=='custody-read');
  bot.health=20;bot.emit('spawn');await player.createSession();await player.close();
});
for(const restore of [false,true])test(`prospective offspring reservations survive ${restore?'JSON restore':'successive calls'} before births appear`,async()=>{
  const h=harness({effect:async(req,f)=>{if(req.method==='mc.interact')f.blocks.find(b=>Object.hasOwn(b,'open')).open=false;}});
  Object.assign(h.f,penFrame());h.f.animals.push({id:3,mob:'sheep',pos:p,visible:true},{id:4,mob:'sheep',pos:p,visible:true});
  await h.skills.pasture({pen,mob:'cow',breed:true,cap:6});
  const s=restore?createSurvivalSkills({...h.options,checkpoint:JSON.parse(JSON.stringify(h.saves.at(-1)))}):h.skills;
  await assert.rejects(s.pasture({pen,mob:'sheep',breed:true,cap:6}),/population_cap/);
  assert.equal(h.calls.filter(r=>r.method==='mc.breed').length,1);
  assert.equal(s.checkpoint().careReservations['minecraft:overworld'],2);
});
test('sub-second remaining budget never grants a whole extra second of native authority',async()=>{
  let h;h=harness({options:{persist:async s=>{
    h.saves.push(structuredClone(s));
    if(s.pending?.args?.mode==='buy')h.setTime(999);
  }}});
  h.f.inventory=offer.give;await assert.rejects(h.skills.trade({...offer,budget:1000}),/deadline/);
  assert.equal(h.calls.some(r=>r.method==='mc.trade'&&r.params.args.mode==='buy'),false);
});
test('native deadline rounds down rather than authorizing effects past the skill budget',async()=>{
  const h=harness();h.f.inventory=offer.give;await h.skills.trade({...offer,budget:1999});
  assert.ok(h.calls.filter(r=>r.method==='mc.trade').every(r=>r.params.deadline_s===1));
});
