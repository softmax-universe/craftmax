import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {componentData,supportedComponents,uniformComponents,componentDelta,preserveWindowComponents} from '../../client-adapter/components.mjs';
import {createWireSession} from '../../client-adapter/session.mjs';
// Exercise real Item/Window/codec implementations from the installed driver.
// Unit CI must not require an unlisted sibling checkout. The physical conformance
// run independently exercises the pinned actor's factory and dependencies.
const require=createRequire(import.meta.url);
const registry=require('prismarine-registry')('1.21.8');
const Item=require('prismarine-item')(registry),windows=require('prismarine-windows')(registry);
const components=[{type:'custom_name',data:{type:'string',value:'keepsake'}}];
const named=(count=3)=>Item.fromNotch({itemId:registry.itemsByName.dirt.id,itemCount:count,components:structuredClone(components),removeComponents:[]});
const data=()=>({components:structuredClone(components),removedComponents:[]});
const click=(w,slot,mouseButton)=>w.acceptClick({slot,mouseButton,mode:0,item:w.slots[slot]});

test('native right-click empty-slot prediction and split retain the exact source components',()=>{
 const w=windows.createWindow(1,'minecraft:generic_9x3','Barrel');preserveWindowComponents(w);
 w.updateSlot(0,named());click(w,0,0);click(w,27,1);
 assert.equal(w.slots[27].count,1);assert.equal(w.selectedItem.count,2);
 assert.deepEqual(componentData(w.slots[27]),data());
 assert.deepEqual(Item.toNotch(w.slots[27]).components,components);
 click(w,27,1);click(w,0,0); // take two, return the remainder
 assert.equal(w.slots[27].count,2);assert.equal(w.slots[0].count,1);
 click(w,27,1); // split creates a new native Item
 assert.deepEqual(componentData(w.selectedItem),data());
 assert.equal(w.selectedItem.componentMap.get('custom_name').data.value,'keepsake');
 w.selectedItem.components[0].data.value='changed';
 assert.equal(w.slots[27].components[0].data.value,'keepsake');
 assert.equal(w.slots[0].components[0].data.value,'keepsake');
});

test('native take/store prediction roundtrip serializes components through the real protocol codec',()=>{
 const w=windows.createWindow(1,'minecraft:generic_9x3','Barrel');preserveWindowComponents(w);
 w.updateSlot(0,named());click(w,0,0);click(w,27,1);click(w,27,1);click(w,0,0);
 click(w,27,0);click(w,0,0);
 assert.equal(w.selectedItem,null);assert.equal(w.slots[27],null);assert.equal(w.slots[0].count,3);
 const protocol=require('minecraft-protocol');
 // 1.21.8 clicks carry component hashes, while authoritative window_items
 // carries full data. Test the actual server-frame codec, not a fictitious click.
 const serializer=protocol.createSerializer({state:'play',isServer:true,version:'1.21.8'});
 const parser=protocol.createDeserializer({state:'play',isServer:false,version:'1.21.8'});
 const packet={name:'window_items',params:{windowId:1,stateId:2,items:w.slots.map(s=>Item.toNotch(s)),carriedItem:Item.toNotch(null)}};
 const decoded=parser.parsePacketBuffer(serializer.createPacketBuffer(packet)).data;
 assert.deepEqual(decoded.params.items[0].components,components);
 assert.deepEqual(componentData(Item.fromNotch(decoded.params.items[0])),data());
});

test('profile admits literal custom names only and refuses ambiguous native type-only transfers',()=>{
 assert.equal(supportedComponents(named()),true);
 assert.equal(supportedComponents({components:[{type:'custom_name',data:{type:'compound',value:{text:{type:'string',value:'keepsake'}}}}]}),true);
 for(const s of [{components:[{}]},{nbt:{}},{components:[{type:'max_stack_size',data:1}]},{removedComponents:[{type:'custom_name'}]},{components:[{type:'custom_name',data:{type:'compound',value:{selector:{type:'string',value:'@a'}}}}]}]) assert.equal(supportedComponents(s),false);
 const other=named();other.components[0].data.value='different';
 assert.equal(uniformComponents([named(),named()]),true);
 assert.equal(uniformComponents([named(),other]),false);
 assert.equal(uniformComponents([named(),new Item(registry.itemsByName.dirt.id,1)]),false);
});

