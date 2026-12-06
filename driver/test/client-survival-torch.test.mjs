import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createWireSession } from '../../client-adapter/session.mjs';
import { installTorchFence, runNativeTorch } from '../../client-adapter/survival-torch.mjs';
class Position {
  constructor(x=0.5,y=64,z=0.5){Object.assign(this,{x,y,z});}
  offset(x,y,z){return new Position(this.x+x,this.y+y,this.z+z);}
  clone(){return new Position(this.x,this.y,this.z);}
  minus(p){return new Position(this.x-p.x,this.y-p.y,this.z-p.z);}
  norm(){return Math.hypot(this.x,this.y,this.z);}
  scaled(n){return new Position(this.x*n,this.y*n,this.z*n);}
  floored(){return new Position(Math.floor(this.x),Math.floor(this.y),Math.floor(this.z));}
  distanceTo(p){return Math.hypot(this.x-p.x,this.y-p.y,this.z-p.z);}
}
function fixture({effect=true, afterEquip=()=>{}, afterCheck=()=>{}, afterInspect=()=>{}, failure=false, wrongItem=false, count=3}={}) {
  let clock=0, permitted=true, sends=0, calls=0, placed=false, floor=1;
  const kernel={}, client=new EventEmitter(), slots=Array(46).fill(null);
  slots[36]={name:'torch',count,slot:36};
  client.write=()=>sends++;
  const bot={entity:{position:new Position(),onGround:true},health:20,_client:client,inventory:{slots},entities:{},world:{raycast:()=>null},
    blockAt:p=>({name:p.y===63?'stone':placed?'torch':'air',stateId:p.y===63?floor:placed?2:0}),
    registry:{items:{1:{name:'torch'},3:{name:'diamond'}},blocksByStateId:{2:{name:'torch'}}},
    async equip(s){bot.heldItem=s; await afterEquip(()=>permitted=false);},async dig(){assert.fail('native dig forbidden');}};
  installTorchFence(bot,kernel);
  const inspect=p=>(afterInspect({revoke:()=>permitted=false, replaceFloor:()=>floor=5}), {block:placed?'torch':'air',visible:true,overlaps:false,grounded:true,supportFace:'top',floorStateId:1,distance:1,eyeDistance:2});
  const port={async run(id,op,args){
    calls++; assert.equal(op,'mc.place');
    if(failure) { port.quarantined=true; throw Object.assign(new Error('cleanup failed'),{code:'cleanup_failed'}); }
    try {
      await bot.equip(slots[36],'hand');
      bot._client.write('block_place',{location:{...args,y:args.y-1},direction:1,hand:0});
      if(effect){placed=true;client.emit('block_change',{location:args,type:2});client.emit('set_slot',{windowId:0,slot:36,item:{itemId:wrongItem?3:1,itemCount:wrongItem?64:count-1}});}
      return {status:'done',cleanup:'released'};
    } catch(e) {return {status:'failed',code:e.code,cleanup:'released'};}
  }};
  const options={expiresAt:10,validateEffect:()=>{afterCheck();return permitted;}};
  const run=(args={force:true})=>runNativeTorch({bot,kernel,port,id:'x',args,options,inspect,now:()=>clock,poll:async()=>{clock=11;}});
  return {bot,kernel,client,slots,options,run,get sends(){return sends;},get calls(){return calls;}};
}
test('torch capability requires opt-in plus executable bridge',async()=>{
  for(const mode of ['absent','missing','enabled']) {
    let calls=0,seq=0;
    const bridge={survivalOps:mode==='absent'?[]:['mc.torch'],port:{quarantined:false},
      observe:()=>({connected:true,sessionId:'s',sequence:++seq,own:{pos:{x:0,y:64,z:0},hp:20},gui:{type:'player_inventory'},inventory:[],near:[],view:[],entities:[]}),
      close:async()=>{}};
    if(mode!=='missing')bridge.runTorch=async(id,args,opts)=>{calls++;assert.equal(opts.validateEffect({x:1,y:64,z:0}),true);return{receipt:{status:'done',cleanup:'released'},evidence:{placed:true,pos:{x:1,y:64,z:0}}};};
    const s=createWireSession({bridge,bodyId:'h_torch',name:'[AI] Torch',owner:{player:'p_owner',data_class:'adult'},authorize:()=>true});
    const events=[];s.announce((m,p)=>events.push(p));assert.equal(events[0].data.capabilities.ops.includes('mc.torch'),mode==='enabled');
    const req={jsonrpc:'2.0',id:'torch',method:'mc.torch',params:{body:'h_torch',args:{},deadline_s:1}};
    const result=await s.act(req);assert.equal(result.code,mode==='enabled'?'lit':'unsupported');
    assert.equal(calls,mode==='enabled'?1:0);await s.close();
  }
});
test('torch composes pinned place and requires inbound target plus selected inventory decrement',async()=>{
  const f=fixture();assert.deepEqual((await f.run()).evidence,{placed:true,pos:{x:1,y:64,z:0}});
  assert.equal(f.calls,1);assert.equal(f.sends,1);assert.equal(f.kernel.torchExecution,null);
  for(const event of ['block_change','set_slot','window_items','set_player_inventory'])assert.equal(f.client.listenerCount(event),0);
});
test('torch final native send rechecks LOS and entity overlap after final policy callback',async()=>{
  for(const mode of ['wall','entity']) {
    let f, inspected=false, sending=false;
    f=fixture({afterInspect:()=>{if(sending)inspected=true;},afterCheck:()=>{
      if(sending && inspected){
        if(mode==='wall')f.bot.world.raycast=()=>({position:new Position(0,65,0)});
        else f.bot.entities[9]={position:new Position(1.5,64,.5),width:.6,height:1.8,name:'cow'};
      }
    }});
    const write=f.client.write;
    f.client.write=function(name,packet){sending=true;return write.call(this,name,packet);};
    assert.equal((await f.run()).receipt.code,'target_changed',mode);assert.equal(f.sends,0,mode);
  }
});
test('torch settled receipt without authoritative native effects never succeeds',async()=>{
  const f=fixture({effect:false});await assert.rejects(f.run(),e=>e.code==='deadline');assert.equal(f.kernel.torchExecution,null);
});
test('torch revalidates at native send after awaited equip and prevents post-revocation placement',async()=>{
  const f=fixture({afterEquip:revoke=>revoke()});const r=await f.run();assert.equal(r.receipt.code,'not_in_claim');assert.equal(f.sends,0);
});
test('torch refuses main-inventory-only items and dirty crafting grids without executor access',async()=>{
  const f=fixture();f.slots[9]={...f.slots[36],slot:9};f.slots[36]=null;assert.equal((await f.run()).receipt.code,'unsupported');assert.equal(f.calls,0);
  const g=fixture();g.slots[1]={name:'dirt'};assert.equal((await g.run()).receipt.code,'unsupported');assert.equal(g.calls,0);
});
test('torch preserves a permanent native deny fence after unconfirmed cleanup',async()=>{
  const f=fixture({failure:true});await assert.rejects(f.run(),e=>e.code==='cleanup_failed');
  assert.equal(f.kernel.fenced,true);
  assert.throws(()=>f.client.write('block_place',{}),e=>e.code==='cleanup_failed');
  assert.equal(f.sends,0);
});
test('torch native executor never grants inventory-click authority',()=>{
  const f=fixture();f.kernel.torchExecution={check:()=>{}};
  assert.throws(()=>f.client.write('window_click',{windowId:0}),e=>e.code==='unsupported');
  assert.equal(f.sends,0);
});
test('unexpected native menu after a raced support replacement permanently fences torch actor',async()=>{
  const f=fixture({effect:false}),write=f.client.write;
  f.client.write=function(name,p){const r=write.call(this,name,p);if(name==='block_place')f.bot.currentWindow={id:7,type:'minecraft:generic_9x3'};return r;};
  await assert.rejects(f.run(),e=>e.code==='body_gone');
  assert.equal(f.kernel.fenced,true);
  assert.throws(()=>f.client.write('window_click',{}),e=>e.code==='cleanup_failed');
  assert.equal(f.sends,1);
});
test('torch rechecks policy after final inspection callback reentrancy',async()=>{
  let inspections=0;
  const f=fixture({afterInspect:({revoke})=>{if(++inspections===3)revoke();}});
  assert.notEqual((await f.run()).receipt.status,'done');assert.equal(f.sends,0);
});
test('torch fences native support identity across equipment and look awaits',async()=>{
  let inspections=0;
  const f=fixture({afterInspect:({replaceFloor})=>{if(++inspections===3)replaceFloor();}});
  assert.notEqual((await f.run()).receipt.status,'done');assert.equal(f.sends,0);
});
test('torch foreign selected-slot replacement is not one-item consumption',async()=>{
  const f=fixture({wrongItem:true,count:1});await assert.rejects(f.run(),e=>e.code==='deadline');
});
test('torch false policy after deadline or Stop preserves terminal cause',async()=>{
  for(const mode of ['deadline','stop','revoked']) {
    const f=fixture();f.options.validateEffect=()=>{
      if(mode==='deadline')f.options.expiresAt=0;
      if(mode==='stop')f.bot.interrupt_code='stopped';
      return false;
    };
    await assert.rejects(f.run(),e=>e.code===({deadline:'deadline',stop:'body_gone',revoked:'not_in_claim'}[mode]));
    assert.equal(f.sends,0);assert.equal(f.calls,0);
  }
});
test('torch no-op requires a visible nearby existing torch and live native policy',async()=>{
  const f=fixture();f.options.existing={x:1,y:64,z:0};
  // Air is not a no-op witness, so it still executes one place act.
  assert.equal((await f.run({})).evidence.placed,true);
});
