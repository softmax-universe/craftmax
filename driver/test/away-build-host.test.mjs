// Unit receipts only: not Paper/provider/story evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {AwayBuildHost} from '../src/away-build-host.mjs';
import {TextAuthority} from '../src/text-authority.mjs';
const body='h_7f3a9c2e';
const ops=['mc.query','mc.goto','mc.take','mc.view_container','mc.place','mc.store','mc.reply','mc.stop'];
const job=()=>({kind:'build',params:{source:{x:1,y:64,z:1},shape:'pillar',origin:{x:2,y:64,z:1},size:{height:1},block:'minecraft:stone'}});
const state=(online,away_work='on',id=body)=>({method:'mc.state',params:{body:id,data:{pos:{x:0,y:64,z:0},owner:{online,away_work}}}});
function heldFixture(){
 const c={owner:'p_owner',data_class:'minor',online:true,away_work:'on',custody:'private:away:1',ops};
 const sent=[];let release,guard;
 const pending=new Promise(r=>{release=r;});
 const h=new AwayBuildHost({body,context:()=>c,deliver:async(a,custody,admit)=>{
  sent.push(a);guard=admit;await pending;
  return {kind:'mc.result',body,correlation_id:a.correlation_id,payload:{status:'done',code:'queried',evidence:{what:'inventory',inventory:[]}}};
 }});
 return {h,c,sent,release:()=>release(),guard:()=>guard()};
}
function authorityFixture(onObservation=()=>{}){
 const connector={inbox:[],hello:{},violations:[],closed:null,closing:false};
 const a=new TextAuthority(connector,onObservation);let seq=0;
 const emit=(method,mutate=()=>{})=>{
  const m=JSON.parse(fs.readFileSync(new URL(`../../spec/v0.1/examples/valid/event.${method}.json`,import.meta.url))).message;
  m.params.seq=++seq;m.params.at=Date.now();mutate(m);a.observe(m);return m;
 };
 emit('body.appeared',m=>{m.params.data.capabilities.ops=[...ops];});
 return {a,connector,emit};
}
test('away authority requires online admission, build kind and all physical capabilities',()=>{
 const options={body,context:()=>({online:false,custody:'x',ops}),deliver:async()=>{throw Error('unexpected');}};
 assert.throws(()=>new AwayBuildHost(options),/authority/);
 const f=heldFixture();assert.throws(()=>f.h.start({kind:'haul'}),/admission/);
 f.c.online=false;assert.throws(()=>f.h.start(job()),/admission/);f.h.close();
 assert.throws(()=>new AwayBuildHost({...options,context:()=>({online:true,custody:'x',ops:ops.slice(1)})}),/authority/);
});
test('offline continuation requires current opt-in; raw result notifications cannot progress',async()=>{
 const f=heldFixture(),run=f.h.start(job());await new Promise(setImmediate);assert.equal(f.sent.length,1);
 f.c.online=false;f.h.receive(state(false));assert.equal(f.guard(),true);
 const before=f.h.snapshot();
 f.h.receive({method:'mc.result',params:{body,data:{status:'done',code:'placed'}}});
 assert.deepEqual(f.h.snapshot(),before);
 assert.throws(()=>f.h.start(job()),/admission/);
 f.h.close();assert.equal(f.guard(),false);f.release();await run;
 assert.equal(f.sent.length,1);
});
test('setting off parks and permanently rejects a late receipt even after re-enable',async()=>{
 const f=heldFixture(),run=f.h.start(job());await new Promise(setImmediate);
 f.c.online=false;f.h.receive(state(false));
 f.c.away_work='off';f.h.receive(state(false,'off'));
 assert.equal(f.h.snapshot().policy.parked.reason,'owner_away');assert.equal(f.guard(),false);
 f.c.away_work='on';f.h.receive(state(false,'on'));assert.equal(f.guard(),false);
 f.release();await run;assert.equal(f.sent.length,1);
 assert.equal(f.h.snapshot().core.job.completed.length,0);
});
for(const lifecycle of ['body.appeared','body.gone'])test(`${lifecycle} permanently closes the host`,async()=>{
 const f=heldFixture(),run=f.h.start(job());await new Promise(setImmediate);
 f.h.receive({method:lifecycle,params:{body}});assert.equal(f.guard(),false);
 f.release();await run;assert.equal(f.sent.length,1);assert.throws(()=>f.h.start(job()),/admission/);
});
test('custody ABA cannot revive the captured action admission',async()=>{
 const f=heldFixture(),run=f.h.start(job());await new Promise(setImmediate);f.c.custody='private:away:2';
 f.h.receive(state(true));f.c.custody='private:away:1';assert.equal(f.guard(),false);
 f.release();await run;assert.equal(f.sent.length,1);
});
test('awayContext survives logout but speech custody does not; missing setting is off',()=>{
 const {a,emit}=authorityFixture();const old=a.awayContext(body),speech=a.context(body).custody;
 emit('mc.state',m=>{m.params.data.owner.online=false;m.params.data.owner.away_work='on';});
 assert.equal(a.context(body),null);assert.equal(a.awayContext(body).custody,old.custody);
 assert.equal(a.awayContext(body).away_work,'on');
 emit('mc.state',m=>{m.params.data.owner.online=true;delete m.params.data.owner.away_work;});
 assert.equal(a.awayContext(body).away_work,'off');assert.notEqual(a.context(body).custody,speech);
});
test('awayContext fences class ABA, owner ABA and body replacement monotonically',()=>{
 const {a,emit}=authorityFixture();const first=a.awayContext(body);
 const original=first.data_class,other=original==='minor'?'adult':'minor';
 for(const data_class of [other,original])emit('mc.heard',m=>{m.params.data.player=first.owner;m.params.data.data_class=data_class;});
 const second=a.awayContext(body);assert.notEqual(second.custody,first.custody);
 emit('body.appeared',m=>{m.params.data.owner.player='p_other';});
 emit('body.appeared',m=>{m.params.data.owner.player=first.owner;});
 assert.notEqual(a.awayContext(body).custody,second.custody);
});
test('route closure, closing, protocol violations and malformed observations deny awayContext',()=>{
 for(const [key,value] of [['closed',{}],['closing',true],['violations',['bad']]]){
  const {a,connector}=authorityFixture();connector[key]=value;assert.equal(a.awayContext(body),null);
 }
 const {a}=authorityFixture();a.observe({jsonrpc:'2.0',method:'mc.state',params:{}});assert.equal(a.awayContext(body),null);
});
for(const data_class of ['minor','adult'])test(`offline completion stays private and return summary is fresh (${data_class})`,async()=>{
 const c={owner:'p_owner',data_class,online:true,away_work:'on',custody:'away:1',ops};
 let h,held=null;const sent=[];
 h=new AwayBuildHost({body,context:()=>c,deliver:async(a,custody,admit)=>{
  assert.equal(admit(),true);sent.push(a);let code,evidence={};
  if(sent.length===1){c.online=false;h.receive(state(false));}
  if(a.kind==='mc.reply'){assert.equal(c.online,true);code='shown';}
  else if(a.kind==='mc.query'){code='queried';evidence=a.payload.what==='inventory'?{what:'inventory',inventory:held?[held]:[]}:{what:'nearest_blocks',blocks:[{pos:{x:2,y:63,z:1},block:'minecraft:stone'},{pos:{x:2,y:64,z:1},block:'minecraft:air'}]};}
  else if(a.kind==='mc.goto'){code='arrived';evidence={pos:{x:a.payload.x,y:a.payload.y,z:a.payload.z}};}
  else if(a.kind==='mc.view_container'){code='container_viewed';evidence={items:[{slot:0,item:'minecraft:stone',count:1}]};}
  else if(a.kind==='mc.take'){code='taken';held={item:a.payload.item,count:a.payload.count};evidence={...held,held};}
  else if(a.kind==='mc.place'){code='placed';held=null;evidence={changed:[{pos:{x:a.payload.x,y:a.payload.y,z:a.payload.z},from:'minecraft:air',to:a.payload.block}],held:null};}
  else throw Error(`unexpected ${a.kind}`);
  return {kind:'mc.result',body,correlation_id:a.correlation_id,payload:{status:'done',code,evidence}};
 }});
 await h.start(job());assert.equal(h.snapshot().core.job.status,'done');assert.equal(sent.some(a=>a.kind==='mc.reply'),false);
 c.online=true;h.receive(state(true));await h.flush();
 assert.deepEqual(sent.filter(a=>a.kind==='mc.reply').map(a=>a.payload.text),['Build complete: 1 / 1 cells verified.']);
 assert.equal(h.snapshot().policy.summary.status,'shown');
 h.receive(state(true));await h.flush();assert.equal(sent.filter(a=>a.kind==='mc.reply').length,1);h.close();
});
test('REGRESSION: same-owner logout observed on another body must start this build away episode',async()=>{
 let h;const {a,emit}=authorityFixture(message=>h?.receive(message));
 let release;const wait=new Promise(r=>{release=r;});
 h=new AwayBuildHost({body,context:b=>a.awayContext(b),deliver:async(action)=>{await wait;return {kind:'host.suppressed'};}});
 const run=h.start(job());
 emit('body.appeared',m=>{m.params.body='h_other';m.params.data.capabilities.ops=[...ops];});
 emit('mc.state',m=>{m.params.body='h_other';m.params.data.owner.online=false;m.params.data.owner.away_work='on';});
 const snapshot=h.snapshot();h.close();release();await run;
 assert.equal(a.awayContext(body).online,false);
 assert.equal(snapshot.policy.online,false,'global authenticated owner logout must reach the away reducer');
 assert.ok(snapshot.policy.episode,'return summary needs an away episode even for cross-body observations');
});
