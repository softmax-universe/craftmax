import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {Vec3} from 'vec3';
import {installInteractFence,runNativeInteract,portalCells} from '../../client-adapter/survival-interact.mjs';
import {validateMessage,validateResult} from '../src/schema.mjs';
import {createWireSession} from '../../client-adapter/session.mjs';
const key=p=>JSON.stringify({x:p.x,y:p.y,z:p.z});
function fixture({ignite=false,door=false,upper=false,axis='x',effect=true,look=()=>{},policy=()=>true,packet=p=>p}={}) {
 let time=0,sends=0;const client=new EventEmitter(),bot=new EventEmitter(),kernel={},world=new Map();
 const pos={x:2,y:upper?65:64,z:0},args={...pos,...(ignite?{axis}:{open:true})};
 const block=(p,name,stateId,props={})=>({constructor:{fromStateId:id=>[...world.values()].find(b=>b.stateId===id)},position:new Vec3(p.x,p.y,p.z),name,stateId,getProperties:()=>({...props})});
 const set=(p,name,id,props)=>world.set(key(p),block(p,name,id,props));
 set(pos,'oak_fence_gate',1,{open:false,facing:'north',powered:false,in_wall:false});
 const doorCells=[{x:2,y:64,z:0},{x:2,y:65,z:0}];
 if(door)for(const [i,p]of doorCells.entries())set(p,'oak_door',10+i,{open:false,facing:'north',powered:false,hinge:'left',half:i?'upper':'lower'});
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
  else if(door){for(const [i,c]of doorCells.entries()){set(c,'oak_door',14+i,{open:args.open,facing:'north',powered:false,hinge:'left',half:i?'upper':'lower'});client.emit('block_change',{location:c,type:14+i});}}
  else {set(pos,'oak_fence_gate',4,{open:args.open,facing:'north',powered:false,in_wall:false});client.emit('block_change',{location:pos,type:4});}
 };
 installInteractFence(bot,kernel);
 const ctx={bot,kernel,op:ignite?'mc.ignite':'mc.interact',args,options:{expiresAt:1000,validateEffect:p=>policy(p,f)},inspect:p=>f.inspectOverride?f.inspectOverride(p):({visible:true,distance:3,eyeDistance:3.5}),nearOthers:()=>false,now:()=>time,poll:async()=>{time+=10;}};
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
const doorProps=(half='upper',open=false)=>({open,facing:'north',powered:false,hinge:'left',half});
const top={x:2,y:65,z:0},bottom={x:2,y:64,z:0};
test('wooden doors set both halves from either target, idempotently and without inventory or movement',async()=>{
 for(const upper of [false,true]){
  const f=fixture({door:true,upper}),inventory=structuredClone(f.bot.inventory.slots),position=f.bot.entity.position.clone();
  for(const [index,open]of [true,true,false,false].entries()){
   f.args.open=open;const result=await f.run();
   assert.equal(result.receipt.status,'done');assert.equal(result.evidence.changed,index%2===0?1:0);
   assert.equal(validateResult('mc.interact',{status:'done',code:'interacted',note:'',evidence:result.evidence}).ok,true);
   for(const p of [top,bottom])assert.equal(f.bot.blockAt(p).getProperties().open,open);
  }
  assert.equal(f.sends,2);assert.deepEqual(f.bot.inventory.slots,inventory);assert.deepEqual(f.bot.entity.position,position);
 }
});
test('iron doors, missing and mismatched halves never send or finish',async()=>{
 for(const edit of [
  f=>{f.set(bottom,'iron_door',20,doorProps('lower'));f.set(top,'iron_door',21,doorProps());},
  f=>f.set(top,'air',0),f=>f.set(top,'spruce_door',21,doorProps()),
  ...[{half:'lower'},{open:true},{facing:'south'},{hinge:'right'},{powered:true}].map(p=>f=>f.set(top,'oak_door',21,{...doorProps(),...p}))
 ]){const f=fixture({door:true});edit(f);const r=await f.run();assert.notEqual(r.receipt.status,'done');assert.equal(f.sends,0);}
});
test('both door halves require claim, perception, LOS, reach and vacancy including on no-op',async()=>{
 for(const edit of [
  f=>{f.ctx.options.validateEffect=p=>key(p)!==key(top);},
  f=>{f.ctx.inspect=p=>({visible:p.y!==65,distance:3,eyeDistance:3.5});},
  f=>{f.ctx.inspect=p=>({visible:true,distance:p.y===65?5:3,eyeDistance:3.5});},
  f=>{f.bot.world.raycast=(_eye,delta)=>delta.y>-.2?{position:new Vec3(1,65,0)}:null;},
  f=>{f.bot.entities={2:{position:new Vec3(2.5,65,.5),width:.6,height:1}};},
  f=>{f.ctx.nearOthers=(_bot,p)=>p.y===65;}
 ])for(const open of [false,true]){const f=fixture({door:true});f.args.open=open;edit(f);await assert.rejects(f.run());assert.equal(f.sends,0);}
});
test('door final send fences late Stop, deadline, custody, reach, policy and either-half replacement',async()=>{
 for(const [caseIndex,look]of [
  f=>{f.bot.interrupt_code='stopped';},f=>f.setTime(1001),f=>{f.kernel.interactExecution={};},
  f=>{f.bot.entity.position.x+=.1;},f=>{f.inspectOverride=()=>({visible:true,distance:5,eyeDistance:5});},
  f=>{f.ctx.options.validateEffect=p=>key(p)!==key(top);},
  f=>f.set(top,'oak_door',21,doorProps()),f=>f.set(bottom,'oak_door',20,doorProps('lower')),
  f=>f.set(top,'stone',99),f=>{f.bot.world.raycast=()=>({position:new Vec3(1,65,0)});},
  f=>{f.bot.inventory.slots[9]={name:'stone',count:1};}
 ].entries()){let looks=0;const f=fixture({door:true,look:f=>{if(++looks===2)look(f);}});await assert.rejects(f.run(),undefined,`late case ${caseIndex}`);assert.equal(f.sends,0);}
});
test('last native raycast cannot revoke partner policy or introduce occupancy before send',async()=>{
 for(const mutation of [
  f=>{f.ctx.options.validateEffect=p=>key(p)!==key(top);},
  f=>{f.bot.entities={2:{position:new Vec3(2.5,65,.5),width:.6,height:1}};},
  f=>{f.foreign=true;}
 ]){
  let armed=false;const f=fixture({door:true,packet:p=>{armed=true;return p;}});
  f.ctx.nearOthers=(_bot,p)=>f.foreign===true&&p.y===65;
  f.bot.world.raycast=()=>{if(armed)mutation(f);return null;};
  await assert.rejects(f.run());assert.equal(f.sends,0);
 }
});
 test('door state needs matching inbound for both halves, not cached state or one half',async()=>{
 for(const mode of ['none','lower','upper','wrong','stale']){
  const f=fixture({door:true,effect:false});let once=false;
  f.ctx.poll=async()=>{
   if(f.sends&&!once){once=true;
    for(const [i,p]of [bottom,top].entries())f.set(p,'oak_door',30+i,doorProps(i?'upper':'lower',true));
    if(mode==='wrong')f.set(top,'oak_door',31,{...doorProps('upper',true),hinge:'right'});
    for(const [i,p]of [bottom,top].entries())if(mode==='wrong'||mode==='stale'||mode===(i?'upper':'lower'))f.bot._client.emit('block_change',{location:p,type:30+i});
    if(mode==='stale'){f.set(top,'oak_door',40,doorProps('upper',false));f.bot._client.emit('block_change',{location:top,type:40});}
   }if(f.sends)f.setTime(1001);
  };
  await assert.rejects(f.run(),e=>e.code==='cleanup_failed');assert.equal(f.kernel.fenced,true);assert.equal(f.sends,1);
 }
});
test('door policy callbacks and final packet cannot replace either bound half or gain extra effects',async()=>{
 for(const mutation of [
  f=>f.set(top,'stone',99),f=>f.set(bottom,'stone',99),
  f=>{f.bot.interrupt_code='stopped';},f=>f.setTime(1001),
  f=>{f.bot.inventory.slots[36]={name:'stone',count:1};},
 ]){let armed=false;const f=fixture({door:true,look:()=>{armed=true;},policy:(_p,f)=>{if(armed)mutation(f);return true;}});await assert.rejects(f.run());assert.equal(f.sends,0);}
 for(const packet of [p=>({...p,location:new Vec3(2,65,0)}),p=>({...p,hand:1}),p=>({...p,direction:2})]){const f=fixture({door:true,packet});await assert.rejects(f.run());assert.equal(f.sends,0);}
 const f=fixture({door:true,look:f=>{assert.throws(()=>f.bot.equip({},'hand'));assert.throws(()=>f.bot.setControlState('forward',true));assert.throws(()=>f.bot._client.write('window_click',{}));assert.throws(()=>f.bot.pathfinder.goto({}));}});
 assert.equal((await f.run()).receipt.status,'done');assert.equal(f.sends,1);
});
