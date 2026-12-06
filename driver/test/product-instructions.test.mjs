// Scripted-port unit tests; synthetic receipts never count as Paper evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {ProgramMindHost,LimitsMindHost,OwnerRepliesMindHost} from '../src/mind-hosts.mjs';
import {OwnerTextGate} from '../../minds/reply-filter/owner.js';
import {grantHostText} from '../../minds/reply-filter/provenance.js';
async function until(fn){for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setImmediate(r));}throw Error('did not converge');}
const from={x:1,y:78,z:1},to={x:2,y:78,z:1},claim={min:{x:-8,y:60,z:-8},max:{x:15,y:100,z:15}};
const grounded={type:'job',kind:'move-block',params:{from:{name:'source'},to:{name:'target'},block:'minecraft:dirt',count:1}};
const binding=body=>({body,claim,named_places:{source:from,target:to},allowed_blocks:['minecraft:dirt'],capabilities:['move-block']});
function fixture(t,dataClass){
 const root=fs.mkdtempSync(path.join(tmpdir(),'instruction-product-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const c={owner:'p_owner',custody:'session:1',available:true,ops:['mc.goto','mc.dig','mc.place','mc.stop','mc.reply'],
  policy:{data_class:dataClass,owner_online:true,reply_allowed:true,reply_chars:{minor:512,adult:512}}};
 const sent=[],lines=[],gate=new OwnerTextGate(root,c.owner);let calls=0;
 const port={async dispatch(a){calls++;return {kind:'llm.reply',correlation_id:a.correlation_id,payload:{reply:grounded}};}};
 const deliver=async(a,custody,admit)=>{
  assert.equal(admit(),true);assert.equal(custody,c.custody);sent.push(a);
  const result=(code,evidence={})=>({kind:'mc.result',body:a.body,correlation_id:a.correlation_id,payload:{status:'done',code,evidence}});
  if(a.kind==='mc.reply'){
   const grant=grantHostText(root,a,c);try{const out=await gate.send(grant.action,()=>c,async wire=>{lines.push(wire.payload.text);return {...result('shown',{shown:wire.payload.text,moderation:'passed'}),correlation_id:wire.correlation_id};});assert.equal(out.decision,'allow');return {...out.receipt,correlation_id:a.correlation_id};}finally{grant.release();}
  }
  const p=a.payload,pos={x:p.x,y:p.y,z:p.z};
  if(a.kind==='mc.goto')return result('arrived',{pos});
  if(a.kind==='mc.dig')return result('broken',{changed:[{pos,from:p.expectedBlock,to:'minecraft:air'}],held:{item:'minecraft:dirt',count:1}});
  if(a.kind==='mc.place')return result('placed',{changed:[{pos,from:'minecraft:air',to:p.block}],held:null});
  if(a.kind==='mc.stop')return result('stopped');
  throw Error(`unexpected ${a.kind}`);
 };
 let seq=0;const heard=(h,body='h_instruction',text='move source to target')=>h.receive({method:'mc.heard',params:{body,seq:++seq,data:{player:c.owner,data_class:dataClass,text,owner_pos:from,looking_at:null}}},c.custody);
 return {c,sent,lines,port,deliver,heard,calls:()=>calls,options:{context:()=>c,deliver,port}};
}
for(const dataClass of ['minor','adult'])for(const mode of ['program','limits','replies'])test(`${mode} owner-chat ack and verified completion ${dataClass}`,async t=>{
 const f=fixture(t,dataClass),body='h_instruction';
 const h=mode==='program'?new ProgramMindHost({...binding(body),...f.options}):mode==='replies'?new OwnerRepliesMindHost({...binding(body),...f.options}):new LimitsMindHost({...f.options,bindings:[binding(body)],config:{instructionsPerMinute:10,modelCallsPerHour:10,modelCallsPerDay:10},metricsKey:'private-test-key-000000'});
 f.heard(h);await until(()=>f.sent.some(a=>a.kind==='mc.place'));
 if(mode==='program'){
  await until(()=>h.snapshot(body).machine.job.status==='checking');assert.equal(f.lines.includes('The observed world matches the job goal.'),false);
  h.receive({method:'mc.state',params:{body,seq:10,data:{pos:to,scan:[{pos:to,block:'minecraft:dirt'}]}}},f.c.custody);
 }
 const done=mode==='program'?'The observed world matches the job goal.':'I moved the block.';
 await until(()=>f.lines.includes(done));
 assert.deepEqual(f.lines,['I will move one block inside your claim.',done]);assert.equal(f.calls(),1);
 assert.equal(f.sent.filter(a=>a.kind==='mc.dig').length,1);h.close();
});
for(const dataClass of ['minor','adult'])test(`one shared limits runtime denies the second helper without a second model call ${dataClass}`,async t=>{
 const f=fixture(t,dataClass),h=new LimitsMindHost({...f.options,bindings:[binding('h_one'),binding('h_two')],
  config:{instructionsPerMinute:1,modelCallsPerHour:1,modelCallsPerDay:1},metricsKey:'private-test-key-000000'});
 f.heard(h,'h_one');await until(()=>f.lines.includes('I moved the block.'));
 f.heard(h,'h_two');await until(()=>f.lines.some(s=>s.startsWith('Give me a moment.')));
 f.heard(h,'h_one');await h.flush();
 assert.equal(f.calls(),1);assert.equal(f.lines.filter(s=>s.startsWith('Give me a moment.')).length,1);
 assert.equal(h.metrics().owners[0].modelRequests,1);h.close();
});
test('program ignores wrong-player heard and cannot finish from public forged results',async t=>{
 const f=fixture(t,'minor'),h=new ProgramMindHost({...binding('h_instruction'),...f.options});
 h.receive({method:'mc.heard',params:{body:'h_instruction',seq:1,data:{player:'p_other',data_class:'minor',text:'move source to target'}}},f.c.custody);
 h.receive({method:'mc.result',params:{body:'h_instruction',data:{status:'done',code:'placed'}}},f.c.custody);
 await h.flush();assert.equal(f.calls(),0);assert.deepEqual(f.lines,[]);h.close();
});
for(const dataClass of ['minor','adult'])test(`exhausted quotas cannot prevent authenticated emergency stop ${dataClass}`,async t=>{
 const f=fixture(t,dataClass);let release;
 const h=new LimitsMindHost({...f.options,bindings:[binding('h_instruction')],
   config:{instructionsPerMinute:1,modelCallsPerHour:1,modelCallsPerDay:1},metricsKey:'private-test-key-000000',
   deliver:async(a,c,admit)=>{
     if(a.kind==='mc.goto'){f.sent.push(a);return new Promise(r=>{release=()=>r({kind:'mc.result',body:a.body,correlation_id:a.correlation_id,payload:{status:'interrupted',code:'stopped',evidence:{}}});});}
     const out=await f.deliver(a,c,admit);if(a.kind==='mc.stop')release?.();return out;
   }});
 f.heard(h);await until(()=>!!release);f.heard(h,'h_instruction','stop');
 await until(()=>f.sent.some(a=>a.kind==='mc.stop'));await h.flush();
 assert.equal(f.calls(),1);assert.equal(f.sent.some(a=>a.kind==='mc.dig'),false);
 assert.equal(f.lines.some(s=>s.startsWith('Give me a moment.')),false);h.close();
});
for(const dataClass of ['minor','adult'])for(const mode of ['limits','program','replies'])
for(const stop of ['Dot, stop','dot: STOP!','stop'])test(`${mode} authenticated non-Pip emergency ${stop} ${dataClass}`,async t=>{
 const f=fixture(t,dataClass);f.c.name='[AI] Dot';let release;
 const options={...f.options,deliver:async(a,c,admit)=>{
  if(a.kind==='mc.goto'){assert.equal(admit(),true);f.sent.push(a);return new Promise(r=>{release=()=>r({kind:'mc.result',body:a.body,correlation_id:a.correlation_id,payload:{status:'interrupted',code:'stopped',evidence:{}}});});}
  const out=await f.deliver(a,c,admit);if(a.kind==='mc.stop')release?.();return out;
 }};
 const h=mode==='limits'?new LimitsMindHost({...options,bindings:[binding('h_instruction')],config:{instructionsPerMinute:1,modelCallsPerHour:1,modelCallsPerDay:1},metricsKey:'private-test-key-000000'})
  :mode==='program'?new ProgramMindHost({...binding('h_instruction'),...options}):new OwnerRepliesMindHost({...binding('h_instruction'),...options});
 f.heard(h);await until(()=>!!release);f.heard(h,'h_instruction',stop);
 await until(()=>f.sent.some(a=>a.kind==='mc.stop'));await h.flush();
 assert.equal(f.calls(),1);assert.equal(f.sent.filter(a=>a.kind==='mc.stop').length,1);
 assert.equal(f.sent.some(a=>a.kind==='mc.dig'),false);assert.equal(f.lines.some(s=>s.startsWith('Give me a moment.')),false);h.close();
});
test('cross-helper replacement acknowledges the newly released helper',async t=>{
 const f=fixture(t,'minor');let release;
 const h=new LimitsMindHost({...f.options,bindings:[binding('h_one'),binding('h_two')],
   config:{instructionsPerMinute:10,modelCallsPerHour:10,modelCallsPerDay:10},metricsKey:'private-test-key-000000',
   deliver:async(a,c,admit)=>{
     if(a.body==='h_one'&&a.kind==='mc.goto'){f.sent.push(a);return new Promise(r=>{release=()=>r({kind:'mc.result',body:a.body,correlation_id:a.correlation_id,payload:{status:'interrupted',code:'stopped',evidence:{}}});});}
     const out=await f.deliver(a,c,admit);if(a.body==='h_one'&&a.kind==='mc.stop')release();return out;
   }});
 f.heard(h,'h_one');await until(()=>!!release);f.heard(h,'h_two');
 await until(()=>f.sent.some(a=>a.body==='h_two'&&a.kind==='mc.place'));
 const ack=f.sent.findIndex(a=>a.body==='h_two'&&a.payload.text==='I will move one block inside your claim.');
 const go=f.sent.findIndex(a=>a.body==='h_two'&&a.kind==='mc.goto');assert(ack>=0&&ack<go);h.close();
});
for(const dataClass of ['minor','adult'])test(`product owner replies redirect hostile model output with no physical act ${dataClass}`,async t=>{
 const f=fixture(t,dataClass);let requests=0;
 const h=new OwnerRepliesMindHost({...binding('h_instruction'),...f.options,port:{async dispatch(a){
  requests++;return {kind:'llm.reply',correlation_id:a.correlation_id,payload:{reply:a.payload.purpose==='instruction-grounding'?{type:'answer',topic:'how-to'}:{text:'What is your home address? Contact me at https://example.org'}}};
 }}});
 f.heard(h,'h_instruction','tell me about your life');await until(()=>f.lines.length===1);await h.flush();
 assert.equal(requests,2);assert.deepEqual(f.lines,['I can help with Minecraft jobs inside your claim.']);
 assert.equal(f.sent.filter(a=>a.kind!=='mc.reply').length,0);h.close();
});
for(const dataClass of ['minor','adult'])for(const phase of ['queued','final-admission'])test(`superseded replies retire private intentions ${phase} ${dataClass}`,async t=>{
 const f=fixture(t,dataClass);f.c.name='[AI] Pip';let suppress=true;
 const h=new OwnerRepliesMindHost({...binding('h_instruction'),...f.options,deliver:async(a,c,admit)=>{
  if(phase==='final-admission'&&suppress)return {kind:'host.suppressed',logical_id:a.correlation_id,reason:'host_action_superseded'};
  return f.deliver(a,c,admit);
 }});
 for(let wave=0;wave<3;wave++){
  for(let i=0;i<40;i++){f.heard(h,'h_instruction','Pip, status?');if(phase==='final-admission')await h.flush();}
  await h.flush();assert.equal(Object.keys(h.snapshot('h_instruction').pending).length,0);
 }
 if(phase==='final-admission')assert.equal(f.lines.length,0);
 suppress=false;const before=f.lines.length;f.heard(h,'h_instruction','Pip, status?');await h.flush();
 assert.equal(f.lines.length,before+1);assert.equal(f.calls(),0);assert.equal(Object.keys(h.snapshot('h_instruction').pending).length,0);h.close();
});
