import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {Metrics, definitions, serveMetrics, observeConnector, observeStep, observeModel} from './metrics.mjs';
import {Connector} from '../../connector/index.mjs';
import {endpoint, until, bodyId} from '../../connector/test/endpoint.mjs';
import {initialMemory,step} from '../../minds/core/index.js';
import {createModelPort,recordedBackend} from '../../minds/model-port/index.js';
const setup = options => { const metrics = new Metrics({servers:['fixture-a','fixture-b'],...options}); return {metrics,scope:metrics.scope('fixture-a','allay')}; };
const job = {kind:'job.start',body:'private-body',payload:{id:'private-job',kind:'move-block',params:{from:{x:0,y:77,z:0},to:{x:1,y:77,z:0},block:'minecraft:dirt'}}};

test('closed labels: no identities, arbitrary error codes, free-form labels or nonfinite/negative values', () => {
  const {metrics,scope} = setup();
  for (const labels of [{player:'David'}, {body:'Pip'}, {owner:'h_secret'}, {kind:'Pip'}, {server:'fixture-b'}, {outcome:'private-error'}]) {
    assert.throws(() => scope.add('model_requests_total',1,labels));
  }
  for (const value of [NaN,Infinity,-1,'1']) assert.throws(() => scope.add('escalations_total',value));
  scope.action({source:'adapter', result:{status:'rejected',code:'Pip-secret-token'}});
  const text = metrics.text(); assert.match(text,/code="other"/); assert.doesNotMatch(text,/Pip|David|private|secret/);
  assert.throws(() => metrics.scope('Pip','allay')); assert.throws(() => metrics.scope('fixture-a','Pip'));
  assert.throws(() => definitions.actions_total[1].code.push('Pip'));
});

test('bounded series and cumulative histogram bucket/count/sum exposition', () => {
  assert.throws(() => setup({maxSeries:1}), /capacity/);
  const {metrics,scope} = setup();
  scope.observe('reply_latency_seconds',2,{surface:'owner'});
  scope.observe('reply_latency_seconds',4,{surface:'owner'});
  scope.add('escalations_total',2); scope.add('escalations_total',3);
  scope.set('connection_up',1);
  const t = metrics.text();
  assert.match(t,/reply_latency_seconds_bucket\{kind="allay",le="3",server="fixture-a",surface="owner"\} 1/);
  assert.match(t,/reply_latency_seconds_bucket\{kind="allay",le="\+Inf",server="fixture-a",surface="owner"\} 2/);
  assert.match(t,/reply_latency_seconds_sum\{[^\n]+\} 6/);
  assert.match(t,/reply_latency_seconds_count\{[^\n]+\} 2/);
  assert.match(t,/escalations_total\{[^\n]+\} 5/);
});

