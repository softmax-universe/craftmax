import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {installWindowReconciliation} from '../../client-adapter/window-reconciliation.mjs';
function rig(){
 const bot={_client:new EventEmitter()},kernel={},sent=[];
 bot._client.write=(name,p)=>sent.push([name,p]);
 bot.clickWindow=(...args)=>bot.cleanup(...args);
 const transaction=installWindowReconciliation(bot,kernel),window={id:1};
 const dirt={itemId:1,itemCount:5,components:[],removeComponents:[]};
 const click=()=>bot._client.write('window_click',{windowId:1,changedSlots:[{location:0,item:null}],cursorItem:dirt});
 const reconcile=denied=>bot._client.emit('window_items',{windowId:1,items:[denied?dirt:null],carriedItem:denied?null:dirt});
 return {bot,kernel,sent,transaction,window,click,reconcile};
}
test('native click correction stops a sequential transfer before any continuation packet',async()=>{
 const f=rig();
 await assert.rejects(f.transaction(f.window,async()=>{f.click();f.reconcile(true);f.click();}),/diverged/);
 assert.equal(f.sent.length,1);assert.notEqual(f.kernel.fenced,true);
});
test('unreconciled native click fences actor reuse and never sends another packet',async()=>{
 const f=rig();
 await assert.rejects(f.transaction(f.window,async()=>{f.click();f.click();}),/diverged/);
 assert.equal(f.sent.length,1);assert.equal(f.kernel.fenced,true);
});
test('matching first snapshot never suppresses a later correction before continuation',async()=>{
 const f=rig();
 await assert.rejects(f.transaction(f.window,async()=>{f.click();f.reconcile(false);f.reconcile(true);f.click();}),/diverged/);
 assert.equal(f.sent.length,1);assert.notEqual(f.kernel.fenced,true);
});
test('authoritative matching snapshots permit subsequent real clicks only after reconciliation',async()=>{
 const f=rig();
 await f.transaction(f.window,async()=>{f.click();f.reconcile(false);f.click();f.reconcile(false);});
 assert.equal(f.sent.length,2);assert.equal(f.kernel.windowTransaction,null);assert.notEqual(f.kernel.fenced,true);
});
test('cancelled executor cannot issue a real native continuation',async()=>{
 const f=rig();
 await assert.rejects(f.transaction(f.window,async()=>{f.click();f.reconcile(false);f.bot.interrupt_code=true;f.click();}),/diverged/);
 assert.equal(f.sent.length,1);
});
for(const kind of ['mutated','cancelled','replaced','unsettled']) test(`first-click ${kind} cursor cleanup never resumes the transfer`,async()=>{
 const f=rig(),w=f.window;w.inventoryStart=27;w.slots=[null];w.selectedItem={name:'stone',count:7};w.updateSlot=(i,s)=>{w.slots[i]=s;};f.bot.currentWindow=w;
 const block={position:{x:4,y:78,z:0}};
 f.bot.cleanup=async(slot)=>{
   assert.equal(slot,0);
   f.bot._client.write('window_click',{windowId:1,slot,changedSlots:[{location:0,item:{itemId:2,itemCount:7}}],cursorItem:null});
   w.selectedItem=null;
   f.bot._client.emit('window_items',{windowId:1,items:[{itemId:2,itemCount:7}],carriedItem:null});
 };
 await assert.rejects(f.transaction(w,async()=>{
   f.bot._client.write('window_click',{windowId:1,slot:0,changedSlots:[{location:0,item:null}],cursorItem:{itemId:1,itemCount:32}});
   if(kind!=='unsettled') f.bot._client.emit('window_items',{windowId:1,items:[null],carriedItem:{itemId:2,itemCount:7}});
   if(kind==='replaced') f.bot._client.emit('block_change',{location:block.position});
   if(kind==='cancelled') f.bot.interrupt_code=true;
   throw new Error('transfer stopped');
 },block),/transfer stopped/);
 assert.equal(f.sent.length,['replaced','unsettled'].includes(kind)?1:2);
 assert.equal(!!f.kernel.fenced,['replaced','unsettled'].includes(kind));
 if(kind==='unsettled') assert.throws(()=>f.click(),/diverged/);
});
test('exception before the write hook restores authoritative cursor before returning it',async()=>{
 const f=rig(),w=f.window;w.inventoryStart=27;w.slots=Array(28).fill(null);w.updateSlot=(i,s)=>{w.slots[i]=s;};f.bot.currentWindow=w;
 f.bot.cleanup=async slot=>{
   assert.equal(w.selectedItem.count,32);assert.equal(w.slots[27],null);
   w.slots[slot]=w.selectedItem;w.selectedItem=null;
   f.bot._client.write('window_click',{windowId:1,slot,changedSlots:[{location:0,item:{itemId:1,itemCount:32}}],cursorItem:null});
   f.bot._client.emit('window_items',{windowId:1,items:[{itemId:1,itemCount:32}],carriedItem:null});
 };
 await assert.rejects(f.transaction(w,async()=>{
   w.selectedItem={name:'dirt',count:32};
   f.bot._client.write('window_click',{windowId:1,slot:0,changedSlots:[{location:0,item:null}],cursorItem:{itemId:1,itemCount:32}});
   f.bot._client.emit('window_items',{windowId:1,items:[null],carriedItem:{itemId:1,itemCount:32}});
   w.selectedItem=null;w.slots[27]={name:'dirt',count:32};
   throw new Error('primitive cancelled before write');
 }),/primitive cancelled/);
 assert.equal(f.sent.length,2);assert.equal(w.slots[0].count,32);assert.equal(w.selectedItem,null);assert.notEqual(f.kernel.fenced,true);
});
for(const kind of ['closed','occupied','multiple']) test(`unresolved ${kind} cursor permanently fences actor reuse`,async()=>{
 const f=rig(),w=f.window;w.inventoryStart=27;w.slots=[null];w.updateSlot=(i,s)=>{w.slots[i]=s;};f.bot.currentWindow=w;
 await assert.rejects(f.transaction(w,async()=>{
   w.selectedItem={name:'dirt',count:32};
   const click=()=>f.bot._client.write('window_click',{windowId:1,slot:0,changedSlots:[{location:0,item:null}],cursorItem:{itemId:1,itemCount:32}});
   const ack=()=>f.bot._client.emit('window_items',{windowId:1,items:[null],carriedItem:{itemId:1,itemCount:32}});
   click();ack();
   if(kind==='closed') f.bot.currentWindow=null;
   if(kind==='multiple') {click();ack();}
   if(kind==='occupied') {w.slots[0]={name:'stone',count:7};ack();}
   throw new Error('cancelled unresolved transfer');
 }),/cancelled unresolved/);
 assert.equal(f.kernel.fenced,true);assert.equal(f.kernel.windowTransaction,null);assert.throws(()=>f.click(),/diverged/);
});

