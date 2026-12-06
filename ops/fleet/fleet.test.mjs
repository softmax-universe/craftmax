import test from 'node:test';
import assert from 'node:assert/strict';
import {Connector} from '../../connector/index.mjs';
import {endpoint,until,bodyId} from '../../connector/test/endpoint.mjs';
import {Metrics,observeConnector} from '../metrics/metrics.mjs';
import {Fleet,serveFleet,states,stateOf} from './fleet.mjs';
import {initialMemory,step} from '../../minds/core/index.js';

async function rig(t, sizes=[500,500],options={}) {
  const endpoints=[];let offset=0;
  for(let i=0;i<sizes.length;i++){
    endpoints.push(await endpoint(t,{id:`server-${i}`,bodies:Array.from({length:sizes[i]},()=>bodyId(++offset))}));
  }
  const c=new Connector({servers:endpoints.map(e=>e.config),minIntervalMs:1,silenceMs:1000,pingMs:100,random:()=>0,...options.connectorOptions});
  const metrics=new Metrics({servers:endpoints.map(e=>e.id)});
  const observation=observeConnector(c,id=>metrics.scope(id,'unknown'),{localScope:metrics.scope(endpoints[0].id,'unknown')});
  const fleet=new Fleet(c,{servers:endpoints.map(e=>e.id),metrics,...options});
  t.after(()=>{fleet.close();observation.close();c.stop();});
  const server=await serveFleet(fleet,{metrics,refresh:()=>observation.refresh()});
  t.after(()=>new Promise(r=>server.close(r)));
  c.start();await until(()=>c.routes.size===offset);
  return {c,endpoints,metrics,fleet,observation,url:`http://127.0.0.1:${server.address().port}`};
}
const pageCounts=html=>Object.fromEntries([...html.matchAll(/<tr data-server="([^"]+)">([\s\S]*?)<\/tr>/g)].map(([,id,row])=>[id,Object.fromEntries([...row.matchAll(/data-state="([^"]+)">(\d+)</g)].map(([,state,n])=>[state,Number(n)]))]));

test('T-VIZ-fleet: page and exported counts match independent 1,000-helper rig exactly; killed endpoint disconnects within 15s',async t=>{
  const {c,endpoints,fleet,url}=await rig(t);
  const expected={};
  for(const e of endpoints){
    expected[e.id]=Object.fromEntries(states.map(s=>[s,0]));
    for(const [i,body] of e.bodies.entries()){
      const state=states[i%5];expected[e.id][state]++;
      assert.equal(fleet.observe(body,c.routes.get(body),{state}),true);
    }
  }
  let response=await fetch(url);assert.equal(response.status,200);
  const html=await response.text();assert.deepEqual(pageCounts(html),expected);
  assert.match(html,/http-equiv="refresh" content="2"/);
  assert.doesNotMatch(html,/h_[a-f0-9]{8}|p_owner|fixture-token/);
  const metricsText=await (await fetch(url+'/metrics')).text();
  for(const [server,counts] of Object.entries(expected))for(const [state,count] of Object.entries(counts))assert.ok(metricsText.includes(`craftmax_helpers{kind="unknown",server="${server}",state="${state}"} ${count}\n`));
  // Terminate the actual adapter endpoint, not the connector or a planted gauge.
  endpoints[0].wss.removeAllListeners('connection');
  const killed=performance.now();for(const ws of endpoints[0].wss.clients)ws.terminate();
  await until(()=>!c.health()[0].ready);
  const disconnected=pageCounts(await (await fetch(url)).text());
  assert.equal(disconnected['server-0'].disconnected,500);
  assert.equal(Object.values(disconnected['server-0']).reduce((a,b)=>a+b),500);
  assert.deepEqual(disconnected['server-1'],expected['server-1']);
  assert.ok(performance.now()-killed+2000<15000);
  console.log(`fleet acceptance: helpers=1000; count error=0%; killed-server disconnected=500; observed=${Math.ceil(performance.now()-killed)}ms; page refresh=2000ms`);
});

test('silent server is detected by real Connector watchdog and page polling inside 15s',async t=>{
  const {c,endpoints,url}=await rig(t,[2],{connectorOptions:{silenceMs:10000,pingMs:1000}});
  const ws=endpoints[0].latest;ws._autoPong=false;
  const start=performance.now();await until(()=>!c.health()[0].ready,13000);
  assert.equal(pageCounts(await (await fetch(url)).text())['server-0'].disconnected,2);
  assert.ok(performance.now()-start+2000<15000);
});

