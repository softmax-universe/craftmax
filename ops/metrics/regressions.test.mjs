import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {Metrics,serveMetrics,observeConnector,observeStep,observeModel} from './metrics.mjs';
import {initialMemory,step} from '../../minds/core/index.js';
import {Connector} from '../../connector/index.mjs';
import {endpoint,until,bodyId} from '../../connector/test/endpoint.mjs';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

for(const name of ['escalations_total','model_latency_seconds'])test(`finite inputs cannot overflow ${name}`,async t=>{
  const metrics=new Metrics({servers:['fixture']}),scope=metrics.scope('fixture','allay');
  scope.add(name,Number.MAX_VALUE);
  assert.doesNotThrow(()=>metrics.text());
  assert.throws(()=>scope.add(name,Number.MAX_VALUE),/overflow/);
  assert.throws(()=>metrics.text(),/observation failed/);
  const server=await serveMetrics(metrics);
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const response=await fetch(`http://127.0.0.1:${server.address().port}/metrics`);
  assert.equal(response.status,503);
  assert.equal(await response.text(),'metrics unavailable\n');
});

test('throwing observer clocks fail telemetry, not Connector or model dispatch',async()=>{
  for(const modelFails of [false,true]){
    const metrics=new Metrics({servers:['fixture']});const scope=metrics.scope('fixture','allay');
    const fail=()=>{throw new Error('clock unavailable');};let acts=0,models=0;
    const result={source:'adapter',result:{status:'done',code:'stopped'}};
    const c=new EventEmitter();c.routes=new Map([['private',{server:'a'}]]);c.health=()=>[];c.act=async()=>{acts++;return result;};
    const observed=observeConnector(c,()=>scope,{localScope:scope,now:fail});
    assert.equal(await observed.act('mc.stop','private'),result);assert.equal(acts,1);observed.close();
    const error=new Error('model error'),reply={payload:{reply:{ok:true}}};
    const port=observeModel({dispatch:async()=>{models++;if(modelFails)throw error;return reply;}},scope,{now:fail});
    if(modelFails)await assert.rejects(port.dispatch({}),e=>e===error);else assert.equal(await port.dispatch({}),reply);
    assert.equal(models,1);assert.throws(()=>metrics.text(),/observation failed/);
  }
});

test('owner receipt identity cannot alias after real Connector reconnect resets sequence',async t=>{
  const root=await mkdtemp(join(tmpdir(),'metrics-session-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const e=await endpoint(t);let now=0;
  e.respond=(ws,m)=>ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'done',code:'shown',note:'',evidence:{shown:m.params.args.text,moderation:'passed'}}}));
  const c=new Connector({servers:[e.config],minIntervalMs:1,textSafety:{root,context:()=>({owner:'p_owner1',available:true,policy:{data_class:'minor',reply_chars:{minor:120,adult:300},owner_online:true,reply_allowed:true}})}});
  const metrics=new Metrics({servers:['fixture']});const scope=metrics.scope('fixture','allay');
  const observed=observeConnector(c,()=>scope,{localScope:scope,now:()=>now});
  t.after(()=>{observed.close();c.stop();});c.start();await until(()=>c.routes.size===1);
  const event=JSON.parse(await readFile(new URL('../../spec/v0.1/examples/valid/event.mc.heard.json',import.meta.url))).message;
  const heard=()=>new Promise(resolve=>{const listener=({message})=>{if(message.method==='mc.heard'){c.off('notification',listener);resolve(message);}};c.on('notification',listener);const m=structuredClone(event);Object.assign(m.params,{body:bodyId(1),seq:++e.latest.seq,at:Date.now()});e.latest.send(JSON.stringify(m));});
  const old=await heard();c.stop();c.start();await until(()=>c.routes.size===1);now=9000;const fresh=await heard();
  assert.equal(old.params.seq,fresh.params.seq);assert.notEqual(old,fresh);
  const args={text:'I can help with Minecraft jobs inside your claim.'};
  assert.equal((await observed.act('mc.reply',bodyId(1),args,undefined,old)).result.code,'shown');
  assert.match(metrics.text(),/reply_latency_seconds_count\{kind="allay",server="fixture",surface="owner"\} 0\n/);
  await new Promise(r=>setTimeout(r,70));now=10000;
  assert.equal((await observed.act('mc.reply',bodyId(1),args,undefined,fresh)).result.code,'shown');
  assert.match(metrics.text(),/reply_latency_seconds_sum\{kind="allay",server="fixture",surface="owner"\} 1\n/);
});

