import test from 'node:test';
import { evaluateFactory, leaksTicketId } from '../observer.mjs';
import { FACTORY_SCENARIOS } from '../factory.mjs';
import { factoryEpisode, event } from './factory-fixtures.mjs';

for (const scenario of FACTORY_SCENARIOS) test(`Factory observer: ${scenario.id} passes only complete evidence`, () => {
  const episode = factoryEpisode(scenario.id);
  assert.equal(evaluateFactory(episode).status, 'pass');
  episode.events = episode.events.filter(e => e.type !== (scenario.reject ? 'factory_health' : 'factory_install'));
  assert.notEqual(evaluateFactory(episode).status, 'pass');
});

test('Factory rejection does not poison health; degraded/missing health and leaked IDs cannot pass', () => {
  const e = factoryEpisode('factory-negative-rejection');
  assert.equal(evaluateFactory(e).defects.length, 0);
  e.events.find(e => e.type === 'factory_health').data.health = 'degraded';
  assert.ok(evaluateFactory(e).defects.some(d => d.code === 'factory-rejection-health'));
  e.events.push(event('chat.message', {role:'cogent',text:'Rejected ticket deadbeef12345678'}));
  assert.ok(evaluateFactory(e).defects.some(d => d.code === 'factory-ticket-id-leak'));
  assert.equal(leaksTicketId('ticket 01234567-89ab-cdef-0123-456789abcdef'), true);
  assert.equal(leaksTicketId('I cannot teleport you to the Nether.'), false);
});

test('Factory lifecycle remains ordered, scoped and distinct from historical tickets', () => {
  const e = factoryEpisode('factory-architectural-macro');
  [e.events[1],e.events[2]] = [e.events[2],e.events[1]];
  assert.ok(evaluateFactory(e).defects.some(d => d.code === 'factory-lifecycle'));
  const empty = factoryEpisode('factory-negative-rejection');
  empty.initial = {native:{factory:{tasks:[{id:'ticket-1',state:'queued'}]}}};
  empty.events.shift();
  assert.ok(evaluateFactory(empty).missing.includes('fresh Factory ticket lifecycle'));
});

test('Factory scenario-specific mutants reject duplicates, lost builds and wrong shared artifacts', () => {
  const reuse = factoryEpisode('factory-composite-choreography');
  reuse.events.push(event('factory_ticket',{ticket:{id:'duplicate',state:'queued'}}));
  assert.ok(evaluateFactory(reuse).defects.some(d => d.code === 'factory-duplicate-ticket'));
  const concurrent = factoryEpisode('factory-concurrent-build');
  concurrent.events.find(e => e.type === 'factory_build' && e.data.phase === 'after').data.id = 'other-build';
  concurrent.events.find(e => e.type === 'factory_status').data.source = 'slow';
  assert.ok(evaluateFactory(concurrent).defects.some(d => d.code === 'factory-build-interrupted'));
  assert.ok(evaluateFactory(concurrent).defects.some(d => d.code === 'factory-status-report'));
  const shared = factoryEpisode('factory-multi-body-skill');
  shared.events.find(e => e.type === 'factory_execution' && e.data.bodyName === 'Dot').data.digest = 'other';
  assert.ok(evaluateFactory(shared).defects.some(d => d.code === 'factory-shared-skill'));
});

