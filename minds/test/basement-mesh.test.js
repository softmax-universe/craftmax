import test from 'node:test';
import assert from 'node:assert/strict';
import {initialMemory,step,dispatchable} from '../basement-mesh/index.js';
const cp=v=>JSON.parse(JSON.stringify(v)),body='body',owner='owner';
const context={session:'owner-session',helper_name:'Pip',ops:['mc.goto','mc.follow','mc.reply'],basement:{claim:{min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7}},pos:{x:1,y:78,z:0},capabilities:{moves:'walk',inventory_stacks:9,reach:4}},params:{origin:{x:0,y:78,z:0},staging:{x:-5,y:78,z:5},drops_to:{x:1,y:78,z:5}}};
const policy={data_class:'minor',owner_online:true,reply_allowed:true,reply_chars:{minor:160,adult:320}};
const endpoints={a:'a-session',b:'b-session'};
const ev=(kind,payload={},correlation_id)=>({kind,body,payload,...(correlation_id?{correlation_id}:{})});
function harness(run='unique-run'){
 let memory=initialMemory(body,owner,context,policy,{run,source:'a',endpoints});const tape=[],sequences={a:0,b:0};
 const feed=(event,server=memory.server,seq)=>{
  if(['body.departed','body.arrived','body.gone','mc.state','mc.stuck','owner.instruction'].includes(event.kind)){seq??=sequences[server]+1;sequences[server]=Math.max(sequences[server],seq);}
  const input={event,server,session:endpoints[server],...(seq?{seq}:{})},before=cp(memory),out=step(input,memory);
  assert.deepEqual(memory,before);assert.deepEqual(out,step(input,before));memory=out.memory;tape.push({input,out:cp(out)});return out.actions;
 };
 const sent=a=>{assert.equal(dispatchable(a,memory),true);feed(ev('effect.sent',a),a.server);assert.equal(dispatchable(a,memory),false);return a;};
 const result=(a,p)=>feed(ev('mc.result',p,a.action.correlation_id),a.server);
 const start=()=>{
  const [model]=feed(ev('owner.instruction',{id:'i',player:owner,line:'Pip, dig out a 5 x 5 basement under the house.'}));sent(model);
  const actions=feed(ev('llm.reply',{reply:{type:'job',kind:'mine',profile:'basement'}},model.action.correlation_id));
  const query=actions.find(a=>a.action.kind==='mc.query');sent(query);
  const [go]=result(query,{status:'done',code:'queried',evidence:{what:'inventory',inventory:[]}});return go;
 };
 const lifecycle=(kind,server,seq=10)=>feed(ev(kind,{server:'b'}),server,seq);
 const ready=()=>{feed(ev('mc.state',{owner:{online:true}}),'b');return feed(ev('mesh.ready',{context,policy}),'b');};
 const cross=(go)=>{sent(go);result(go,{status:'cancelled',code:'crossing'});lifecycle('body.departed','a');lifecycle('body.arrived','b');return ready()[0];};
 const replay=()=>{let m=initialMemory(body,owner,context,policy,{run,source:'a',endpoints});for(const {input,out} of tape){assert.deepEqual(step(input,m),out);m=out.memory;}assert.deepEqual(m,memory);};
 return {feed,sent,result,start,lifecycle,ready,cross,replay,get memory(){return memory;}};
}
test('private unsent retirement frees the exact routed reply and inner ledger without a receipt or ban',()=>{
 const h=harness();
 for(let n=0;n<64;n++){
  const [reply]=h.feed(ev('owner.instruction',{id:`status-${n}`,player:owner,line:'Pip, status'}));
  assert.equal(reply.action.kind,'mc.reply');
  h.feed(ev('reply.unsent',{text:reply.action.payload.text},reply.action.correlation_id),reply.server);
  assert.equal(h.memory.pending[reply.action.correlation_id],undefined);
  assert.deepEqual(h.memory.inner.replies,{});assert.deepEqual(h.memory.inner.banned,[]);
 }
 assert.equal(Object.keys(h.memory.pending).length,0);assert.equal(h.memory.inner.status,'idle');h.replay();
});
for(const mutation of ['wrong-text','wrong-endpoint','wrong-session','inner-id','unknown-id','already-sent'])test(`unsent retirement rejects ${mutation}`,()=>{
 const h=harness(),[reply]=h.feed(ev('owner.instruction',{id:'status',player:owner,line:'Pip, status'}));
 if(mutation==='already-sent')h.sent(reply);
 const before=cp(h.memory),event=ev('reply.unsent',{text:mutation==='wrong-text'?'Other text.':reply.action.payload.text},
  mutation==='inner-id'?h.memory.pending[reply.action.correlation_id].inner.correlation_id:mutation==='unknown-id'?'unknown':reply.action.correlation_id);
 const input={event,server:mutation==='wrong-endpoint'?'b':'a',session:mutation==='wrong-session'?'old':endpoints[mutation==='wrong-endpoint'?'b':'a']};
 assert.deepEqual(step(input,h.memory),{actions:[],memory:before});
});

