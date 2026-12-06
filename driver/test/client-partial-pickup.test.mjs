import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createBodyBridge} from '../../client-adapter/body-bridge.mjs';
for(const variant of ['partial','gone','changed-type','unchanged','collect']) test(`pickup ${variant} uses observed entity custody without inventing animation`,async t=>{
 const bot=new EventEmitter();bot.entity={id:1};bot._client=new EventEmitter();
 let name='dirt',count=3;
 bot.entities={2:{getDroppedItem:()=>({name,count})}};
 const upstream={attachToolkit:async()=>({pf:{}}),createBody:()=>({running:false,unwound:true}),observe:()=>({connected:true,own:{dead:false}})};
 const bridge=await createBodyBridge(bot,upstream,{events:{}});t.after(()=>bridge.close());
 bridge.port.run=async()=>{
   if(variant==='partial') count=2;
   if(variant==='gone') delete bot.entities[2];
   if(variant==='changed-type') {name='stone';count=2;}
   if(variant==='collect') {bot._client.emit('collect',{collectorEntityId:1,collectedEntityId:2,pickupItemCount:3});delete bot.entities[2];}
   return {status:'done',cleanup:'released'};
 };
 const result=await bridge.runPickup('pickup',{}, {dropIds:[2]});
 assert.deepEqual(result.collected,variant==='partial'?[{id:2,item:'minecraft:dirt',count:1}]:variant==='collect'?[{id:2,item:'minecraft:dirt',count:3}]:[]);
 assert.equal(bot._client.listenerCount('collect'),0);
});
