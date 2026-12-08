import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {Vec3} from 'vec3';
import {installLivestockFence,runNativeLivestock} from '../../client-adapter/survival-livestock.mjs';
import {validateMessage,validateResult} from '../src/schema.mjs';
import {createWireSession} from '../../client-adapter/session.mjs';
function fixture({op='mc.feed',effect=true,look=()=>{},policy=()=>true,packet=p=>p}={}) {
 let time=0,sends=0,checks=0;
 const client=new EventEmitter(),kernel={},bot=new EventEmitter();
 Object.assign(bot,{_client:client,entity:{id:1,position:new Vec3(.5,64,.5),onGround:true,velocity:{set(){}}},health:20,game:{gameMode:'survival'},
  inventory:{slots:Array(46).fill(null),items(){return this.slots.filter(Boolean);}},registry:{items:{1:{name:'wheat'}},entitiesByName:{cow:{metadataKeys:['custom_name','baby']}}},
  physics:{simulatePlayer(){return {pos:bot.entity.position.clone(),apply(target){target.entity.position=this.pos;}};}},pathfinder:{goto(){},setGoal(){}},setControlState(){},clearControlStates(){},
  blockAt:()=>({name:'air'}),world:{raycast:()=>null},
  async equip(item){client.write('held_item_slot',{slotId:item.slot-36});bot.heldItem=item;},
  async lookAt(){await look(f);},async activateEntity(e){client.write('use_entity',packet({target:e.id,mouse:0,hand:0}));}});
 bot.inventory.slots[37]={name:'wheat',count:4,slot:37};
 bot.entities=Object.fromEntries([2,3].map(id=>[id,{id,name:'cow',type:'animal',width:.9,height:1.4,metadata:[],position:new Vec3(2+(id-2)*.5,64,.5)}]));
 client.write=(name,p)=>{if(name!=='use_entity')return;sends++;if(effect){const old=bot.inventory.slots[37];bot.inventory.slots[37]={...old,count:old.count-1};bot.heldItem=bot.inventory.slots[37];client.emit('entity_status',{entityId:p.target,entityStatus:18});client.emit('set_slot',{windowId:0,slot:37,item:{itemId:1,itemCount:old.count-1}});}};
 installLivestockFence(bot,kernel);
 const ctx={bot,kernel,op,args:{animal:'cow'},options:{expiresAt:1000,validateEffect:p=>{checks++;return policy(p,f);}},nearOthers:()=>false,observe:()=>({connected:true,own:{dead:false},entities:Object.values(bot.entities).map(e=>({...e,visible:true,loaded:true}))}),now:()=>time,poll:async()=>{time+=100;}};
 const f={...ctx,ctx,run:()=>runNativeLivestock(ctx),setTime:n=>{time=n;},get sends(){return sends;},get checks(){return checks;}};return f;
}
test('strict schemas constrain species, fields and operation-specific evidence',()=>{
 for(const op of ['mc.feed','mc.breed']){
  const m={jsonrpc:'2.0',id:'feed',method:op,params:{body:'h_test',deadline_s:5,args:{animal:'cow'}}};
  assert.equal(validateMessage('to_adapter',m).ok,true);
  for(const args of [{animal:'wolf'},{animal:'cow',count:10},{animal:'minecraft:cow'},{}])assert.equal(validateMessage('to_adapter',{...m,params:{...m.params,args}}).ok,false);
  const result={status:'done',code:op==='mc.feed'?'fed':'bred',note:'',evidence:{animal:'cow',fed:op==='mc.feed'?1:2}};
  assert.equal(validateResult(op,result).ok,true);assert.equal(validateResult(op,{...result,evidence:{animal:'cow',fed:3}}).ok,false);
 }
});
test('native feed and distinct-pair breed require hearts plus exact inbound food loss',async()=>{
 for(const op of ['mc.feed','mc.breed']){const f=fixture({op});assert.deepEqual((await f.run()).evidence,{animal:'cow',fed:op==='mc.feed'?1:2});assert.equal(f.sends,op==='mc.feed'?1:2);assert.equal(f.kernel.livestockExecution,null);assert.equal(f.client,undefined);assert.equal(f.bot._client.listenerCount('entity_status'),0);}
 const f=fixture({effect:false});await assert.rejects(f.run(),e=>e.code==='cleanup_failed');assert.equal(f.kernel.fenced,true);
});
test('late look revocation, deadline, target replacement and unsafe metadata prevent sends',async()=>{
 for(const look of [f=>{f.ctx.options.validateEffect=()=>false;},f=>f.setTime(1001),f=>{f.bot.entities[2]={...f.bot.entities[2]};},f=>{f.bot.entities[2].metadata[0]='named';},f=>{f.bot.entities[2].metadata[1]=true;},f=>{f.bot.entities[2].position.x=10;}]){
  const f=fixture({look});await assert.rejects(f.run());assert.equal(f.sends,0);assert.equal(f.kernel.livestockExecution,null);
 }
});
test('final packet gate refuses wrong target, hand, attack and callback-mutated target',async()=>{
 for(const packet of [p=>({...p,target:3}),p=>({...p,mouse:1}),p=>({...p,hand:1})]){const f=fixture({packet});await assert.rejects(f.run());assert.equal(f.sends,0);}
 const f=fixture({look:f=>{const prior=f.ctx.options.validateEffect;f.ctx.options.validateEffect=p=>{f.bot.entities[2].position.x+=.001;return prior(p);};}});await assert.rejects(f.run());assert.equal(f.sends,0);
});
test('preflight pair rejects named second animal without consuming first food',async()=>{const f=fixture({op:'mc.breed'});f.bot.entities[3].metadata[0]='pet';await assert.rejects(f.run());assert.equal(f.sends,0);});
test('hotbar, survival, vanilla components, reachable and visible target are mandatory',async()=>{
 for(const change of [f=>{f.bot.inventory.slots[37].components=[{type:'food',data:{}}];},f=>{f.bot.game.gameMode='creative';},f=>{f.bot.inventory.slots[45]={name:'wheat'};},f=>{f.bot.world.raycast=()=>({});}]){const f=fixture();change(f);try{const r=await f.run();assert.notEqual(r.receipt.status,'done');}catch(e){assert(e.code);}assert.equal(f.sends,0);}
});
test('eligible hotbar food is selected past earlier unusable or insufficient stacks',async()=>{
 for(const slot of [9,36]){const f=fixture({op:'mc.breed'});f.bot.inventory.slots[slot]={name:'wheat',count:slot===9?64:1,slot};
  assert.deepEqual((await f.run()).evidence,{animal:'cow',fed:2});assert.equal(f.sends,2);assert.equal(f.bot.inventory.slots[slot].count,slot===9?64:1);
 }
});
test('late survival-mode loss sends nothing, releases cleanly and permits reuse',async()=>{
 const f=fixture({look:f=>{f.bot.game.gameMode='creative';}});
 await assert.rejects(f.run(),e=>e.code==='unsupported');assert.equal(f.sends,0);assert.equal(f.kernel.livestockExecution,null);assert.notEqual(f.kernel.fenced,true);
 f.bot.game.gameMode='survival';f.bot.lookAt=async()=>{};assert.equal((await f.run()).receipt.status,'done');assert.equal(f.sends,1);
});
test('final packet callback revalidates survival mode before any native effect',async()=>{
 const f=fixture({look:f=>{const prior=f.ctx.options.validateEffect;f.ctx.options.validateEffect=p=>{f.bot.game.gameMode='creative';return prior(p);};}});
 await assert.rejects(f.run(),e=>e.code==='unsupported');assert.equal(f.sends,0);assert.equal(f.kernel.livestockExecution,null);
});
test('physics and navigation cannot extend feeding authority',async()=>{
 const f=fixture({look:f=>{assert.throws(()=>f.bot.pathfinder.goto({}),e=>e.code==='unsupported');const s=f.bot.physics.simulatePlayer();s.pos.x++;s.apply(f.bot);assert.equal(f.bot.entity.position.x,.5);}});await assert.rejects(f.run());assert.equal(f.sends,0);
});
test('wire advertisement is optional and cannot advertise a missing implementation',async()=>{
 const observe=()=>({connected:true,sessionId:'s',sequence:1,own:{pos:{x:0,y:64,z:0},hp:20},inventory:[],entities:[]});
 for(const enabled of [false,true]){const events=[];const bridge={observe,port:{quarantined:false,stop:async()=>{}},survivalOps:['mc.feed','mc.breed'],...(enabled?{runLivestock(){}}:{}),close:async()=>{}};
  const session=createWireSession({bridge,bodyId:'h_test',name:'[AI] Player',owner:{player:'p_test',data_class:'minor'},authorize:()=>true});
  await session.announce((method,p)=>events.push({method,p}));const caps=events.find(e=>e.method==='body.appeared').p.data.capabilities.ops;
  assert.equal(caps.includes('mc.feed'),enabled);assert.equal(caps.includes('mc.breed'),enabled);await session.close();
 }
});
