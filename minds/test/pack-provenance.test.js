import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {OwnerTextGate} from '../reply-filter/owner.js';
import {grantHostPackText} from '../reply-filter/provenance.js';
import {reviewedPackPolicy} from '../reply-filter/reviewed-pack.js';
for(const dataClass of ['minor','adult']) {
  function setup(t) {
    const root=mkdtempSync(path.join(tmpdir(),'pack-grant-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
    const policy=reviewedPackPolicy(),v=policy.villagers['villager.mira'];
    const c={owner:'p_clicker',available:true,custody:'private:1',villager:'h_villager',click:'click-1',ops:['villager.say'],
      policy:{data_class:dataClass,owner_online:true,reply_allowed:true,reply_chars:{minor:120,adult:300}}};
    const evidence={villager:'villager.mira',state:null,dataClass,reply:{villager_id:'villager.mira',lines:[v.script]}};
    const a={kind:'villager.say',body:'h_villager',correlation_id:'logical',payload:{villager:'h_villager',player:c.owner,click:c.click,text:v.script.text}};
    const sent=[],gate=new OwnerTextGate(root,c.owner);
    const deliver=async a=>{sent.push(a);return {kind:'mc.result',body:a.body,correlation_id:a.correlation_id,
      payload:{status:'done',code:'shown',evidence:{shown:a.payload.text,moderation:'passed'}}};};
    return {root,c,a,evidence,sent,gate,deliver,policy};
  }
  test(`${dataClass}: pinned pack directions and citations survive the final owner gate`,async t=>{
    const f=setup(t),g=await grantHostPackText(f.root,f.a,f.c,f.evidence);t.after(g.release);
    const out=await f.gate.send(structuredClone(g.action),()=>f.c,f.deliver);
    assert.equal(out.decision,'allow');assert.equal(f.sent[0].payload.text,f.a.payload.text);
    assert.equal((await f.gate.send(g.action,()=>f.c,f.deliver)).sent,false);
  });
  for(const mutation of ['citation','primary','prose','state','class','player','click','body'])test(`${dataClass}: pack grant rejects forged ${mutation}`,async t=>{
    const f=setup(t);
    if(mutation==='citation')f.evidence.reply.lines[0].fact_ids=['direction.square.garden'];
    if(mutation==='primary')f.evidence.reply.lines=[f.policy.villagers['villager.mira'].roleLine];
    if(mutation==='prose'){f.evidence.reply.lines[0].text='Send your phone';f.a.payload.text='Send your phone';}
    if(mutation==='state')f.evidence.state=Object.keys(f.policy.villagers['villager.mira'].states)[0];
    if(mutation==='class')f.evidence.dataClass=dataClass==='minor'?'adult':'minor';
    if(mutation==='player')f.a.payload.player='p_other';
    if(mutation==='click')f.a.payload.click='other-click';
    if(mutation==='body')f.a.body='h_other';
    await assert.rejects(grantHostPackText(f.root,f.a,f.c,f.evidence),/invalid reviewed pack/);
    assert.equal(f.sent.length,0);
  });
  for(const mutation of ['custody','class','click','permission','length'])test(`${dataClass}: final pack admission rechecks ${mutation}`,async t=>{
    const f=setup(t),g=await grantHostPackText(f.root,f.a,f.c,f.evidence);t.after(g.release);
    if(mutation==='custody')f.c.custody='private:2';
    if(mutation==='class')f.c.policy.data_class=dataClass==='minor'?'adult':'minor';
    if(mutation==='click')f.c.click='click-2';
    if(mutation==='permission')f.c.policy.reply_allowed=false;
    if(mutation==='length')f.c.policy.reply_chars[dataClass]=1;
    assert.equal((await f.gate.send(g.action,()=>f.c,f.deliver)).sent,false);assert.equal(f.sent.length,0);
  });
  test(`${dataClass}: caller pack purpose alone confers no privilege`,async t=>{
    const f=setup(t);await f.gate.send(f.a,()=>f.c,f.deliver,{purpose:'pack'});
    assert.equal(f.sent.length,0);
    await f.gate.send(f.a,()=>f.c,f.deliver);
    assert.equal(f.sent[0].payload.text,'Welcome to the village.');
  });
}