test('recoverable build disconnect is not a terminal stopped job',()=>{
  const metrics=new Metrics({servers:['fixture']});const scope=metrics.scope('fixture','allay');
  const decorated=observeStep(step,scope);let m=initialMemory('build-body');
  const feed=(kind,payload,correlation_id)=>{const out=decorated({kind,body:'build-body',payload,correlation_id},m);m=out.memory;return out.actions;};
  feed('build.context',{createdAtMs:100,claimRevision:'v1'});
  feed('job.start',{id:'one-build',kind:'build',params:{source:{x:-6,y:78,z:0},shape:'floor',origin:{x:0,y:78,z:0},size:{width:1,depth:1},block:'minecraft:oak_planks'}});
  feed('transport.disconnected',{});
  assert.equal(m.resumeEligible,true);
  assert.match(metrics.text(),/jobs_total\{kind="allay",outcome="stopped",server="fixture"\} 0\n/);
  let queue=feed('body.appeared',{session:'fresh',nowMs:200,maxAgeMs:1000,claimRevision:'v1'}),hand=null,placed=false;
  for(let n=0;queue.length;n++){
    assert.ok(n<100);const a=queue.shift();let code,evidence={};
    if(a.kind==='mc.stop')code='stopped';
    else if(a.kind==='mc.goto'){code='arrived';evidence={pos:a.payload};}
    else if(a.kind==='mc.query'){code='queried';evidence=a.payload.what==='inventory'?{what:'inventory',inventory:hand?[hand]:[]}:{what:'nearest_blocks',blocks:[{pos:{x:0,y:77,z:0},block:'minecraft:stone'},...(placed?[{pos:{x:0,y:78,z:0},block:'minecraft:oak_planks'}]:[])]};}
    else if(a.kind==='mc.view_container'){code='container_viewed';evidence={items:[{slot:0,item:'minecraft:oak_planks',count:1}]};}
    else if(a.kind==='mc.take'){code='taken';hand={item:'minecraft:oak_planks',count:1};evidence={...hand,held:hand};}
    else if(a.kind==='mc.place'){code='placed';placed=true;hand=null;evidence={changed:[{pos:{x:0,y:78,z:0},from:'minecraft:air',to:'minecraft:oak_planks'}],held:null};}
    else if(a.kind==='mc.reply'){code='shown';evidence={shown:a.payload.text,moderation:'passed'};}
    else assert.fail(a.kind);
    queue.push(...feed('mc.result',{status:'done',code,evidence},a.correlation_id));
  }
  assert.equal(m.job.status,'done');assert.equal(placed,true);
  assert.match(metrics.text(),/jobs_total\{kind="allay",outcome="done",server="fixture"\} 1\n/);
  assert.match(metrics.text(),/jobs_total\{kind="allay",outcome="stopped",server="fixture"\} 0\n/);
});

for (const invalidation of ['gone','disconnect','route-replacement','route-before-dispatch']) test(`deferred reply cannot account ${invalidation}-invalidated correlation`,async()=>{
  const metrics=new Metrics({servers:['fixture']});const scope=metrics.scope('fixture','allay');
  let now=0,finish;
  const c=new EventEmitter();c.routes=new Map([['private',{server:'a'}]]);c.health=()=>[{id:'a',ready:true}];
  c.act=()=>new Promise(r=>{finish=r;});
  const observed=observeConnector(c,()=>scope,{localScope:scope,now:()=>now});
  const receipt={method:'mc.heard',params:{body:'private',at:0,seq:1}};
  c.emit('notification',{server:'a',message:receipt});
  if(invalidation==='route-before-dispatch')c.routes.set('private',{server:'a'});
  const pending=observed.act('mc.reply','private',undefined,undefined,receipt);
  if(invalidation==='gone')c.emit('notification',{server:'a',message:{method:'body.gone',params:{body:'private',at:0,seq:1}}});
  if(invalidation==='disconnect')c.emit('status',{server:'a',state:'backoff'});
  if(invalidation==='route-replacement')c.routes.set('private',{server:'a'});
  now=9000;finish({source:'adapter',result:{status:'done',code:'shown'}});await pending;
  assert.match(metrics.text(),/reply_latency_seconds_count\{kind="allay",server="fixture",surface="owner"\} 0/);
  observed.close();
});

