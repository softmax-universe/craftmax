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

const remainingPlan=()=>({plan:[
  {kind:'mc.goto',payload:{x:0,y:64,z:1,r:1}},
  {kind:'mc.dig',payload:{x:1,y:64,z:1,expectedBlock:'minecraft:dirt'}},
  {kind:'mc.goto',payload:{x:2,y:64,z:1,r:1}},
  {kind:'mc.place',payload:{x:2,y:64,z:1,block:'minecraft:dirt'}}
]});
const receipt=(a,status,code,evidence={})=>({kind:'mc.result',body:a.body,
  correlation_id:a.correlation_id,payload:{status,code,evidence}});

for(const dataClass of ['minor','adult'])
test(`failed prediction, one scripted replan, named reviewed help and triage (${dataClass})`,async t=>{
  const f=fixture(t);f.c.policy.data_class=dataClass;f.c.policy.reply_chars={minor:512,adult:512};
  const gate=new OwnerTextGate(f.root,f.c.owner),lines=[],saved=[],requests=[];
  const h=new DirectMindHost({...f.options,persist:e=>{if(e)saved.push(structuredClone(e));},
    replan:async request=>{
      requests.push(structuredClone(request));
      assert.equal(f.sent.at(-1).kind,'mc.stop','stop receipt precedes the model turn');
      assert.equal(request.purpose,'move-block-replan');
      const prompt=JSON.parse(request.prompt);
      assert.equal(prompt.failure.reason.status,'done');
      assert.equal(prompt.failure.reason.code,'unknown'); // arrived is not a failure-code enum
      assert.equal(prompt.banned.length,1);
      assert.deepEqual(h.diagnostics().failures[0].expected.goal,{x:1,y:64,z:1});
      request.purpose='forged'; // detached; cannot modify pending reducer request
      return remainingPlan();
    },deliver:async a=>{
      f.sent.push(structuredClone(a));
      if(a.kind==='mc.goto')return a.payload.x===1
        ?receipt(a,'done','arrived',{pos:{x:40,y:64,z:40}}) // successful code, false prediction
        :receipt(a,'failed','blocked');
      if(a.kind==='mc.stop')return receipt(a,'done','stopped');
      assert.equal(a.kind,'mc.reply');
      const grant=grantHostText(f.root,a,f.c);
      try {
        const out=await gate.send(grant.action,()=>f.c,async wire=>{
          lines.push(wire.payload.text);return receipt(wire,'done','shown',{shown:wire.payload.text,moderation:'passed'});
        });
        assert.equal(out.sent,true);assert.equal(out.decision,'allow');
        return receipt(a,'done','shown',out.receipt.payload.evidence);
      }finally{grant.release();}
    }});
  assert.equal(h.triage(),null);
  const result=await h.start(job());assert.equal(result.status,'needs-help');
  assert.deepEqual(f.sent.map(a=>a.kind),['mc.goto','mc.stop','mc.goto','mc.stop','mc.reply']);
  assert.equal(requests.length,1);
  assert.deepEqual(lines,['I cannot safely move that block. Please choose a clear route or placement.']);
  assert.deepEqual(saved.find(e=>e.kind==='mc.reply').structured_facts,
    {template:'move-block.help',reason:'failed-prediction'});
  const d=h.diagnostics(),triage=h.triage();
  assert.equal(d.replan_attempts,1);assert.equal(d.failures.length,2);
  assert.equal(d.failures[0].reason.code,'arrived');assert.equal(d.failures[1].reason.code,'blocked');
  assert.equal(triage.job_id,'job-1');assert.equal(triage.named_help,'move-block.help');
  assert.equal(triage.replan_attempts,1);assert.deepEqual(triage.failure,d.failures[1]);
  d.failures.length=0;triage.failure.action.kind='mc.reply';
  assert.equal(h.diagnostics().failures.length,2);assert.equal(h.triage().failure.action.kind,'mc.goto');
  h.receive({method:'llm.reply',params:{body:'h_body',data:{reply:remainingPlan()}}});
  h.receive({method:'mc.result',params:{body:'h_body',data:{status:'done',code:'placed'}}});
  assert.equal((await h.start(job())).reason,'invalid-or-occupied-job');
  assert.equal(h.diagnostics().replan_attempts,1);assert.equal(f.sent.length,5);
  const forged=await gate.send({kind:'mc.reply',body:'h_body',correlation_id:'forged-help',payload:{text:lines[0]}},()=>f.c,
    async a=>receipt(a,'done','shown'));
  assert.equal(forged.decision,'replace');
});