test('route identity fences stale observations, migration, gone, reconnect and missed roster',async t=>{
  const {c,endpoints,fleet}=await rig(t,[2,1]);
  const body=bodyId(1),old=c.routes.get(body);
  fleet.observe(body,old,{state:'working'});
  endpoints[1].announce(endpoints[1].latest,body);
  await until(()=>c.routes.get(body)?.server==='server-1');
  assert.equal(fleet.observe(body,old,{state:'stuck'}),false);
  let rows=fleet.snapshot().servers;assert.equal(rows[0].counts.waiting,1);assert.equal(rows[1].counts.waiting,2);
  endpoints[0].gone(endpoints[0].latest,body);await new Promise(r=>setTimeout(r,20));
  assert.equal(fleet.snapshot().total,3);
  endpoints[1].gone(endpoints[1].latest,body);await until(()=>!c.routes.has(body));assert.equal(fleet.snapshot().total,2);
  // A stopped connection loses routes, but the fleet retains last-known bodies.
  c.stop();assert.equal(fleet.snapshot().servers.reduce((n,s)=>n+s.counts.disconnected,0),2);
  c.start();await until(()=>c.routes.size===3);assert.equal(fleet.snapshot().total,3);
  assert.equal(fleet.observe(body,old,{state:'working'}),false);
});

test('core memory projection and reducer decorator preserve output and route fence',async t=>{
  const {c,fleet}=await rig(t,[1]);const body=bodyId(1),route=c.routes.get(body);
  assert.equal(stateOf(initialMemory(body)),'waiting');
  assert.equal(stateOf({job:{status:'needs-help'}}),'stuck');
  assert.equal(stateOf({job:{status:'done'}}),'waiting');
  assert.equal(stateOf({job:{status:'working'}}),'working');
  const memory=initialMemory(body),event={kind:'job.start',body,payload:{id:'job',kind:'move-block',params:{from:{x:0,y:77,z:0},to:{x:1,y:77,z:0},block:'minecraft:dirt'}}};
  const decorated=fleet.step(step,()=>route);
  assert.deepEqual(decorated(event,memory),step(event,memory));
  assert.equal(fleet.snapshot().servers[0].counts.working,1);
  assert.equal(fleet.observe(body,route,{state:'away'}),true);assert.equal(fleet.snapshot().servers[0].counts.away,1);
  fleet.observe(body,route,{state:'killed'});assert.equal(fleet.snapshot().servers[0].counts.killed,1);
});

