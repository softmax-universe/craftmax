import test from 'node:test';
import assert from 'node:assert/strict';
import {step,initialMemory} from '../../minds/core/index.js';
import {pruneMineQueue,driveMine,shellSnapshot,assertShell} from '../conformance/mine-fixture.mjs';

function shellOwner(blockAt) {
 class V {constructor(x,y,z){Object.assign(this,{x,y,z});}}
 return {o:{bot:{entity:{position:new V(0,78,0)},blockAt}},r:{run:async command=>command.startsWith('clone ')?'cloned':'Test passed'}};
}
const shellBox={min:{x:0,y:78,z:0},max:{x:0,y:78,z:0}};
const stone={name:'stone',getProperties:()=>({})};
test('mine shell snapshot waits for every chunk, retaining solids, air and properties',async()=>{
 let ready=false,clones=0;
 const f=shellOwner(p=>p.x===-1&&!ready?null:p.y===77?stone:{name:'air',getProperties:()=>({fixture:'observed'})});
 f.r.run=async()=>{assert.equal(ready,true,'must not clone an incomplete owner baseline');clones++;return 'cloned';};
 const pending=shellSnapshot(f,shellBox);
 const timer=setTimeout(()=>{ready=true;},75);
 try {
  const snapshot=await pending;
  assert.equal(clones,1);assert.equal(snapshot.owner.length,26);assert.equal(snapshot.planes.length,6);
  assert.deepEqual(snapshot.owner.find(({pos})=>pos.x===-1&&pos.y===77&&pos.z===-1).block,{name:'stone',properties:{}});
  assert.deepEqual(snapshot.owner.find(({pos})=>pos.y===79).block,{name:'air',properties:{fixture:'observed'}});
 } finally {clearTimeout(timer);}
});
test('mine shell snapshot fails closed when a chunk never arrives',async()=>{
 let clones=0;const f=shellOwner(()=>null);f.r.run=async()=>{clones++;return 'cloned';};
 await assert.rejects(shellSnapshot(f,shellBox),/observation did not converge/);
 assert.equal(clones,0);
});
test('mine shell comparison waits for reloaded owner blocks, never accepting missing as air',async()=>{
 let ready=true;const f=shellOwner(()=>ready?stone:null);
 const snapshot=await shellSnapshot(f,shellBox);ready=false;
 const timer=setTimeout(()=>{ready=true;},75);
 try {await assertShell(f,snapshot);} finally {clearTimeout(timer);}
});
test('mine host discards unsent dig on newly observed hazard, keeping stop before question',()=>{
 const body='host',p={x:0,y:78,z:0};let memory=initialMemory(body),queue=[];
 const feed=e=>{const out=step({body,...e},memory);memory=out.memory;queue.push(...out.actions);pruneMineQueue(queue,memory);};
 const receipt=(code,evidence)=>{const a=queue.shift();feed({kind:'mc.result',correlation_id:a.correlation_id,payload:{status:'done',code,evidence}});};
 feed({kind:'mine.context',payload:{claim:{min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7}},pos:{x:0,y:81,z:0}}});
 feed({kind:'job.start',payload:{id:'mine',kind:'mine',params:{box:{min:p,max:p}}}});
 receipt('queried',{what:'inventory',inventory:[]});receipt('queried',{what:'nearest_blocks',blocks:[{pos:p,block:'minecraft:dirt'}]});
 receipt('arrived',{pos:{x:0,y:81,z:0}});receipt('queried',{what:'nearest_blocks',blocks:[{pos:p,block:'minecraft:dirt'}]});
 assert.equal(queue[0].kind,'mc.dig');
 feed({kind:'mc.state',payload:{pos:{x:0,y:81,z:0},scan:[{pos:{...p,x:1},block:'minecraft:water'}]}});
 assert.deepEqual(queue.map(a=>a.kind),['mc.stop','mc.reply']);assert.equal(memory.job.status,'needs-help');
});
test('actual mine host dispatches stop while dig is unresolved, then fences its late receipt',async()=>{
 const body='host',p={x:0,y:78,z:0},pos={x:0,y:81,z:0},sent=[];
 let releaseDig,releaseStop,stopSeen,digReleased=false;
 const stopped=new Promise(resolve=>{stopSeen=resolve;});
 const c={inbox:[],violations:[],act:async(kind,_body,_payload)=>{
   sent.push(kind);
   const result=(code,evidence={})=>({result:{status:'done',code,evidence}});
   if(kind==='mc.query') return _payload.what==='inventory'?result('queried',{what:'inventory',inventory:[]}):result('queried',{what:'nearest_blocks',blocks:[{pos:p,block:'minecraft:dirt'}]});
   if(kind==='mc.goto') return result('arrived',{pos});
   if(kind==='mc.dig') {
     c.inbox.push({method:'mc.state',params:{body,data:{pos,scan:[{pos:{...p,x:1},block:'minecraft:lava'}]}}});
     return new Promise(resolve=>{releaseDig=()=>{digReleased=true;resolve({result:{status:'interrupted',code:'stopped',evidence:{}}});};});
   }
   if(kind==='mc.stop') {
     assert.equal(digReleased,false,'stop must dispatch before releasing dig');stopSeen();
     return new Promise(resolve=>{releaseStop=()=>resolve(result('stopped'));});
   }
   if(kind==='mc.reply') return result('replied');
   throw new Error(`unexpected ${kind}`);
 }};
 const run=driveMine({body,c,claim:{min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7}},startState:{pos,scan:[]}},{box:{min:p,max:p}});
 const timeout=setTimeout(()=>{releaseDig?.();releaseStop?.();},1000);
 try {
   await stopped;
   assert.equal(digReleased,false);
   releaseDig();
   await new Promise(resolve=>setTimeout(resolve,20));
   assert.equal(sent.includes('mc.reply'),false,'question must wait for successful stop receipt');
   releaseStop();
   const out=await run;
   assert.equal(out.memory.job.status,'needs-help');assert.equal(out.memory.stop,null);
   assert.equal(out.memory.job.cleared,0);assert.equal(out.remaining.size,1);
   assert.deepEqual(sent,['mc.query','mc.query','mc.goto','mc.query','mc.dig','mc.stop','mc.reply']);
 } finally {clearTimeout(timeout);releaseDig?.();releaseStop?.();await run;}
});