test('without a scripted replan port the existing suppression remains explicit',async t=>{
  const f=fixture(t),h=new DirectMindHost({...f.options,deliver:async a=>{
    f.sent.push(a);return a.kind==='mc.stop'?receipt(a,'done','stopped'):receipt(a,'failed','blocked');
  }});
  const result=await h.start(job());
  assert.equal(result.status,'stopped');assert.equal(h.diagnostics().replan_attempts,0);
  assert.ok(result.outcomes.some(o=>o.reason==='no-product-replan-port'));
  assert.deepEqual(f.sent.map(a=>a.kind),['mc.goto','mc.stop']);assert.equal(h.triage(),null);
});

for(const [name,port] of [
  ['empty',()=>({plan:[]})],
  ['text',()=>({plan:[],text:'I moved the block.'})],
  ['reply action',()=>({plan:[{kind:'mc.reply',payload:{text:'I moved the block.'}}]})],
  ['receipt',()=>({kind:'mc.result',payload:{status:'done',code:'placed'}})],
  ['banned replay',()=>{const r=remainingPlan();r.plan[0].payload.x=1;return r;}],
  ['changed destination',()=>{const r=remainingPlan();r.plan.at(-1).payload.x=9;return r;}],
  ['oversized',()=>({plan:[],extra:'x'.repeat(17000)})],
  ['throw',()=>{throw Error('script failed');}]
])test(`scripted ${name} reply cannot bypass the reducer or mint owner text`,async t=>{
  const f=fixture(t);let calls=0;
  const h=new DirectMindHost({...f.options,replan:request=>{calls++;return port(request);},deliver:async a=>{
    f.sent.push(a);return receipt(a,a.kind==='mc.goto'?'failed':'done',
      a.kind==='mc.goto'?'blocked':a.kind==='mc.stop'?'stopped':'shown');
  }});
  assert.equal((await h.start(job())).status,'needs-help');assert.equal(calls,1);
  assert.deepEqual(f.sent.map(a=>a.kind),['mc.goto','mc.stop','mc.reply']);
  assert.equal(f.sent.at(-1).payload.text,'I cannot safely move that block. Please choose a clear route or placement.');
});

test('failed stop confirmation cannot authorize a replan',async t=>{
  const f=fixture(t);let calls=0;
  const h=new DirectMindHost({...f.options,replan:()=>{calls++;return remainingPlan();},deliver:async a=>{
    f.sent.push(a);return receipt(a,'failed','blocked');
  }});
  assert.equal((await h.start(job())).status,'needs-help');assert.equal(calls,0);
  assert.deepEqual(f.sent.map(a=>a.kind),['mc.goto','mc.stop']);
});

for(const fence of ['close','custody'])
test(`pending scripted replan cannot revive after ${fence}`,async t=>{
  const f=fixture(t);let resolve,entered;
  const pending=new Promise(r=>{resolve=r;}),ready=new Promise(r=>{entered=r;});
  const h=new DirectMindHost({...f.options,replan:()=>{entered();return pending;},deliver:async a=>{
    f.sent.push(a);return a.kind==='mc.stop'?receipt(a,'done','stopped'):receipt(a,'failed','blocked');
  }});
  const run=h.start(job());await ready;
  if(fence==='close')h.close();else f.c.custody='new-custody';
  resolve(remainingPlan());const result=await run;
  assert.deepEqual(f.sent.map(a=>a.kind),['mc.goto','mc.stop']);
  assert.ok(result.outcomes.some(o=>o.reason==='superseded'));assert.equal(h.triage(),null);
});

test('a valid supplied remaining plan can finish without a second escalation',async t=>{
  const f=fixture(t);let first=true,calls=0;
  const h=new DirectMindHost({...f.options,replan:()=>{calls++;return remainingPlan();},deliver:async a=>{
    f.sent.push(a);
    if(a.kind==='mc.goto'){
      if(first){first=false;return receipt(a,'failed','blocked');}
      return receipt(a,'done','arrived',{pos:{x:a.payload.x,y:a.payload.y,z:a.payload.z}});
    }
    if(a.kind==='mc.dig'||a.kind==='mc.place')return receipt(a,'done',a.kind==='mc.dig'?'broken':'placed',
      {changed:[{pos:{x:a.payload.x,y:a.payload.y,z:a.payload.z},
        from:a.kind==='mc.dig'?'minecraft:dirt':'minecraft:air',to:a.kind==='mc.dig'?'minecraft:air':'minecraft:dirt'}]});
    return receipt(a,'done',a.kind==='mc.stop'?'stopped':'shown');
  }});
  assert.equal((await h.start(job())).status,'done');assert.equal(calls,1);
  assert.equal(h.triage(),null);assert.equal(f.sent.at(-1).payload.text,'I moved the block.');
});