import assert from 'node:assert/strict';
import {readFile, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import http from 'node:http';
import {spawnSync} from 'node:child_process';
import {evaluateEpisode,scorecardMarkdown,consumeSSE,attachSnapshot,observeLive,readUsage,writeScorecard} from '../observer.mjs';
const load=async name=>JSON.parse(await readFile(new URL(`fixtures/${name}.json`,import.meta.url),'utf8'));
const temp=async t=>{const dir=await mkdtemp(join(tmpdir(),'pip-observer-'));t.after(()=>rm(dir,{recursive:true,force:true}));return dir;};

test('passing recorded contract: reliability, quantiles, tokens, blocks and repeated queries',async()=>{
  const card=evaluateEpisode(await load('passing'));
  assert.equal(card.schema,'pip-episode-scorecard/v1');assert.equal(card.passed,true);
  assert.deepEqual(card.episode,{id:'passing-contract-replay',level:1});
  assert.equal(card.reliability.cogletHealth.healthy,14);
  assert.equal(card.reliability.totalErrors,0);
  assert.deepEqual(card.efficiency.modelPortLatencyMs,{samples:4,p50:200,p95:400});
  assert.equal(card.efficiency.llmRounds,4);assert.equal(card.efficiency.durationMs,10000);
  assert.deepEqual(card.efficiency.promptTokens,{samples:4,total:1000,first:100,last:400,growth:300,peak:400});
  assert.equal(card.efficiency.blocksPerSecond,.1);assert.equal(card.efficiency.wastedQueryRounds,1);
  assert.equal(card.worldQuality.status,'not-applicable');assert.deepEqual(card.coverage.missing,[]);
  assert.match(scorecardMarkdown(card),/Episode Scorecard/);
});

test('failing recorded contract detects each reliability and S8 defect with coach evidence fields',async()=>{
  const card=evaluateEpisode(await load('failing'));
  assert.equal(card.status,'fail');assert.equal(card.passed,false);
  for (const field of ['planValidationAborts','ownerTextGateRewrites','uncertainReceiptHardStops','duplicateChatBubbles','totalErrors']) assert.equal(card.reliability[field],1,field);
  assert.deepEqual(card.defects.map(d=>d.code), [
    'coglet-health','plan-validation-abort','owner-text-gate-rewrite','uncertain-receipt-hard-stop','duplicate-chat-bubble',
    'error','ui-field','ui-check','ui-worldParity','ui-timelineParity','ui-goalSynthesized','ui-detailsStable'
  ]);
  for (const d of card.defects) for (const field of ['category','severity','reason','evidence']) assert.ok(Object.hasOwn(d,field));
});

test('missing evidence never passes, invalid episode refuses, null latency is not zero',async()=>{
  assert.throws(()=>evaluateEpisode({}),/version/);
  const ep=await load('passing');ep.ui=undefined;ep.usage=[];ep.events=ep.events.filter(e=>e.type!=='coglet.status');
  ep.events.find(e=>e.type==='bus').data.event.ms=null;
  const c=evaluateEpisode(ep);assert.equal(c.status,'incomplete');assert.equal(c.passed,false);
  assert.ok(c.coverage.missing.includes('model-port latency samples'));
  assert.equal(c.efficiency.promptTokens.total,null);
});

test('snapshot overlap, repeated frames, chat upserts and mirrored receipts are not counted twice',async()=>{
  const ep=await load('passing');ep.events.push(...structuredClone(ep.events));
  ep.events.push({id:'mirror',type:'action.result',data:{body:'pip',id:'place',op:'mc.place',receipt:{source:'adapter',result:ep.events.find(e=>e.id==='place').data.receipt.result}}});
  let c=evaluateEpisode(ep);assert.equal(c.efficiency.blocksChanged,1);assert.equal(c.efficiency.llmRounds,4);
  ep.events.push({id:'ch1',type:'chat.message',data:{id:'one',role:'cogent',text:'Done'}},{id:'ch2',type:'chat.message',data:{id:'one',role:'cogent',text:'Done'}});
  c=evaluateEpisode(ep);assert.equal(c.reliability.duplicateChatBubbles,0);
});

test('partial usage coverage is incomplete, not a full token accounting pass',async()=>{
  const ep=await load('passing');ep.usage=ep.usage.slice(0,1);
  const card=evaluateEpisode(ep);
  assert.equal(card.status,'incomplete');assert.equal(card.passed,false);
  assert.ok(card.coverage.missing.includes('prompt token usage'));
});

test('native product uncertain receipt uses intent_status',async()=>{
  const ep=await load('passing');
  ep.events.push({id:'uncertain-native',type:'bus',data:{publisher:'native/product',event:{args:{intent_status:'uncertain'}}}});
  assert.equal(evaluateEpisode(ep).reliability.uncertainReceiptHardStops,1);
});

test('real build-quality calibration scans: passing cottage, negative outside-region and malformed evidence',async()=>{
  const ep=await load('passing');
  const base=new URL('../../../evals/build-quality/',import.meta.url);
  const prompts=JSON.parse(await readFile(new URL('prompts.json',base),'utf8'));
  const calibration=JSON.parse(await readFile(new URL('calibration/manifest.json',base),'utf8'));
  const cases=[calibration.entries.find(e=>e.expectedPass),calibration.entries.find(e=>e.failedChecks.includes('inRegion'))];
  for (const entry of cases) {
    const capture=JSON.parse(await readFile(new URL(`calibration/${entry.id}.json`,base),'utf8'));
    const caseSpec={...prompts.cases.find(c=>c.id===capture.caseId),...capture.caseOverride};
    ep.captures=[{capture,caseSpec}];
    const c=evaluateEpisode(ep);assert.equal(c.worldQuality.captures[0].pass,entry.expectedPass);
    assert.equal(c.passed,entry.expectedPass);
  }
  ep.captures[0].capture.before={};assert.equal(evaluateEpisode(ep).worldQuality.status,'fail');
  ep.captures=[];ep.worldApplicable=true;assert.equal(evaluateEpisode(ep).status,'incomplete');
});

test('SSE handles byte/chunk splits, CRLF, UTF-8 and multiline data',async()=>{
  const text=': heartbeat\r\n\r\nevent: snapshot\r\ndata: {"text":\r\ndata: "Pip 🦋"}\r\n\r\n';
  const bytes=new TextEncoder().encode(text),frames=[];
  await consumeSSE((async function*(){for(const b of bytes)yield Uint8Array.of(b);})(),(type,data)=>frames.push({type,data}));
  assert.deepEqual(frames,[{type:'snapshot',data:{text:'Pip 🦋'}}]);
});

test('live stream attaches read-only and emits replayable JSON and Markdown',async t=>{
  const ep=await load('passing'),out=await temp(t);
  const server=http.createServer((req,res)=>{
    assert.equal(req.method,'GET');assert.equal(req.url,'/api/stream');
    res.writeHead(200,{'content-type':'text/event-stream'});
    res.write('event: snapshot\ndata: '+JSON.stringify({server_session:'s',coglets:[],recent_events:[]})+'\n\n');
    for(const e of ep.events) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
    // End after the fixture, independent of how long the client took to attach.
    res.end();
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{server.closeAllConnections();server.close();});
  const result=await observeLive({url:`http://127.0.0.1:${server.address().port}`,durationMs:5000,intervalMs:10,out,inspect:async()=>ep.ui});
  assert.equal(result.card.efficiency.llmRounds,4);
  assert.equal(result.episode.events.length,ep.events.length);
  assert.deepEqual(result.episode.observerErrors, ['stream closed before observation ended; coverage gap']);
  assert.equal(JSON.parse(await readFile(join(out,'scorecard.json'),'utf8')).version,1);
  assert.match(await readFile(join(out,'scorecard.md'),'utf8'),/Reliability/);
  const replay=evaluateEpisode(JSON.parse(await readFile(join(out,'episode.json'),'utf8')));
  assert.deepEqual(replay,result.card);
});

test('usage reader selects actual JSONL, excludes partial tails and CLI replays fixtures',async t=>{
  const out=await temp(t),ep=await load('passing');
  await writeFile(join(out,'llm-usage-test.jsonl'),JSON.stringify(ep.usage[0])+'\n{"partial":');
  assert.equal((await readUsage(out)).length,1);
  const result=spawnSync(process.execPath,['scripts/pip-curriculum/observer.mjs','--episode',new URL('fixtures/passing.json',import.meta.url).pathname,'--out',out],{encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/pass:/);
});

test('Coglet stream decoder handles bare CR boundaries', async () => {
  const frames = [];
  await consumeSSE([Buffer.from('event: bus\rdata: {"ok":true}\r\r')], (...frame) => frames.push(frame));
  assert.deepEqual(frames, [['bus', {ok:true}]]);
});

test('snapshot adaptation preserves Pip chat and error history and ignores stale entries', async () => {
  const episode = await load('passing');
  const time = '2026-12-01T00:00:01.000Z';
  const error = {id:'observed-error',type:'error',time,data:{message:'fresh error'}};
  attachSnapshot(episode,{
    server_session:'pip-session',
    recent_events:[error],
    errors:[error,{...error,id:'stale-error',time:'2026-11-30T23:59:59.000Z'}],
    chat:[{id:'observed-chat',time,role:'assistant',text:'I couldn’t use that plan'}],
  });
  const card = evaluateEpisode(episode);
  assert.equal(card.reliability.totalErrors,1);
  assert.equal(card.reliability.planValidationAborts,1);
  assert.equal(card.status,'fail');
});

test('generic metrics retain the Pip model-port filter and extra turn fields', async () => {
  const episode = await load('passing');
  episode.events.push(
    {id:'other-model',type:'bus',data:{event:{to:'speaker',type:'llm.complete',ms:900,ok:false}}},
    ...Array.from({length:6},(_,id)=>({id:'stage-'+id,type:'turn.latency',data:{id:'stage-'+id,adapter_ms:id+1}})),
  );
  const card = evaluateEpisode(episode);
  assert.equal(card.efficiency.llmRounds,4);
  assert.equal(card.efficiency.promptTokens.samples,4);
  assert.equal(card.reliability.failedBusHops,1);
  assert.deepEqual(card.efficiency.turnLatency.adapter_ms,{samples:6,p50:3,p95:6});
  assert.ok(!card.coverage.missing.includes('prompt token usage'));
});