test('loopback exporter: GET only, refresh each scrape, failure is 503 not stale success', async t => {
  const {metrics,scope} = setup(); let up = true;
  const server = await serveMetrics(metrics,{refresh:() => { if (!up) throw new Error('private failure'); scope.set('connection_up',1); }});
  t.after(() => new Promise(r => server.close(r)));
  assert.equal(server.address().address,'127.0.0.1');
  const url = `http://127.0.0.1:${server.address().port}`;
  let r = await fetch(url+'/metrics'); assert.equal(r.status,200); assert.match(r.headers.get('content-type'),/version=0.0.4/); assert.match(await r.text(),/connection_up\{/);
  assert.equal((await fetch(url+'/metrics',{method:'POST'})).status,404);
  assert.equal((await fetch(url+'/unknown')).status,404);
  up = false; r = await fetch(url+'/metrics'); assert.equal(r.status,503); assert.doesNotMatch(await r.text(),/private failure/);
});

test('actual Connector/two socket endpoints: per-server health, adapter/local distinction and reconnect', async t => {
  const a = await endpoint(t), b = await endpoint(t,{id:'b',bodies:[bodyId(2)]});
  const c = new Connector({servers:[a.config,b.config],minIntervalMs:1,random:()=>0});
  const {metrics} = setup();
  const scopes = (id,kind) => metrics.scope(id==='a'?'fixture-a':'fixture-b',kind);
  const o = observeConnector(c,scopes,{localScope:metrics.scope('fixture-a','unknown'),kindFor:()=> 'allay'});
  t.after(() => {o.close();c.stop();}); c.start(); await until(() => c.routes.size===2);
  o.refresh();
  assert.equal((await o.act('mc.stop',bodyId(1))).source,'adapter');
  assert.equal((await o.act('mc.stop',bodyId(1))).result.code,'paced');
  a.latest.terminate(); await until(() => !c.health()[0].ready); o.refresh();
  let text = metrics.text();
  assert.match(text,/connection_up\{kind="unknown",server="fixture-a"\} 0/);
  assert.match(text,/connection_up\{kind="unknown",server="fixture-b"\} 1/);
  assert.match(text,/source="local",status="cancelled"/);
  assert.match(text,/reconnects_total\{kind="unknown",server="fixture-a"\} 1/);
  await until(() => c.routes.size===2);o.refresh(); text=metrics.text();
  assert.match(text,/connection_up\{kind="unknown",server="fixture-a"\} 1/);
  assert.doesNotMatch(text,/h_0000000|fixture-token/);
});

test('pure reducer decorator counts one escalation and does not change outputs or inputs', () => {
  const {metrics,scope}=setup(); const decorated=observeStep(step,scope);
  let memory=initialMemory(job.body), out=decorated(job,memory);
  assert.deepEqual(out,step(job,memory)); assert.equal(memory.job,null);
  memory=out.memory;
  const event={kind:'mc.result',body:job.body,correlation_id:memory.inFlight.action.correlation_id,payload:{status:'rejected',code:'not_in_claim'}};
  out=decorated(event,memory); assert.deepEqual(out,step(event,memory));
  decorated(event,out.memory);
  assert.match(metrics.text(),/escalations_total\{[^\n]+\} 1/);
  assert.doesNotMatch(metrics.text(),/private-body|private-job/);
});

test('recorded port model error is counted while MissingRecordingError is preserved', async () => {
  const {metrics,scope}=setup();
  const port=observeModel(createModelPort({backend:recordedBackend()}),scope);
  const action={kind:'llm.complete',correlation_id:'private',payload:{purpose:'metrics-missing-fixture',prompt:'private-prompt',schema:{type:'object'}}};
  await assert.rejects(port.dispatch(action), /Missing model recording/);
  assert.match(metrics.text(),/model_requests_total\{kind="allay",outcome="error",server="fixture-a"\} 1/);
  assert.doesNotMatch(metrics.text(),/private-prompt|metrics-missing-fixture/);
});

test('observer capacity failure never replaces a real action/model result or reducer output', async () => {
  const {metrics,scope:original}=setup();
  const scope={...original,add:()=>{throw new Error('capacity fault fixture');},action:()=>{throw new Error('capacity fault fixture');}};
  const output={payload:{reply:{ok:true}}};
  assert.equal(await observeModel({dispatch:async()=>output},scope).dispatch({}),output);
  assert.throws(()=>metrics.text(),/observation failed/);
  const c=new EventEmitter();c.routes=new Map([['private',{server:'a'}]]);c.health=()=>[{id:'a',ready:true}];
  c.act=async()=>({source:'adapter',result:{status:'done',code:'stopped'}});
  const o=observeConnector(c,()=>scope,{localScope:scope,kindFor:()=> 'allay'});
  assert.deepEqual(await o.act('mc.stop','private'),await c.act());o.close();
  assert.equal(c.listenerCount('status'),0);assert.equal(c.listenerCount('notification'),0);
});

test('owner latency requires host receipt correlation; unsolicited and superseded replies are unknown', async () => {
  const {metrics,scope}=setup(); let now=0;
  const c=new EventEmitter();c.routes=new Map([['private',{server:'a'}]]);c.health=()=>[{id:'a',ready:true}];
  c.act=async()=>({source:'adapter',result:{status:'done',code:'shown'}});
  const o=observeConnector(c,()=>scope,{localScope:scope,now:()=>now});
  const heard=seq=>{const message={method:'mc.heard',params:{body:'private',at:0,seq}};c.emit('notification',{server:'a',message});return message;};
  const old=heard(1);now=60000;const latest=heard(2);now=61000;
  for(const receipt of [undefined,old,structuredClone(latest)])await o.act('mc.reply','private',undefined,undefined,receipt);
  assert.match(metrics.text(),/reply_latency_seconds_count\{kind="allay",server="fixture-a",surface="owner"\} 0\n/);
  await o.act('mc.reply','private',undefined,undefined,latest);
  assert.match(metrics.text(),/reply_latency_seconds_sum\{kind="allay",server="fixture-a",surface="owner"\} 1\n/);
  const lost=heard(3);c.emit('status',{server:'a',state:'backoff'});now=90000;
  await o.act('mc.reply','private',undefined,undefined,lost);
  assert.match(metrics.text(),/reply_latency_seconds_count\{kind="allay",server="fixture-a",surface="owner"\} 1\n/);o.close();
});

test('terminal outcome is counted once across a later body.gone; replan stop is not terminal', () => {
  const {metrics,scope}=setup();const decorated=observeStep(step,scope);
  const before=initialMemory(job.body);
  before.job={id:'finished',status:'done'};
  decorated({kind:'body.gone',body:job.body},before);
  assert.match(metrics.text(),/jobs_total\{kind="allay",outcome="stopped",server="fixture-a"\} 0/);
  const started=decorated(job,initialMemory(job.body));
  decorated({kind:'mc.stuck',body:job.body,correlation_id:started.memory.inFlight.action.correlation_id,payload:{}},started.memory);
  assert.match(metrics.text(),/jobs_total\{kind="allay",outcome="stopped",server="fixture-a"\} 0/);
});

test('scope initializes a lone first minor filter hit baseline without any fake observations', () => {
  const {metrics,scope}=setup();
  scope.enable('filter_hits_total');
  assert.match(metrics.text(),/filter_hits_total\{class="minor",kind="allay",rule="other",server="fixture-a"\} 0/);
  assert.match(metrics.text(),/model_latency_seconds_count\{kind="allay",server="fixture-a"\} 0/);
  scope.add('filter_hits_total',1,{class:'minor',rule:'other'});
  assert.match(metrics.text(),/filter_hits_total\{class="minor",kind="allay",rule="other",server="fixture-a"\} 1/);
  const before=metrics.text().split('\n').filter(s=>s&&!s.startsWith('#')).map(s=>s.slice(0,s.lastIndexOf(' '))).sort();
  for(let i=0;i<1000;i++)scope.action({source:'adapter',result:{status:'rejected',code:`private-person-${i}`}});
  const after=metrics.text().split('\n').filter(s=>s&&!s.startsWith('#')).map(s=>s.slice(0,s.lastIndexOf(' '))).sort();
  assert.equal(after.length,before.length+1); // all unknown codes collapse into one bucket
  assert.doesNotMatch(metrics.text(),/private-person/);
});
