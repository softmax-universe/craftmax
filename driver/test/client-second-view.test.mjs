import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createSecondView } from '../../client-adapter/second-view.mjs';
import { createWireSession } from '../../client-adapter/session.mjs';
const p = {x:2,y:64,z:0};
class V { constructor(x,y,z){Object.assign(this,{x,y,z});} }
function bot() {
  const b = new EventEmitter();
  b._client = new EventEmitter(); b._client.state='play'; b.game={dimension:'overworld'};
  b.entity={position:new V(0,64,0)}; b.name='stone';
  b.registry={blocksByStateId:{0:{name:'air'},1:{name:'stone'},2:{name:'dirt'}}};
  b.blockAt=pos=>b.name===null?null:{position:pos,name:b.name};
  b.update=(name='air',location=p)=>{b.name=name;b._client.emit('block_change',{location,type:{air:0,stone:1,dirt:2}[name]??999});};
  return b;
}
function fixture({enabled=true,run}={}) {
  const actor=bot(), observer=bot(); let sequence=0, calls=0, closed=false;
  const bridge={
    secondView:enabled?createSecondView(actor,observer):null,
    observe:()=>({sessionId:'s',sequence:++sequence,connected:!closed,
      own:{pos:{x:0,y:64,z:0},hp:20,dead:false},gui:{type:'player_inventory'},inventory:[],near:[],view:[],entities:[],held:null}),
    inspectBlock:()=>({sessionId:'s',sequence:++sequence,pos:p,block:actor.name,visible:true,distance:2,eyeDistance:2}),
    inspectDrops:()=>[],
    port:{quarantined:false,async run(){calls++;actor.name='air';await run?.({actor,observer});return {status:'done',completion:'observed_effect',cleanup:'released',evidence:{target:{...p,block:'stone'}}};},async stop(){}},
    async close(){closed=true;},
  };
  const session=createWireSession({bridge,bodyId:'h_test',name:'[AI] Test',owner:{player:'p_test',data_class:'minor'},authorize:()=>true});
  const request=(method='mc.dig',deadline_s=1)=>({jsonrpc:'2.0',id:method,method,params:{body:'h_test',deadline_s,args:method==='mc.dig'?{...p,expectedBlock:'minecraft:stone'}:{}}});
  return {actor,observer,bridge,session,request,get calls(){return calls;}};
}
const tick=()=>new Promise(r=>setTimeout(r,30));
function released(f){assert.equal(f.observer._client.listenerCount('block_change'),0);assert.equal(f.actor.listenerCount('messagestr'),0);}

test('default profile unchanged; optimistic local air can complete without opt-in',async()=>{
  const f=fixture({enabled:false});assert.equal((await f.session.act(f.request())).status,'done');assert.equal(f.calls,1);
});
test('fresh exact-cell observer air AND existing local observed-effect checks complete',async()=>{
  const f=fixture({run:({observer})=>observer.update()});
  const result=await f.session.act(f.request());assert.equal(result.status,'done');assert.equal(result.code,'broken');assert.equal(f.calls,1);released(f);
});
test('optimistic local air with independent solid cannot report done or mutate twice',async()=>{
  const f=fixture({run:({observer})=>observer.update('stone')});
  const result=await f.session.act(f.request());assert.equal(f.actor.name,'air');assert.equal(f.observer.name,'stone');assert.equal(result.status,'failed');assert.deepEqual(result.evidence,{});assert.equal(f.calls,1);released(f);
});
for(const fault of ['missing','wrong-dimension','already-air'])test(`observer ${fault} at admission refuses without input`,async()=>{
  const f=fixture();if(fault==='missing')f.observer.name=null;if(fault==='wrong-dimension')f.observer.game.dimension='the_nether';if(fault==='already-air')f.observer.name='air';
  assert.equal((await f.session.act(f.request())).status,'failed');assert.equal(f.calls,0);released(f);
});
for(const fault of ['disconnect','dimension','replacement','refusal','missing'])test(`${fault} while awaiting confirmation fails closed, later air cannot revive it`,async()=>{
  const f=fixture();const pending=f.session.act(f.request());await tick();
  if(fault==='disconnect')f.observer.emit('end');
  if(fault==='dimension')f.observer.game.dimension='the_nether';
  if(fault==='replacement')f.observer.update('dirt');
  if(fault==='refusal')f.actor.emit('messagestr','blocked: human-block denied','system');
  if(fault==='missing')f.observer.name=null;
  await tick();f.observer.update();assert.equal((await pending).status,'failed');assert.equal(f.calls,1);released(f);
});
for(const fault of ['stale','wrong-cell'])test(`${fault} air does not confirm; original deadline wins`,async()=>{
  const f=fixture();if(fault==='stale'){f.observer.update();f.observer.name='stone';}
  const pending=f.session.act(f.request('mc.dig',1));await tick();if(fault==='wrong-cell')f.observer.update('air',{...p,x:3});
  const result=await pending;assert.equal(result.status,'timed_out');assert.equal(result.code,'deadline');f.observer.update();assert.equal(f.calls,1);released(f);
});
for(const fault of ['stop','close'])test(`${fault} cancels observer wait and ignores late answers`,async()=>{
  const f=fixture();const pending=f.session.act(f.request());await tick();
  if(fault==='stop')await f.session.act(f.request('mc.stop'));else await f.session.close();
  assert.equal((await pending).status,'cancelled');f.observer.update();assert.equal(f.calls,1);released(f);
});
test('independent air cannot replace local observed-effect checks',async()=>{
  for(const mode of ['receipt','local','inventory']) {
    const f=fixture({run:({observer})=>observer.update()});const original=f.bridge.port.run;
    f.bridge.port.run=async()=>{const r=await original();if(mode==='receipt')r.completion='settled';if(mode==='local')f.actor.name='stone';return r;};
    if(mode==='inventory'){const observe=f.bridge.observe;f.bridge.observe=()=>({...observe(),inventory:f.actor.name==='air'?[{slot:9,name:'dirt',count:1}]:[]});}
    assert.notEqual((await f.session.act(f.request())).status,'done');assert.equal(f.calls,1);released(f);
  }
});
test('same actor or protocol connection is not an independent observer',()=>{
  const a=bot(),b=bot();assert.throws(()=>createSecondView(a,a),/separate/);b._client=a._client;assert.throws(()=>createSecondView(a,b),/separate/);
});