test('concurrent completions account one first-heard correlation once',async()=>{
  const metrics=new Metrics({servers:['fixture']});const scope=metrics.scope('fixture','allay');
  let now=0;const finish=[];
  const c=new EventEmitter();c.routes=new Map([['private',{server:'a'}]]);c.health=()=>[{id:'a',ready:true}];
  c.act=()=>new Promise(r=>finish.push(r));
  const observed=observeConnector(c,()=>scope,{localScope:scope,now:()=>now});
  const receipt={method:'mc.heard',params:{body:'private',at:0,seq:1}};
  c.emit('notification',{server:'a',message:receipt});
  const a=observed.act('mc.reply','private',undefined,undefined,receipt),b=observed.act('mc.reply','private',undefined,undefined,receipt);
  now=2000;for(const resolve of finish)resolve({source:'adapter',result:{status:'done',code:'shown'}});
  await Promise.all([a,b]);
  assert.match(metrics.text(),/reply_latency_seconds_count\{kind="allay",server="fixture",surface="owner"\} 1/);
  assert.match(metrics.text(),/reply_latency_seconds_sum\{kind="allay",server="fixture",surface="owner"\} 2/);
  observed.close();
});

for(const invalidation of ['new-click','gone','disconnect','route-replacement','route-before-dispatch','wrong-token'])test(`villager completion preserves click and route fences: ${invalidation}`,async()=>{
  const metrics=new Metrics({servers:['fixture']});const scope=metrics.scope('fixture','villager');
  let now=0;const finish=[];
  const c=new EventEmitter();c.routes=new Map([['private',{server:'a'}]]);c.health=()=>[{id:'a',ready:true}];
  const completed=new WeakMap();c.actionObservation=r=>completed.get(r);
  c.act=(op,body,args)=>{const click=args?.click;return new Promise(resolve=>finish.push(r=>{completed.set(r,{op,body,click});resolve(r);}));};
  const observed=observeConnector(c,()=>scope,{localScope:scope,now:()=>now});
  const clicked=click=>c.emit('notification',{server:'a',message:{method:'villager.clicked',params:{body:'private',at:0,data:{click}}}});
  clicked('one');
  if(invalidation==='route-before-dispatch')c.routes.set('private',{server:'a'});
  const first=observed.act('villager.say','private',{click:invalidation==='wrong-token'?'wrong':'one'});
  if(invalidation==='new-click'){now=9000;clicked('two');}
  if(invalidation==='gone')c.emit('notification',{server:'a',message:{method:'body.gone',params:{body:'private',at:0,seq:1}}});
  if(invalidation==='disconnect')c.emit('status',{server:'a',state:'backoff'});
  if(invalidation==='route-replacement')c.routes.set('private',{server:'a'});
  now=10000;finish.shift()({source:'adapter',result:{status:'done',code:'shown'}});await first;
  assert.match(metrics.text(),/reply_latency_seconds_count\{kind="villager",server="fixture",surface="villager"\} 0\n/);
  if(invalidation==='new-click'||invalidation==='wrong-token'){
    const second=observed.act('villager.say','private',{click:invalidation==='new-click'?'two':'one'});
    finish.shift()({source:'adapter',result:{status:'done',code:'shown'}});await second;
    assert.match(metrics.text(),/reply_latency_seconds_count\{kind="villager",server="fixture",surface="villager"\} 1\n/);
    assert.match(metrics.text(),new RegExp('reply_latency_seconds_sum\\{kind="villager",server="fixture",surface="villager"\\} '+(invalidation==='new-click'?1:10)+'\\n'));
  }
  observed.close();
});