for(const value of ['__proto__','constructor','toString',null,0,[],{}])test(`unsent retirement rejects malformed/inherited identity ${JSON.stringify(value)}`,()=>{
 const h=harness(),[reply]=h.feed(ev('owner.instruction',{id:'status',player:owner,line:'Pip, status'})),before=cp(h.memory);
 const event=ev('reply.unsent',{text:reply.action.payload.text});event.correlation_id=value;
 assert.deepEqual(step({event,server:'a',session:endpoints.a},h.memory),{actions:[],memory:before});
 event.correlation_id=[reply.action.correlation_id];
 assert.deepEqual(step({event,server:'a',session:endpoints.a},h.memory),{actions:[],memory:before});
});

test('hub resumes a newly identified movement only after crossing terminal, departure, arrival, ready and full inventory reconciliation',()=>{
 const h=harness(),go=h.start(),probe=h.cross(go);assert.equal(h.memory.phase,'reconciling');assert.equal(probe.server,'b');assert.equal(probe.action.kind,'mc.query');
 assert.equal(dispatchable(go,h.memory),false);h.sent(probe);
 const [next]=h.result(probe,{status:'done',code:'queried',evidence:{what:'inventory',inventory:[]}});
 assert.equal(h.memory.phase,'active');assert.equal(next.server,'b');assert.equal(next.session,endpoints.b);assert.deepEqual(next.action.payload,go.action.payload);assert.notEqual(next.action.correlation_id,go.action.correlation_id);
 h.sent(next);const after=h.result(next,{status:'done',code:'arrived',evidence:{pos:{x:6,y:78,z:0}}});assert.equal(after[0].action.payload.what,'nearest_blocks');assert.equal(after[0].server,'b');
 const before=cp(h.memory);assert.deepEqual(h.result(go,{status:'done',code:'arrived',evidence:{pos:{x:6,y:78,z:0}}}),[]);assert.deepEqual(h.memory,before);
 assert.deepEqual(h.result(next,{status:'done',code:'arrived',evidence:{pos:{x:6,y:78,z:0}}}),[]);assert.deepEqual(h.memory,before);h.replay();
});
function permutations(xs){return xs.length?xs.flatMap((x,i)=>permutations(xs.filter((_,j)=>j!==i)).map(p=>[x,...p])):[[]];}
test('all six terminal/departure/arrival orders retain a single inventory probe and no early continuation',()=>{
 for(const order of permutations(['terminal','departed','arrived'])){
  const h=harness(),go=h.start();h.sent(go);let outputs=[];
  for(const part of order){
   outputs.push(...(part==='terminal'?h.result(go,{status:'cancelled',code:'crossing'}):h.lifecycle(`body.${part}`,part==='departed'?'a':'b')));
   assert.equal(outputs.length,0);
  }
  const [probe]=h.ready();assert.equal(probe.server,'b');assert.equal(h.memory.phase,'reconciling');assert.deepEqual(h.ready(),[]);
  assert.deepEqual(h.lifecycle('body.departed','a'),[]);assert.deepEqual(h.lifecycle('body.arrived','b'),[]);h.replay();
 }
});
test('queued but unsent movement and unsafe query/dig departure cannot resume',()=>{
 const h=harness(),go=h.start();const actions=h.lifecycle('body.departed','a');assert.equal(h.memory.phase,'failed');assert.equal(actions.length,2);assert.ok(actions.every(a=>a.action.kind==='mc.stop'));assert.equal(dispatchable(go,h.memory),false);
 const q=harness();const [model]=q.feed(ev('owner.instruction',{id:'i',player:owner,line:'Pip, dig'}));q.sent(model);
 q.feed(ev('llm.reply',{reply:{type:'job',kind:'mine',profile:'basement'}},model.action.correlation_id));
 q.lifecycle('body.departed','a');assert.equal(q.memory.phase,'failed');assert.equal(q.memory.generation,0);
});
test('destination cargo mismatch fails closed with retained cancellation barriers, no retry',()=>{
 const h=harness(),probe=h.cross(h.start());h.sent(probe);
 const stops=h.result(probe,{status:'done',code:'queried',evidence:{what:'inventory',inventory:[{item:'minecraft:dirt',count:1}]}});
 assert.equal(h.memory.failure,'destination-inventory-mismatch');assert.equal(stops.length,2);
 for(const stop of stops){h.sent(stop);assert.deepEqual(h.result(stop,{status:'rejected',code:'not_here'}),[]);assert.ok(h.memory.pending[stop.action.correlation_id]);}
 assert.equal(h.ready().length,0);h.replay();
});
test('source/epoch/payload fencing, duplicate lifecycle and receipts cannot mint destination effects',()=>{
 const h=harness(),go=h.start();assert.equal(dispatchable({...go,server:'b'},h.memory),false);assert.equal(dispatchable({...go,session:'wrong'},h.memory),false);
 assert.equal(dispatchable({...go,action:{...go.action,payload:{x:99,y:78,z:0,r:1}}},h.memory),false);
 h.sent(go);const before=cp(h.memory);
 const wrong={server:'a',session:'old',event:ev('body.departed',{server:'b'}),seq:1};assert.deepEqual(step(wrong,h.memory),{actions:[],memory:before});
 const fresh=harness('other-run');assert.equal(dispatchable(go,fresh.memory),false);
 // Preserve the already sent binding without resending it.
 h.result(go,{status:'cancelled',code:'crossing'});h.lifecycle('body.departed','a');h.lifecycle('body.arrived','b');const [p]=h.ready();h.sent(p);
 const [next]=h.result(p,{status:'done',code:'queried',evidence:{what:'inventory',inventory:[]}});
 const stable=cp(h.memory);h.lifecycle('body.departed','a');h.lifecycle('body.arrived','b');assert.deepEqual(h.memory,stable);assert.equal(dispatchable(next,h.memory),true);
 assert.deepEqual(h.feed(ev('mc.result',{status:'done',code:'queried',evidence:{what:'inventory',inventory:[]}},p.action.correlation_id),'a'),[]);assert.deepEqual(h.memory,stable);
});
test('stop, kill, closed sessions and context mismatch during transfer revoke all queued work permanently',()=>{
 for(const event of [ev('owner.instruction',{id:'stop',player:owner,line:'Pip, stop'}),ev('safety.kill'),ev('session.closed'),ev('body.gone')]){
  const h=harness(),go=h.start();h.sent(go);h.result(go,{status:'cancelled',code:'crossing'});h.feed(event,'a');assert.equal(h.memory.phase,'failed');assert.equal(dispatchable(go,h.memory),false);h.lifecycle('body.arrived','b');assert.deepEqual(h.ready(),[]);
 }
 const h=harness(),go=h.start();h.sent(go);h.result(go,{status:'cancelled',code:'crossing'});h.lifecycle('body.departed','a');h.lifecycle('body.arrived','b');
 h.feed(ev('mesh.ready',{context:{...context,session:'other'},policy}),'b');assert.equal(h.memory.failure,'destination-context-mismatch');
});
test('a sent reply crossing terminal cannot stand in for the actual movement terminal',()=>{
 const h=harness(),go=h.start();h.sent(go);
 const [reply]=h.feed(ev('owner.instruction',{id:'s',player:owner,line:'Pip, status'}));h.sent(reply);
 h.result(reply,{status:'cancelled',code:'crossing'});assert.equal(h.memory.failure,'crossing-terminal-not-movement');assert.equal(dispatchable(go,h.memory),false);
});
test('initial owner migration absence pauses, fresh destination presence is mandatory, later absence is permanent',()=>{
 const h=harness(),go=h.start();h.sent(go);h.result(go,{status:'cancelled',code:'crossing'});h.lifecycle('body.departed','a');h.lifecycle('body.arrived','b');
 h.feed(ev('mc.state',{owner:{online:false}}),'b');assert.equal(h.memory.phase,'transit');
 h.feed(ev('mesh.ready',{context,policy}),'b');assert.equal(h.memory.failure,'destination-context-mismatch');
 const n=harness(),probe=n.cross(n.start());assert.equal(dispatchable(probe,n.memory),true);
 n.feed(ev('mc.state',{owner:{online:false}}),'b');assert.equal(n.memory.failure,'destination-owner-left');assert.equal(dispatchable(probe,n.memory),false);
});
test('policy/context revocation and correlated stuck are not lost during either transfer phase',()=>{
 for(const reconciling of [false,true])for(const server of ['a','b'])for(const kind of ['reply.context','owner.context','mc.stuck']){
  const h=harness(),go=h.start();h.sent(go);h.result(go,{status:'cancelled',code:'crossing'});h.lifecycle('body.departed','a');h.lifecycle('body.arrived','b');
  if(reconciling)h.ready();
  const event=kind==='reply.context'?ev(kind,{...policy,owner_online:false}):kind==='owner.context'?ev(kind,{...context,session:'changed'}):ev(kind,{},go.action.correlation_id);
  h.feed(event,server);if(kind==='mc.stuck'&&server==='b')assert.notEqual(h.memory.phase,'failed');else assert.equal(h.memory.phase,'failed');
  h.replay();
 }
});
test('repeated stop with missing receipts retains bounded effects and uncertain text bans',()=>{
 const h=harness();h.start();
 for(let i=0;i<150;i++)for(const a of h.feed(ev('owner.instruction',{id:`stop-${i}`,player:owner,line:'Pip, stop'})))if(dispatchable(a,h.memory))h.sent(a);
 assert.ok(Object.keys(h.memory.pending).length<=4);assert.ok(h.memory.inner.banned.includes('I am stopping the job.'));h.replay();
});
test('uncertain source reply is permanently banned at crossing even when its dropped receipt arrives after activation',()=>{
 const h=harness(),go=h.start();h.sent(go);const [reply]=h.feed(ev('owner.instruction',{id:'s',player:owner,line:'Pip, status'}));h.sent(reply);
 h.result(go,{status:'cancelled',code:'crossing'});assert.ok(h.memory.inner.banned.includes(reply.action.payload.text));
 h.lifecycle('body.departed','a');h.lifecycle('body.arrived','b');const [probe]=h.ready();h.sent(probe);
 h.result(probe,{status:'done',code:'queried',evidence:{what:'inventory',inventory:[]}});
 h.result(reply,{status:'rejected',code:'moderation_dropped'});
 assert.equal(h.feed(ev('owner.instruction',{id:'s2',player:owner,line:'Pip, status'}),'b').length,0);h.replay();
});
test('offline integrated lifecycle conserves 138 dirt across two loaded handoffs despite JVM map-key order, exact receipts and return-follow',()=>{
 const h=harness(),queue=h.feed(ev('owner.instruction',{id:'job',player:owner,line:'Pip, dig out a 5 x 5 basement under the house.'}));
 let cargo=0,source=0,dest=0,crossings=0,models=0,follows=0,peak=0;
 const stacks=()=>Array.from({length:Math.ceil(cargo/64)},(_,i)=>({item:'minecraft:dirt',count:Math.min(64,cargo-i*64)}));
 for(let n=0;queue.length;n++){
  assert.ok(n<800);const effect=queue.shift();if(!dispatchable(effect,h.memory))continue;
  h.sent(effect);const a=effect.action;assert.ok(a.correlation_id.length<=128);let code,evidence={};
  if(a.kind==='llm.complete'){models++;queue.push(...h.feed(ev('llm.reply',{reply:{type:'job',kind:'mine',profile:'basement'}},a.correlation_id),effect.server));continue;}
  if(a.kind==='mc.goto'&&h.memory.inner.core.job.phase==='move'&&h.memory.inner.core.job.cleared>=[20,100][crossings]){
   const from=effect.server,to=from==='a'?'b':'a';crossings++;
   h.result(effect,{status:'cancelled',code:'crossing'});
   h.feed(ev('body.arrived',{server:to}),to,100+crossings*10);h.feed(ev('body.departed',{server:to}),from,100+crossings*10);
   h.feed(ev('mc.state',{owner:{online:true}}),to);queue.push(...h.feed(ev('mesh.ready',{context,policy}),to));continue;
  }
  if(a.kind==='mc.reply')code='shown';
  else if(a.kind==='mc.query'&&a.payload.what==='inventory'){code='queried';evidence={what:'inventory',inventory:h.memory.phase==='reconciling'?stacks().map(({item,count})=>({count,item})):stacks()};peak=Math.max(peak,stacks().length);}
  else if(a.kind==='mc.query'){code='queried';evidence={what:'nearest_blocks',blocks:h.memory.inner.core.job.plan[h.memory.inner.core.job.cursor].cells.map(pos=>({pos,block:'minecraft:dirt'}))};}
  else if(a.kind==='mc.goto'){code='arrived';evidence={pos:a.payload.player?context.params.origin:{x:a.payload.x,y:a.payload.y,z:a.payload.z}};}
  else if(a.kind==='mc.follow'){follows++;code='deadline_reached';evidence={pos:context.params.origin};}
  else if(a.kind==='mc.dig'){cargo++;code='broken';evidence={changed:[{pos:{x:a.payload.x,y:a.payload.y,z:a.payload.z},from:'minecraft:dirt',to:'minecraft:air'}]};}
  else if(a.kind==='mc.store'){cargo-=a.payload.count;if(a.payload.x===context.params.staging.x)source+=a.payload.count;else dest+=a.payload.count;code='stored';evidence={item:'minecraft:dirt',count:a.payload.count};}
  else if(a.kind==='mc.take'){cargo+=a.payload.count;source-=a.payload.count;code='taken';evidence={item:'minecraft:dirt',count:a.payload.count};}
  else if(a.kind==='mc.view_container'){code='container_viewed';evidence={items:Array.from({length:Math.ceil(source/64)},(_,i)=>({slot:i,item:'minecraft:dirt',count:Math.min(64,source-i*64)}))};}
  else assert.fail(a.kind);
  const next=h.result(effect,{status:'done',code,evidence});const before=cp(h.memory);assert.deepEqual(h.result(effect,{status:'done',code,evidence}),[]);assert.deepEqual(h.memory,before);queue.push(...next);
 }
 assert.equal(crossings,2);assert.equal(models,1);assert.equal(follows,1);assert.equal(peak,3);assert.equal(dest,138);assert.equal(source,0);assert.equal(cargo,0);assert.equal(h.memory.inner.core.job.cleared,138);assert.equal(h.memory.inner.status,'idle-follow');h.replay();
});
test('prior-visit positive owner state cannot authorize readiness; stale chat/state cannot revoke a later route',()=>{
 const h=harness(),go=h.start();h.sent(go);h.result(go,{status:'cancelled',code:'crossing'});h.lifecycle('body.departed','a');h.lifecycle('body.arrived','b');
 const before=cp(h.memory);
 const stale={server:'b',session:endpoints.b,seq:9,event:ev('mc.state',{owner:{online:true}})};
 assert.deepEqual(step(stale,h.memory),{actions:[],memory:before});
 h.feed(ev('mesh.ready',{context,policy}),'b');assert.equal(h.memory.failure,'destination-context-mismatch');
 const n=harness(),probe=n.cross(n.start());n.sent(probe);n.result(probe,{status:'done',code:'queried',evidence:{what:'inventory',inventory:[]}});
 const saved=cp(n.memory);
 for(const event of [ev('mc.state',{owner:{online:false}}),ev('owner.instruction',{id:'late-stop',player:owner,line:'Pip, stop'})])assert.deepEqual(step({server:'b',session:endpoints.b,seq:10,event},n.memory),{actions:[],memory:saved});
});
