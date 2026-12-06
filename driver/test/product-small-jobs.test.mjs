// Unit-only receipts; actual story proof is separate.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {SmallJobsHost,GuardMindHost} from '../src/mind-hosts.mjs';
import {OwnerTextGate} from '../../minds/reply-filter/owner.js';
import {grantHostText} from '../../minds/reply-filter/provenance.js';
const sleep=()=>new Promise(r=>setImmediate(r));
async function until(fn){for(let i=0;i<100;i++){if(fn())return;await sleep();}throw Error('did not settle');}
for(const dataClass of ['minor','adult'])test(`guard retains visit latches and exact owner-gated report ${dataClass}`,async t=>{
 const f=fixture(t,dataClass),h=new GuardMindHost({...f.options,claim:f.claim[0]});let seq=0;
 const state=entities=>h.receive({method:'mc.state',params:{body:'h_small',seq:++seq,data:{owner:{online:true},entities}}},f.c.custody);
 const visitor={kind:'minecraft:player',player:'p_visitor',pos:{x:1,y:78,z:1}};
 state([visitor]);state([]);state([visitor]);await h.flush();
 assert.deepEqual(f.lines,['Someone entered your claim.']);
 state([{...visitor,pos:{x:20,y:78,z:1}}]);state([visitor]);await h.flush();
 assert.equal(f.lines.length,2);
 f.c.custody='new:2';state([{...visitor,pos:{x:20,y:78,z:1}}]);state([visitor]);await h.flush();assert.equal(f.lines.length,2);
});
function fixture(t,dataClass){
 const root=fs.mkdtempSync(path.join(tmpdir(),'small-product-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const c={owner:'p_owner',custody:'private:1',available:true,pos:{x:0,y:80,z:0},deadline_s_max:10,
   ops:['mc.reply','mc.query','mc.goto','mc.dig','mc.stop','mc.give'],policy:{data_class:dataClass,owner_online:true,reply_allowed:true,reply_chars:{minor:512,adult:512}}};
 const claim=[{min:{x:-8,y:60,z:-8},max:{x:8,y:100,z:8}}],sent=[],lines=[],gate=new OwnerTextGate(root,c.owner);let held=0;
 const receipt=(a,code,evidence={})=>({kind:'mc.result',body:a.body,correlation_id:a.correlation_id,payload:{status:'done',code,evidence}});
 const deliver=async(a,custody,admit)=>{
   assert.equal(custody,c.custody);assert.equal(admit(),true);sent.push(a);
   if(a.kind==='mc.reply'){
     const grant=grantHostText(root,a,c);
     try{const out=await gate.send(grant.action,()=>c,async wire=>{lines.push(wire.payload.text);return receipt(wire,'shown',{shown:wire.payload.text,moderation:'passed'});});assert.equal(out.decision,'allow');return {...out.receipt,correlation_id:a.correlation_id};}
     finally{grant.release();}
   }
   if(a.kind==='mc.query')return receipt(a,'queried',a.payload.what==='inventory'?{what:'inventory',inventory:held?[{item:'minecraft:oak_log',count:held}]:[]}
     :{what:'nearest_blocks',blocks:held?[]:[{pos:{x:1,y:78,z:1},block:'minecraft:oak_log'}]});
   if(a.kind==='mc.goto')return receipt(a,'arrived',{pos:{x:a.payload.x??0,y:a.payload.y??80,z:a.payload.z??0}});
   if(a.kind==='mc.dig'){held++;return receipt(a,'broken',{changed:[{pos:{x:1,y:78,z:1},from:'minecraft:oak_log',to:'minecraft:air'}]});}
   if(a.kind==='mc.give'){const n=Math.min(held,a.payload.count);held-=n;return receipt(a,'given',{item:a.payload.item,given:n});}
   if(a.kind==='mc.stop')return receipt(a,'stopped');
   throw Error(`unexpected ${a.kind}`);
 };
 return {c,claim,sent,lines,receipt,deliver,options:{body:'h_small',context:()=>c,claim,deliver}};
}
for(const dataClass of ['minor','adult'])for(const kind of ['collect','come','wait'])test(`${kind} reviewed product feedback ${dataClass}`,async t=>{
 const f=fixture(t,dataClass),h=new SmallJobsHost(f.options);assert.equal(f.sent.length,0,'setup must not start idle follow');
 assert.deepEqual(h.start({kind,params:kind==='collect'?{block:'minecraft:oak_log',count:2}:{}}),{disposition:'admitted'});
 await until(()=>f.lines.length===1);
 assert.equal(h.snapshot().job.status,'done');
 assert.deepEqual(f.lines,[kind==='collect'?'I collected 1 of 2 oak_log. That is all I could collect from the visible blocks in your claim.':kind==='come'?'I am here.':'I will wait here.']);
 h.close();
});
for(const dataClass of ['minor','adult'])test(`follow renewal and wait preemption ${dataClass}`,async t=>{
 const f=fixture(t,dataClass);f.c.ops.push('mc.follow');let h,release;
 h=new SmallJobsHost({...f.options,deliver:async(a,c,admit)=>{
   if(a.kind==='mc.follow'){
     assert.equal(admit(),true);f.sent.push(a);
     const count=f.sent.filter(a=>a.kind==='mc.follow').length;
     if(count<3)return f.receipt(a,'deadline_reached',{pos:{x:0,y:80,z:0}});
     return new Promise(r=>{release=()=>r(f.receipt(a,'deadline_reached',{pos:{x:0,y:80,z:0}}));});
   }
   const out=await f.deliver(a,c,admit);if(a.kind==='mc.stop')release();return out;
 }});
 h.start({kind:'follow',params:{}});await until(()=>!!release);
 assert.equal(h.snapshot().job.status,'running');h.start({kind:'wait',params:{}});
 await until(()=>f.lines.includes('I will wait here.'));
 assert.equal(f.sent.filter(a=>a.kind==='mc.follow').length,3);
 assert.deepEqual(f.lines,['I will follow you at a distance of 3 blocks.','I will wait here.']);
 assert.equal(h.snapshot().pending,null);h.close();
});
test('closing completed collection fences a late follow receipt before grading stop',async t=>{
 const f=fixture(t,'minor');f.c.ops.push('mc.follow');let release;
 const h=new SmallJobsHost({...f.options,deliver:async(a,c,admit)=>{
   if(a.kind==='mc.follow') { assert.equal(admit(),true);f.sent.push(a);return new Promise(r=>{release=()=>r(f.receipt(a,'deadline_reached',{pos:{x:0,y:80,z:0}}));}); }
   return f.deliver(a,c,admit);
 }});
 h.start({kind:'collect',params:{block:'minecraft:oak_log',count:2}});
 await until(()=>!!release);assert.equal(h.snapshot().job.status,'done');h.close();release();await sleep();await sleep();
 assert.equal(f.sent.filter(a=>a.kind==='mc.follow').length,1);
});
for(const dataClass of ['minor','adult'])for(const op of ['mc.query','mc.goto','mc.dig','mc.give','mc.reply','mc.stop'])test(`collection rejects missing ${op} before mutation ${dataClass}`,async t=>{
 const f=fixture(t,dataClass);f.c.ops=f.c.ops.filter(x=>x!==op);
 const h=new SmallJobsHost(f.options);
 assert.throws(()=>h.start({kind:'collect',params:{block:'minecraft:oak_log',count:2}}),/missing required small-job capability/);
 await sleep();assert.deepEqual(f.sent,[]);assert.equal(h.snapshot().job,null);h.close();
});
test('collection will not approach above the trusted claim, even when the target itself is inside',async t=>{
 const f=fixture(t,'minor');f.claim[0].max.y=78;
 const h=new SmallJobsHost(f.options);h.start({kind:'collect',params:{block:'minecraft:oak_log',count:2}});
 await until(()=>f.lines.length===1);assert.match(f.lines[0],/^I collected 0 of 2/);
 assert.equal(f.sent.some(a=>a.kind==='mc.dig'),false);
 assert.equal(f.sent.some(a=>a.kind==='mc.goto'&&Number.isInteger(a.payload.y)),false);h.close();
});
