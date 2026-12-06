// Synthetic unit receipts are not Paper story/moderator evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {DirectMindHost,MemoryHost} from '../src/mind-hosts.mjs';
import {OwnerTextGate} from '../../minds/reply-filter/owner.js';
import {grantHostText} from '../../minds/reply-filter/provenance.js';
const body='h_mine',target={x:0,y:78,z:0},pos={x:0,y:81,z:0};
const claim={min:{x:-8,y:60,z:-8},max:{x:8,y:100,z:8}};
const job=()=>({id:'mine-test',kind:'mine',params:{box:{min:target,max:target},drops_to:{x:3,y:78,z:0}}});
function fixture(t,dataClass='minor') {
  const root=fs.mkdtempSync(path.join(tmpdir(),'mine-gate-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const c={owner:'p_owner',custody:'private:1',available:true,ops:['mc.query','mc.goto','mc.dig','mc.store','mc.stop','mc.reply'],
    pos,capabilities:{moves:'fly',inventory_stacks:1},policy:{data_class:dataClass,owner_online:true,reply_allowed:true,reply_chars:{minor:512,adult:512}}};
  const gate=new OwnerTextGate(root,c.owner),sent=[],lines=[];let held=null;
  const receipt=(a,code,evidence={})=>({kind:'mc.result',body:a.body,correlation_id:a.correlation_id,payload:{status:'done',code,evidence}});
  const deliver=async(a,custody,admit)=>{
    assert.equal(custody,c.custody);assert.equal(admit(),true);sent.push(a);
    if(a.kind==='mc.reply'){
      const grant=grantHostText(root,a,c);
      try {const out=await gate.send(grant.action,()=>c,async wire=>{lines.push(wire.payload.text);return receipt(wire,'shown',{shown:wire.payload.text,moderation:'passed'});});
        assert.equal(out.sent,true);assert.equal(out.decision,'allow');return {...out.receipt,correlation_id:a.correlation_id};
      }finally{grant.release();}
    }
    if(a.kind==='mc.query')return receipt(a,'queried',a.payload.what==='inventory'?{what:'inventory',inventory:held?[held]:[]}
      :{what:'nearest_blocks',blocks:[{pos:target,block:held?'minecraft:air':'minecraft:dirt'}]});
    if(a.kind==='mc.goto')return receipt(a,'arrived',{pos:{x:a.payload.x,y:a.payload.y,z:a.payload.z}});
    if(a.kind==='mc.dig'){held={item:'minecraft:dirt',count:1};return receipt(a,'broken',{held,changed:[{pos:target,from:'minecraft:dirt',to:'minecraft:air'}]});}
    if(a.kind==='mc.store'){held=null;return receipt(a,'stored',{held:null,item:'minecraft:dirt',count:1});}
    if(a.kind==='mc.stop')return receipt(a,'stopped');
    throw Error(`unexpected ${a.kind}`);
  };
  return {root,c,sent,lines,deliver,receipt,options:{body,context:()=>c,deliver,claim,reach:4}};
}
for(const dataClass of ['minor','adult'])for(const durable of [false,true])test(`mine completion retains exact counts through owner gate (${dataClass},durable=${durable})`,async t=>{
  const f=fixture(t,dataClass),h=durable?new MemoryHost({...f.options,root:path.join(f.root,'durable')}):new DirectMindHost(f.options);
  const out=await h.start(job());assert.equal(out.status,'done');
  assert.deepEqual(f.lines,['Mining complete: cleared 1 / 1 blocks; stored 1 drops.']);
  assert.equal(f.sent.filter(a=>a.kind==='mc.dig').length,1);assert.equal(f.sent.filter(a=>a.kind==='mc.store').length,1);
  assert.equal(out.outcomes.some(o=>o.disposition==='suppressed'),false);
});
test('mining context is required host setup, never taken from job payload',async t=>{
  const f=fixture(t),h=new DirectMindHost({...f.options,claim:undefined});
  await assert.rejects(h.start({...job(),claim}),/trusted claim/);assert.equal(f.sent.length,0);
  await assert.rejects(new DirectMindHost({...f.options,reach:undefined}).start(job()),/invalid trusted/);
  assert.equal(f.sent.length,0);
});
test('hazard stop dispatches before unresolved dig; late dig cannot create completion or help before stop',async t=>{
  const f=fixture(t);let h,releaseDig,releaseStop,seenDig,seenStop;
  const digSeen=new Promise(r=>{seenDig=r;}),stopSeen=new Promise(r=>{seenStop=r;});
  h=new DirectMindHost({...f.options,deliver:async(a,c,admit)=>{
    if(a.kind==='mc.dig'){f.sent.push(a);seenDig();return new Promise(r=>{releaseDig=()=>r(f.receipt(a,'broken',{held:{item:'minecraft:dirt',count:1},changed:[{pos:target,from:'minecraft:dirt',to:'minecraft:air'}]}));});}
    if(a.kind==='mc.stop'){f.sent.push(a);seenStop();return new Promise(r=>{releaseStop=()=>r(f.receipt(a,'stopped'));});}
    return f.deliver(a,c,admit);
  }});
  const run=h.start(job());await digSeen;
  h.receive({method:'mc.state',params:{body,data:{pos,scan:[{pos:{...target,x:1},block:'minecraft:lava'}]}}});await stopSeen;
  assert.equal(f.lines.length,0);releaseDig();await new Promise(r=>setImmediate(r));assert.equal(f.lines.length,0);
  releaseStop();const out=await run;assert.equal(out.status,'needs-help');
  assert.deepEqual(f.lines,['I see lava, water or a container beside this dig. Can you make it safe before I continue?']);
  assert.equal(f.sent.filter(a=>a.kind==='mc.dig').length,1);assert.equal(f.sent.some(a=>a.kind==='mc.store'),false);
});
test('unconfirmed stop withholds help and ordinary continuation',async t=>{
  const f=fixture(t),h=new DirectMindHost({...f.options,deliver:async(a,c,admit)=>{
    if(a.kind==='mc.query'&&a.payload.what==='nearest_blocks')return f.receipt(a,'queried',{what:'nearest_blocks',blocks:[]});
    if(a.kind==='mc.stop')return {...f.receipt(a,'stopped'),payload:{status:'rejected',code:'killed',evidence:{}}};
    return f.deliver(a,c,admit);
  }});
  const out=await h.start(job());assert.equal(out.status,'needs-help');assert.deepEqual(f.lines,[]);
});
