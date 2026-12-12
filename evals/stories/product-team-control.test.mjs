import test from 'node:test';
import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import {withTeamHost} from './product-team-control.mjs';
import {TeamMindHost} from '../../driver/src/team-host.mjs';
const tick=()=>new Promise(r=>setImmediate(r));
for(const when of ['before','pending','resolved','failed'])test(`collector closes/removes abort listener: ${when}`,async()=>{
 const ac=new AbortController();let closed=0,started=0;
 const host={close(){closed++;}};
 if(when==='before')ac.abort(Error('cancelled'));
 const p=withTeamHost(host,ac.signal,()=>{started++;if(when==='pending')return new Promise(()=>{});if(when==='failed')throw Error('failure');return 7;});
 if(when==='pending'){await tick();ac.abort(Error('cancelled'));}
 if(['before','pending'].includes(when))await assert.rejects(p,/cancelled/);
 else if(when==='failed')await assert.rejects(p,/failure/);else assert.equal(await p,7);
 assert.ok(closed>=1);assert.equal(getEventListeners(ac.signal,'abort').length,0);assert.equal(started,when==='before'?0:1);
});
test('real TeamMindHost unavailable source wait and permanently pending delivery are abort-bounded',async()=>{
 for(const pending of [false,true]){
 const ac=new AbortController(),custody={},body='body';let calls=0,waiting=false;
 const host=new TeamMindHost({context:()=>({custody,owner:'owner',policy:{data_class:'minor',owner_online:true,reply_allowed:true,reply_chars:{minor:120,adult:320}},pos:{x:0,y:78,z:0},ops:['mc.goto','mc.query','mc.view_container','mc.take','mc.place','mc.stop','mc.reply'],capabilities:{moves:'fly',inventory_stacks:1}}),
  params:{source:{x:-6,y:78,z:6},shape:'hut',origin:{x:0,y:78,z:0},size:{width:5,depth:5,height:3},block:'minecraft:oak_planks'},helpers:[{body,claim:{min:{x:-8,y:0,z:-8},max:{x:7,y:100,z:7}},reach:4}],
  deliver:async a=>{
   calls++;if(pending)return new Promise(()=>{});let code,evidence;
   if(a.kind==='mc.query'){code='queried';evidence=a.payload.what==='inventory'?{what:'inventory',inventory:[]}:{what:'nearest_blocks',blocks:Array.from({length:49},(_,i)=>({pos:{x:i%7-1,y:77,z:Math.floor(i/7)-1},block:'minecraft:stone'}))};}
   else if(a.kind==='mc.goto'){code='arrived';evidence={pos:a.payload};}
   else if(a.kind==='mc.view_container'){code='container_viewed';evidence={items:[]};}
   else if(a.kind==='mc.reply'){assert.match(a.payload.text,/waiting for materials/);waiting=true;code='shown';evidence={shown:a.payload.text,moderation:'passed'};}
   else throw Error(`unexpected physical work ${a.kind}`);
   return {kind:'mc.result',body,correlation_id:a.correlation_id,payload:{status:'done',code,evidence}};
  }});
 const p=withTeamHost(host,ac.signal,()=>host.start());
 for(let n=0;n<100&&(pending?!calls:!waiting);n++)await tick();
 assert.ok(calls>0);if(!pending){assert.equal(waiting,true);assert.equal(host.snapshot().status,'running');}
 ac.abort(Error('stock wait cancelled'));
 await assert.rejects(Promise.race([p,new Promise((_,r)=>{const t=setTimeout(()=>r(Error('unbounded abort')),200);t.unref();})]),/stock wait cancelled/);
 const n=calls;await new Promise(r=>setTimeout(r,25));assert.equal(calls,n);
 assert.equal(getEventListeners(ac.signal,'abort').length,0);
 }
});
