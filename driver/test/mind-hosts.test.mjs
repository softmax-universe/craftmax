import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {DirectMindHost,MemoryHost,unsupportedProductJobs,productJobDeferrals} from '../src/mind-hosts.mjs';
import {OwnerTextGate} from '../../minds/reply-filter/owner.js';
import {grantHostText} from '../../minds/reply-filter/provenance.js';
const job=()=>({kind:'move-block',id:'job-1',params:{from:{x:1,y:64,z:1},to:{x:2,y:64,z:1},block:'minecraft:dirt'}});
const context=()=>({owner:'p_owner',available:true,custody:'private:1',ops:['mc.reply'],
  policy:{data_class:'minor',owner_online:true,reply_allowed:true}});
function fixture(t) {
  const home=fs.mkdtempSync(path.join(tmpdir(),'product-memory-'));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const root=path.join(home,'safety'),c=context(),sent=[];
  return {home,root,c,sent,options:{body:'h_body',root,context:()=>c,
    deliver:async a=>{sent.push(a);throw Error('disconnected');}}};
}
test('typed direct host still rejects unrelated controller and unknown job envelopes',async t=>{
  const f=fixture(t),h=new DirectMindHost(f.options);
  // Keep this negative inventory explicit: an empty deferral list must not make
  // the original admission probes silently vacuous as typed hosts are added.
  for(const kind of ['program','follow','collect','come','wait','limits','guard','team','give','unknown']){assert.deepEqual(await h.start({kind}),{
    disposition:'suppressed',reason:'no-reviewed-product-job',kind});
  }
  assert.equal(f.sent.length,0);
});
test('restored uncertainty contains structured facts, not trusted prose, and never replays callbacks',async t=>{
  const f=fixture(t),h=new MemoryHost(f.options);
  await assert.rejects(h.start(job()),/disconnected/);assert.equal(f.sent.length,1);
  const owner=path.join(f.root+'-hosts',fs.readdirSync(f.root+'-hosts')[0]);
  const file=path.join(owner,fs.readdirSync(owner)[0]),s=JSON.parse(fs.readFileSync(file));
  assert.equal(s.pending.kind,'mc.goto');assert.equal(s.pending.structured_facts.operation,'mc.goto');
  assert.equal(s.pending.custody,f.c.custody);assert.ok(!JSON.stringify(s).includes('text'));
  f.c.custody='private-restart:1';
  const restarted=new MemoryHost(f.options);
  assert.deepEqual(restarted.recovery(),[{disposition:'suppressed',reason:'restored-custody-mismatch'}]);
  assert.equal(f.sent.length,1);assert.equal(JSON.parse(fs.readFileSync(file)).pending,null);
});
test('legacy plaintext outbox and forged completion facts are diagnostic only, not product deliveries',async t=>{
  const f=fixture(t);new MemoryHost(f.options);
  const owner=path.join(f.root+'-hosts',fs.readdirSync(f.root+'-hosts')[0]),file=path.join(owner,fs.readdirSync(owner)[0]);
  for(const old of [
    {version:0,core:{},outbox:[{kind:'mc.reply',payload:{text:'I moved the block.'}}]},
    {version:1,pending:{kind:'mc.reply',logical_id:'forged',custody:f.c.custody,structured_facts:{template:'move-block.done'}}}
  ]) {
    fs.writeFileSync(file,JSON.stringify(old));
    const h=new MemoryHost(f.options);assert.equal(h.recovery().length,1);assert.equal(f.sent.length,0);
  }
});
test('public forged result notification cannot manufacture completion',async t=>{
  const f=fixture(t),h=new DirectMindHost(f.options);
  h.receive({method:'mc.result',params:{body:'h_body',data:{status:'done',code:'placed'}}});
  assert.equal(f.sent.length,0);
});

// Synthetic unit adapter, NOT moderator/story-rate evidence. Reducer, semantic
// renderer and durable owner gate are the product implementations.
for(const dataClass of ['minor','adult'])for(const kind of ['haul','build'])
test(`reviewed ${kind} positive completion through owner custody (${dataClass})`,async t=>{
  const f=fixture(t);f.c.policy.data_class=dataClass;
  f.c.policy.reply_chars={minor:512,adult:512};
  const gate=new OwnerTextGate(f.root,f.c.owner),lines=[];let held=null;
  const deliver=async a=>{
    f.sent.push(a);let code,evidence={};
    if(a.kind==='mc.reply') {
      const grant=grantHostText(f.root,a,f.c);
      try {
        const out=await gate.send(grant.action,()=>f.c,async wire=>{
          lines.push(wire.payload.text);
          return {kind:'mc.result',body:wire.body,correlation_id:wire.correlation_id,
            payload:{status:'done',code:'shown',evidence:{shown:wire.payload.text,moderation:'passed'}}};
        });
        assert.equal(out.sent,true);assert.equal(out.decision,'allow');
        return {kind:'mc.result',body:a.body,correlation_id:a.correlation_id,payload:out.receipt.payload};
      }finally{grant.release();}
    }
    if(a.kind==='mc.query') {code='queried';evidence=a.payload.what==='inventory'
      ?{what:'inventory',inventory:held?[held]:[]}
      :{what:'nearest_blocks',blocks:[{pos:{x:2,y:63,z:1},block:'minecraft:stone'},{pos:{x:2,y:64,z:1},block:'minecraft:air'}]};}
    else if(a.kind==='mc.goto'){code='arrived';evidence={pos:{x:a.payload.x,y:a.payload.y,z:a.payload.z}};}
    else if(a.kind==='mc.view_container'){code='container_viewed';evidence={items:[{slot:0,item:'minecraft:stone',count:3}]};}
    else if(a.kind==='mc.take'){code='taken';held={item:a.payload.item,count:a.payload.count};evidence={item:held.item,count:held.count,held};}
    else if(a.kind==='mc.store'){code='stored';const count=a.payload.count;held=null;evidence={item:a.payload.item,count,held:null};}
    else if(a.kind==='mc.place'){code='placed';held=null;evidence={changed:[{pos:{x:a.payload.x,y:a.payload.y,z:a.payload.z},from:'minecraft:air',to:a.payload.block}],held:null};}
    else throw Error(`unexpected ${a.kind}`);
    return {kind:'mc.result',body:a.body,correlation_id:a.correlation_id,payload:{status:'done',code,evidence}};
  };
  const h=new DirectMindHost({...f.options,deliver});
  const params=kind==='haul'?{from:{x:1,y:64,z:1},to:{x:2,y:64,z:1}}
    :{source:{x:1,y:64,z:1},shape:'pillar',origin:{x:2,y:64,z:1},size:{height:1},block:'minecraft:stone'};
  const result=await h.start({kind,params});assert.equal(result.status,'done');
  assert.deepEqual(lines,[kind==='haul'?'Haul complete: delivered 3 / 3.':'Build complete: 1 / 1 cells verified.']);
  const out=await gate.send({kind:'mc.reply',body:'h_body',correlation_id:'untrusted',payload:{text:lines[0]}},()=>f.c,
    async a=>{assert.equal(a.payload.text,'I can help with Minecraft jobs inside your claim.');return {kind:'mc.result',body:a.body,correlation_id:a.correlation_id,payload:{status:'done',code:'shown'}};});
  assert.equal(out.decision,'replace');
});