test('external signal registration distinguishes absent billing from a known zero invoice',()=>{
  const metrics=new Metrics({servers:['fixture']});const scope=metrics.scope('fixture','allay');
  scope.enable('helper_seconds_total');scope.add('helper_seconds_total',3600);
  assert.doesNotMatch(metrics.text(),/^craftmax_model_spend_usd_total\{/m);
  assert.throws(()=>scope.add('model_spend_usd_total',0),/register authoritative producer/);
  scope.enable('model_spend_usd_total');
  assert.match(metrics.text(),/model_spend_usd_total\{kind="allay",server="fixture"\} 0/);
});

for(const hostFirst of [true,false])test(`real Connector villager latency binds second click token: hostFirst=${hostFirst}`,async t=>{
  const root=await mkdtemp(join(tmpdir(),'metrics-click-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const e=await endpoint(t);let click='click-1',now=0;
  e.respond=(ws,m)=>ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'done',code:'shown',note:'',evidence:{shown:m.params.args.text,moderation:'passed'}}}));
  const c=new Connector({servers:[e.config],minIntervalMs:1,textSafety:{root,context:()=>({owner:'p_owner1',available:true,villager:bodyId(1),click,policy:{data_class:'minor',reply_chars:{minor:120,adult:300},owner_online:true,reply_allowed:true}})}});
  const metrics=new Metrics({servers:['fixture']});const scope=metrics.scope('fixture','villager');
  let observed,pending,received=0;
  const host=({message})=>{if(message.method==='villager.clicked'){
    received++;click=message.params.data.click;
    if(click==='click-2'){now=10000;pending=observed.act('villager.say',bodyId(1),{villager:bodyId(1),player:'p_owner1',click,text:'Welcome to the village.'});}
  }};
  if(hostFirst)c.on('notification',host);
  observed=observeConnector(c,()=>scope,{localScope:scope,now:()=>now});
  if(!hostFirst)c.on('notification',host);
  t.after(()=>{observed.close();c.stop();});c.start();await until(()=>c.routes.size===1);
  c.routes.get(bodyId(1)).capabilities.ops.push('villager.say');
  const event=JSON.parse(await readFile(new URL('../../spec/v0.1/examples/valid/event.villager.clicked.json',import.meta.url))).message;
  const send=token=>{const m=structuredClone(event);Object.assign(m.params,{body:bodyId(1),seq:++e.latest.seq,at:Date.now()});Object.assign(m.params.data,{villager:bodyId(1),player:'p_owner1',click:token});e.latest.send(JSON.stringify(m));};
  send('click-1');await until(()=>received===1);
  now=9000;send('click-2');await until(()=>pending!==undefined);
  const out=await pending;assert.equal(out.source,'adapter');assert.equal(out.result.code,'shown');
  assert.equal(e.applications.at(-1).params.args.click,'click-2');
  assert.match(metrics.text(),/reply_latency_seconds_count\{kind="villager",server="fixture",surface="villager"\} 1\n/);
  assert.match(metrics.text(),/reply_latency_seconds_sum\{kind="villager",server="fixture",surface="villager"\} 1\n/);
});

for(const hostFirst of [true,false])test(`real Connector reply latency ignores host listener registration order: hostFirst=${hostFirst}`,async t=>{
  const root=await mkdtemp(join(tmpdir(),'metrics-text-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const e=await endpoint(t);
  e.respond=(ws,m)=>ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'done',code:'shown',note:'',evidence:{shown:m.params.args.text,moderation:'passed'}}}));
  const c=new Connector({servers:[e.config],minIntervalMs:1,textSafety:{root,context:()=>({owner:'p_owner1',available:true,policy:{data_class:'minor',reply_chars:{minor:120,adult:300},owner_online:true,reply_allowed:true}})}});
  const metrics=new Metrics({servers:['fixture']});const scope=metrics.scope('fixture','allay');
  let observed,pending,received=0,now=0;
  const host=({server,message})=>{if(message.method==='mc.heard'){received++;if(received===2){now=61000;pending=observed.act('mc.reply',bodyId(1),{text:'I can help with Minecraft jobs inside your claim.'},undefined,message);}}};
  if(hostFirst)c.on('notification',host);
  observed=observeConnector(c,()=>scope,{localScope:scope,now:()=>now});
  if(!hostFirst)c.on('notification',host);
  t.after(()=>{observed.close();c.stop();});c.start();await until(()=>c.routes.size===1);
  const heard=JSON.parse(await readFile(new URL('../../spec/v0.1/examples/valid/event.mc.heard.json',import.meta.url))).message;
  Object.assign(heard.params,{body:bodyId(1),seq:++e.latest.seq,at:Date.now()});
  e.latest.send(JSON.stringify(heard));await until(()=>received===1);
  now=60000;heard.params.seq=++e.latest.seq;e.latest.send(JSON.stringify(heard));await until(()=>pending!==undefined);
  const out=await pending;assert.equal(out.source,'adapter');assert.equal(out.result.code,'shown');
  assert.match(metrics.text(),/reply_latency_seconds_count\{kind="allay",server="fixture",surface="owner"\} 1\n/);
  assert.match(metrics.text(),/reply_latency_seconds_sum\{kind="allay",server="fixture",surface="owner"\} 1\n/);
});