test('component delta rejects name loss/substitution despite equal material counts',()=>{
 const before=[{item:'minecraft:dirt',count:3,...data()}];
 assert.equal(componentDelta(before,[{item:'minecraft:dirt',count:1,...data()}],'minecraft:dirt',-2,before[0]),true);
 assert.equal(componentDelta([],[{item:'minecraft:dirt',count:2}],'minecraft:dirt',2,before[0]),false);
 const wrong=data();wrong.components[0].data.value='not-keepsake';
 assert.equal(componentDelta([],[{item:'minecraft:dirt',count:2,...wrong}],'minecraft:dirt',2,before[0]),false);
});

function fixture({lose=false,unsupported=false,mixed=false,swap=false}={}) {
 const p={x:2,y:64,z:0},item='minecraft:dirt';let transfers=0;
 const o={sessionId:'s',sequence:1,connected:true,own:{pos:{x:.5,y:64,z:.5},hp:20,dead:false},gui:{type:'player_inventory'},inventory:[],held:null,near:[],entities:[]};
 let items=[{slot:0,item,count:3,...data()}];
 if(unsupported) items[0].components=[{type:'max_stack_size',data:1}];
 if(mixed) items.push({slot:1,item,count:1});
 const bridge={port:{quarantined:false,stop:async()=>{}},observe:()=>({...structuredClone(o),sequence:++o.sequence}),close:async()=>{},
 inspectBlock:()=>({pos:p,block:'barrel',sessionId:'s',sequence:++o.sequence,visible:true,distance:1.6,grounded:true,single:true}),
 runContainer:async(id,op,args,options)=>{
   if(op!=='mc.view_container') {
     const raw=items.map(s=>({name:'dirt',count:s.count,...componentData(s)}));
     if(swap) raw[0].components[0].data.value='changed-between-open';
     const w={inventoryStart:27,slots:raw};
     if(!options.validateWindow(w,{position:p})) return {receipt:{status:'failed',cleanup:'released'},size:27,items:structuredClone(items)};
     transfers++;
     if(op==='mc.take') {items[0].count-=args.count;o.inventory=[{slot:36,name:'dirt',count:args.count,...(lose?{}:data())}];o.held={name:'dirt',count:args.count};}
     else {items[0].count+=args.count;o.inventory=[];o.held=null;}
   }
   return {receipt:{status:'done',cleanup:'released'},size:27,items:structuredClone(items)};
 }};
 const s=createWireSession({bridge,bodyId:'h_lab',name:'[AI] Lab',owner:{player:'p_owner',data_class:'minor'},authorize:()=>true});
 return {s,get transfers(){return transfers;},request:(method,id)=>({jsonrpc:'2.0',id,method,params:{body:'h_lab',deadline_s:2,args:{...p,item,count:2}}})};
}

test('wire session admits named roundtrip but proves component-bearing opposite deltas',async()=>{
 const f=fixture();
 assert.equal((await f.s.act(f.request('mc.take','take'))).code,'taken');
 assert.equal((await f.s.act(f.request('mc.store','store'))).code,'stored');
 assert.equal(f.transfers,2);
 const lost=fixture({lose:true});assert.equal((await lost.s.act(lost.request('mc.take','loss'))).code,'interrupted');
});
for(const variant of ['unsupported','mixed','swap']) test(`wire session rejects ${variant} components without a transfer`,async()=>{
 const f=fixture({[variant]:true});const result=await f.s.act(f.request('mc.take',variant));
 assert.notEqual(result.code,'taken');assert.equal(f.transfers,0);
});
