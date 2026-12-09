import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {Vec3} from 'vec3';
import {installInteractFence,runNativeInteract,portalCells} from '../../client-adapter/survival-interact.mjs';
import {validateMessage,validateResult} from '../src/schema.mjs';
import {createWireSession} from '../../client-adapter/session.mjs';
const key=p=>JSON.stringify({x:p.x,y:p.y,z:p.z});
function fixture({ignite=false,axis='x',effect=true,look=()=>{},policy=()=>true,packet=p=>p}={}) {
 let time=0,sends=0;const client=new EventEmitter(),bot=new EventEmitter(),kernel={},world=new Map();
 const pos={x:2,y:64,z:0},args={...pos,...(ignite?{axis}:{open:true})};
 const block=(p,name,stateId,props={})=>({constructor:{fromStateId:id=>[...world.values()].find(b=>b.stateId===id)},position:new Vec3(p.x,p.y,p.z),name,stateId,getProperties:()=>({...props})});
 const set=(p,name,id,props)=>world.set(key(p),block(p,name,id,props));
 set(pos,'oak_fence_gate',1,{open:false,facing:'north',powered:false,in_wall:false});
 const shape=portalCells(pos,axis);if(ignite){for(const p of shape.frame)set(p,'obsidian',2);for(const p of shape.interior)set(p,'air',0);}
 Object.assign(bot,{_client:client,entity:{id:1,position:new Vec3(.5,64,2.5),onGround:true,velocity:{set(){}}},health:20,game:{gameMode:'survival',dimension:'overworld'},quickBarSlot:0,
 inventory:{slots:Array(46).fill(null),items(){return this.slots.filter(Boolean);}},registry:{items:{1:{name:'flint_and_steel'}}},
 physics:{simulatePlayer(){return {pos:bot.entity.position.clone(),apply(target){target.entity.position=this.pos;}};}},pathfinder:{goto(){},setGoal(){}},setControlState(){},clearControlStates(){},getControlState:()=>false,
 blockAt:p=>world.get(key(p))??block(p,'air',0),world:{raycast:()=>null},
 async equip(item){client.write('held_item_slot',{slotId:item.slot-36});bot.heldItem=item;bot.quickBarSlot=item.slot-36;},
 async lookAt(){await look(f);},async activateBlock(b){await bot.lookAt();client.write('block_place',packet({location:b.position,direction:1,hand:0}));}});
 if(ignite)bot.inventory.slots[37]={name:'flint_and_steel',slot:37,count:1,components:[]};
 client.write=(name,p)=>{if(name!=='block_place')return;sends++;if(!effect)return;
  if(ignite){for(const c of shape.interior){set(c,'nether_portal',3,{axis});client.emit('block_change',{location:c,type:3});}const s={...bot.inventory.slots[37],components:[{type:'damage',data:1}]};bot.inventory.slots[37]=s;bot.heldItem=s;client.emit('set_slot',{windowId:0,slot:37,item:{itemId:1,itemCount:1,components:[{type:'damage',data:1}]}});}
  else {set(pos,'oak_fence_gate',4,{open:args.open,facing:'north',powered:false,in_wall:false});client.emit('block_change',{location:pos,type:4});}
 };
 installInteractFence(bot,kernel);
 const ctx={bot,kernel,op:ignite?'mc.ignite':'mc.interact',args,options:{expiresAt:1000,validateEffect:p=>policy(p,f)},inspect:()=>({visible:true,distance:3,eyeDistance:3.5}),nearOthers:()=>false,now:()=>time,poll:async()=>{time+=10;}};
 const f={...ctx,ctx,set,world,run:()=>runNativeInteract(ctx),setTime:n=>{time=n;},get sends(){return sends;}};return f;
}
test('strict gate and ignition schemas reject generic interactions and arbitrary fire',()=>{
 for(const [op,args]of [['mc.interact',{x:1,y:64,z:0,open:true}],['mc.ignite',{x:1,y:64,z:0,axis:'x'}]]){
  const m={jsonrpc:'2.0',id:'act',method:op,params:{body:'h_test',deadline_s:5,args}};
  assert.equal(validateMessage('to_adapter',m).ok,true);
  for(const bad of [{...args,item:'minecraft:fire_charge'},{...args,x:1.2},{...args,...(op==='mc.interact'?{open:'open'}:{axis:'y'})},{}])assert.equal(validateMessage('to_adapter',{...m,params:{...m.params,args:bad}}).ok,false);
 }
 assert.equal(validateResult('mc.interact',{status:'done',code:'interacted',note:'',evidence:{pos:{x:1,y:64,z:0},open:true,changed:2}}).ok,false);
});
test('gate changes require inbound state; already-set state sends nothing',async()=>{
 const f=fixture();assert.deepEqual((await f.run()).evidence,{pos:{x:2,y:64,z:0},open:true,changed:1});assert.equal(f.sends,1);assert.equal(f.kernel.interactExecution,null);
 assert.equal((await f.run()).evidence.changed,0);assert.equal(f.sends,1);
 f.ctx.args.open=false;assert.equal((await f.run()).evidence.open,false);assert.equal(f.sends,2);
});
test('portal lighting requires all six native portal cells plus tool durability update',async()=>{const f=fixture({ignite:true});assert.deepEqual((await f.run()).evidence,{pos:{x:2,y:64,z:0},axis:'x',lit:true});assert.equal(f.sends,1);assert.equal(f.kernel.interactExecution,null);});
test('both portal axes and generated portal cells retain the pre-send foreign-build gate',async()=>{
 for(const axis of ['x','z']){const f=fixture({ignite:true,axis});f.ctx.nearOthers=()=>[...f.world.values()].some(b=>b.name==='nether_portal');assert.equal((await f.run()).evidence.axis,axis);assert.equal(f.sends,1);}
 let foreign=false;const f=fixture({ignite:true,look:()=>{foreign=true;}});f.ctx.nearOthers=()=>foreign;await assert.rejects(f.run());assert.equal(f.sends,0);
});
test('late dimension changes revoke ignition before native send',async()=>{
 const f=fixture({ignite:true,look:f=>{f.bot.game.dimension='the_nether';}});await assert.rejects(f.run());assert.equal(f.sends,0);
});
test('held native internal-look deadline retires actor and denies its eventual continuation',async()=>{
 let release,looks=0;const held=new Promise(r=>{release=r;});
 const f=fixture({look:async()=>{if(++looks===2)await held;}});
 await assert.rejects(f.run(),e=>e.code==='cleanup_failed');assert.equal(f.kernel.fenced,true);assert.equal(f.sends,0);
 release();await new Promise(r=>setImmediate(r));assert.equal(f.sends,0);f.bot._client.write('position',{x:.5,y:64,z:2.5});assert.throws(()=>f.bot._client.write('block_place',{location:f.args,direction:1,hand:0}));
});
test('normal release preserves native resting gravity rather than creating a false airborne tick',async()=>{
 const f=fixture();let y=-.0784;f.bot.entity.velocity={get y(){return y;},set(_x,value){y=value;}};
 await f.run();assert.equal(y,-.0784);
});
test('unconfirmed effects retire the native actor and all late input authority',async()=>{
 for(const ignite of [false,true]){const f=fixture({ignite,effect:false});await assert.rejects(f.run(),e=>e.code==='cleanup_failed');assert.equal(f.kernel.fenced,true);assert.throws(()=>f.bot._client.write('block_place',{location:f.args,direction:1,hand:0}),e=>e.code==='cleanup_failed');await assert.rejects(f.run(),e=>e.code==='cleanup_failed');}
});
test('late look policy, deadline, block, hand, mode and LOS changes deny sends',async()=>{
 for(const look of [f=>{f.ctx.options.validateEffect=()=>false;},f=>f.setTime(1001),f=>f.set(f.args,'chest',5),f=>{f.bot.heldItem={name:'tnt'};},f=>{f.bot.game.gameMode='creative';},f=>{f.bot.world.raycast=()=>({position:new Vec3(1,64,1)});}]){
  const f=fixture({look});await assert.rejects(f.run());assert.equal(f.sends,0);assert.equal(f.kernel.interactExecution,null);
 }
});
test('final packet refuses wrong cell, hand, face and callback-mutated packet',async()=>{
 for(const packet of [p=>({...p,location:new Vec3(3,64,0)}),p=>({...p,hand:1}),p=>({...p,direction:2})]){const f=fixture({packet});await assert.rejects(f.run());assert.equal(f.sends,0);}
 let p;const f=fixture({packet:q=>{p=q;return q;},policy:()=>{if(p)p.hand=1;return true;}});await assert.rejects(f.run());assert.equal(f.sends,0);
});
test('broken, non-air or out-of-policy frame never ignites',async()=>{
 for(const edit of [f=>f.set({x:1,y:64,z:0},'stone',9),f=>f.set({x:2,y:65,z:0},'stone',9),f=>{f.ctx.options.validateEffect=p=>p.y!==67;},f=>{f.bot.game.dimension='the_nether';},f=>{f.bot.inventory.slots[37].components=[{type:'enchantments',data:{}}];}]){
  const f=fixture({ignite:true});edit(f);try{assert.notEqual((await f.run()).receipt.status,'done');}catch(e){assert(e.code);}assert.equal(f.sends,0);
 }
});
test('navigation, physics drift and extra inventory mutations have no authority',async()=>{
 const f=fixture({look:f=>{assert.throws(()=>f.bot.pathfinder.goto({}));assert.throws(()=>f.bot._client.write('window_click',{}));const s=f.bot.physics.simulatePlayer();s.pos.x+=.01;s.apply(f.bot);assert.equal(f.bot.entity.position.x,.5);}});await assert.rejects(f.run());assert.equal(f.sends,0);
});
test('optional wire advertisement requires native implementation and validates returned evidence',async()=>{
 const observe=()=>({connected:true,sessionId:'s',sequence:1,own:{pos:{x:0,y:64,z:0},hp:20},inventory:[],entities:[]});
 for(const enabled of [false,true]){const events=[];const bridge={observe,port:{quarantined:false,stop:async()=>{}},survivalOps:['mc.interact','mc.ignite'],...(enabled?{runInteract:async()=>({receipt:{status:'done',cleanup:'released'},evidence:{pos:{x:1,y:64,z:0},open:false,changed:1}})}:{}),close:async()=>{}};
 const session=createWireSession({bridge,bodyId:'h_test',name:'[AI] Player',owner:{player:'p_test',data_class:'minor'},authorize:()=>true});await session.announce((method,p)=>events.push({method,p}));const ops=events.find(e=>e.method==='body.appeared').p.data.capabilities.ops;
 for(const op of ['mc.interact','mc.ignite'])assert.equal(ops.includes(op),enabled);
 if(enabled)assert.equal((await session.act({jsonrpc:'2.0',id:'bad',method:'mc.interact',params:{body:'h_test',deadline_s:5,args:{x:1,y:64,z:0,open:true}}})).status,'failed');await session.close();}
});