test('refused unsent prediction is rewound from the actual server snapshot before cursor return',async()=>{
 const f=rig(),w=f.window;
 w.slots=Array(28).fill(null);w.inventoryStart=27;w.updateSlot=(i,s)=>{w.slots[i]=s;};f.bot.currentWindow=w;
 f.bot.cleanup=async slot=>{
   assert.equal(w.selectedItem.count,7);assert.equal(w.slots[27],null);
   f.bot._client.write('window_click',{windowId:1,slot,changedSlots:[{location:0,item:{itemId:2,itemCount:7}}],cursorItem:null});
   w.selectedItem=null;w.slots[0]={name:'stone',count:7};
   f.bot._client.emit('window_items',{windowId:1,items:[{itemId:2,itemCount:7}],carriedItem:null});
 };
 await assert.rejects(f.transaction(w,async()=>{
   f.bot._client.write('window_click',{windowId:1,slot:0,changedSlots:[{location:0,item:null}],cursorItem:{itemId:1,itemCount:32}});
   // Match, then correct in the same burst: cleanup must use the later frame.
   w.selectedItem={name:'dirt',count:32};
   f.bot._client.emit('window_items',{windowId:1,items:[null],carriedItem:{itemId:1,itemCount:32}});
   w.selectedItem={name:'stone',count:7};
   f.bot._client.emit('window_items',{windowId:1,items:[null],carriedItem:{itemId:2,itemCount:7}});
   w.selectedItem.count=6;w.slots[27]={name:'stone',count:1};
   f.bot._client.write('window_click',{windowId:1,slot:27});
 }),/diverged/);
 assert.equal(f.sent.length,2);assert.equal(w.slots[0].count,7);assert.equal(w.slots[27],null);assert.notEqual(f.kernel.fenced,true);
});
