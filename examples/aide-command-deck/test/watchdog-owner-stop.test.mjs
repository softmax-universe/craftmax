import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { NativeProduct } from '../native-product.mjs';
import { progressEvidence, startWatchdog } from '../watchdog.mjs';
import { Sidecar } from '../sidecar.mjs';

test('lost post-dispatch receipts break the zero streak',async t=>{
  const sidecar=new Sidecar();sidecar.pinThread('thread');
  sidecar.emit('task.update',{tasks:[{id:'task',status:'in_progress',conversation_id:'thread'}],goals:[]});
  let calls=0;
  const w=startWatchdog({sidecar,body:'body',pause:async()=>{calls++;return {paused:true};},schedule:()=>0,unschedule:()=>{}});
  t.after(()=>w.close());
  const lost={source:'local',result:{status:'cancelled',code:'disconnected'}};
  assert.equal(progressEvidence(lost),'unknown');
  for(let i=0;i<29;i++)sidecar.emit('action.result',{id:String(i),task_id:'task',body:'body',receipt:i===14?lost:{source:'adapter',result:{status:'rejected',code:'not_in_claim'}}});
  await w.tick();assert.equal(calls,0);
});

for(const scopedPaused of [false,true])test(`bare owner Stop dispatches during a scoped watchdog barrier (${scopedPaused})`,async()=>{
  const connector=new EventEmitter(),route={server:'paper',generation:1};
  connector.routes=new Map([['body',route]]);
  const calls=[];
  connector.act=async(op,body,args,options)=>{
    assert.equal(options.admit()(),true);
    calls.push({op,body,args});
    return {source:'adapter',result:{status:'done',code:'stopped'}};
  };
  let resolve;
  const product={connector,body:'body',route,live:true,pauseStopEpoch:'epoch',pausing:new Promise(r=>{resolve=r;})};
  const authority={route,admit:()=>true};
  const a=NativeProduct.prototype.pause.call(product,authority,{explicit:true});
  const b=NativeProduct.prototype.pause.call(product,authority,{explicit:true});
  assert.equal(a,b);
  await new Promise(setImmediate);
  assert.deepEqual(calls,[{op:'mc.stop',body:'body',args:{}}]);
  resolve({paused:scopedPaused});
  assert.equal((await a).paused,scopedPaused);
  assert.equal(product.ownerPausing,undefined);
});