test('read-only routes, safe policy markers, bounded capacity and telemetry failure are explicit',async t=>{
  const {fleet,url,metrics}=await rig(t,[1]);
  for(const method of ['POST','PUT','DELETE','PATCH'])assert.equal((await fetch(url+'/fleet.json',{method})).status,405);
  assert.equal((await fetch(url+'/unknown')).status,404);
  fleet.mark({server:'server-0',type:'kill-switch',value:'on'});
  fleet.mark({server:'server-0',type:'staged-opening',value:'list'});
  assert.throws(()=>fleet.mark({server:'server-0',type:'kill-switch',value:'<script>'}));
  const data=await (await fetch(url+'/fleet.json')).json();assert.equal(data.events.length,2);
  const html=await (await fetch(url)).text();assert.match(html,/kill-switch: on/);assert.match(html,/#triage/);
  metrics.scope('server-0','unknown').unavailable();assert.equal((await fetch(url)).status,503);
  assert.equal((await fetch(url+'/fleet.json')).status,503);
});

for(const reason of ['killed','switched_off'])test(`actual body.gone ${reason} is killed while connected, disconnected on transport loss, reset on reappearance`,async t=>{
  const {c,endpoints,fleet,url}=await rig(t,[1]);const e=endpoints[0],body=e.bodies[0];
  e.latest.send(JSON.stringify({jsonrpc:'2.0',method:'body.gone',params:{body,seq:++e.latest.seq,at:Date.now(),data:{reason}}}));
  await until(()=>!c.routes.has(body));
  let counts=pageCounts(await (await fetch(url)).text())['server-0'];assert.equal(counts.killed,1);assert.equal(counts.disconnected,0);
  c.stop();assert.equal(fleet.snapshot().servers[0].counts.disconnected,1);
  c.start();await until(()=>c.routes.has(body));assert.equal(fleet.snapshot().servers[0].counts.waiting,1);
});

test('observer route lookup failure never prevents or changes reducer execution',async t=>{
  const {fleet,url}=await rig(t,[1]);let calls=0;const output={memory:{body:bodyId(1)},actions:[{kind:'mc.stop'}]};
  const decorated=fleet.step(()=>{calls++;return output;},()=>{throw Error('observer failure');});
  assert.equal(decorated({},output.memory),output);assert.equal(calls,1);
  assert.equal((await fetch(url)).status,503);
});

test('diagnostics consume actual Connector reject metrics and preserve unknown latency',async t=>{
  let now=0;const {endpoints,metrics,fleet,observation,url}=await rig(t,[1],{now:()=>now});
  let row=fleet.snapshot().servers[0];assert.equal(row.rejectsPerSecond,null);assert.equal(row.replyMeanSeconds,null);
  endpoints[0].respond=(ws,m)=>ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'rejected',code:'not_in_claim',note:'',evidence:{}}}));
  assert.equal((await observation.act('mc.stop',bodyId(1))).result.code,'not_in_claim');
  now=2000;row=fleet.snapshot().servers[0];assert.equal(row.rejectsPerSecond.not_in_claim,0.5);
  const scope=metrics.scope('server-0','unknown');scope.observe('reply_latency_seconds',2,{surface:'owner'});scope.observe('reply_latency_seconds',4,{surface:'villager'});
  assert.equal(fleet.snapshot().servers[0].replyMeanSeconds,3);
  const html=await (await fetch(url)).text();assert.match(html,/not_in_claim: 0.500\/s/);assert.match(html,/3.000s/);
});

test('capacity overflow latches page unavailable without disconnecting game transport',async t=>{
  const {c,endpoints,url}=await rig(t,[1],{maxBodies:1});
  endpoints[0].announce(endpoints[0].latest,bodyId(2));await until(()=>c.routes.size===2);
  assert.equal(c.health()[0].ready,true);assert.equal((await fetch(url)).status,503);
});

test('policy markers retain only128 bounded entries and snapshots cannot mutate them',async t=>{
  const {fleet}=await rig(t,[1]);
  for(let n=0;n<200;n++)fleet.mark({server:'server-0',type:'kill-switch',value:n%2?'off':'on'});
  let data=fleet.snapshot();assert.equal(data.events.length,128);data.events[0].value='bad';assert.notEqual(fleet.snapshot().events[0].value,'bad');
  fleet.close();assert.throws(()=>fleet.snapshot(),/unavailable/);
});

test('missing metrics remain unknown across requests, not a zero reject rate',async t=>{
  const {c}=await rig(t,[1]);let now=0;
  const fleet=new Fleet(c,{servers:['server-0'],now:()=>now});t.after(()=>fleet.close());
  assert.equal(fleet.snapshot().servers[0].rejectsPerSecond,null);now=2000;
  assert.equal(fleet.snapshot().servers[0].rejectsPerSecond,null);
});

test('killed tombstone does not claim live state in an unconfirmed replacement session',async t=>{
  const {c,endpoints,fleet}=await rig(t,[1]);const e=endpoints[0],body=e.bodies[0];
  e.latest.send(JSON.stringify({jsonrpc:'2.0',method:'body.gone',params:{body,seq:++e.latest.seq,at:Date.now(),data:{reason:'killed'}}}));
  await until(()=>!c.routes.has(body));assert.equal(fleet.snapshot().servers[0].counts.killed,1);
  e.bodies.splice(0);c.stop();c.start();await until(()=>c.health()[0].ready);
  const row=fleet.snapshot().servers[0];assert.equal(row.counts.disconnected,1);assert.equal(row.counts.killed,0);
});

test('failed constructor does not leak a connector event listener',async t=>{
  const {c}=await rig(t,[2]);const before=c.listenerCount('notification');
  assert.throws(()=>new Fleet(c,{servers:['server-0'],maxBodies:1}),/capacity/);
  assert.equal(c.listenerCount('notification'),before);
});

test('fleet refuses watchdog settings that cannot meet the disconnect SLA',()=>{
  const c=new Connector({servers:[]});
  assert.throws(()=>new Fleet(c,{servers:['a']}),/watchdog/);
});
