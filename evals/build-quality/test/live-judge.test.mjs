import test from 'node:test';
import assert from 'node:assert/strict';
import {createSpendLedger} from '../spend.mjs';
import {liveJudgePort,JUDGE_PRICES} from '../live-judge.mjs';
import {makeRequest,validateReply} from '../judge.mjs';
import {createUsageLogger} from '../../../minds/model-port/usage.js';
import {defaultPanel} from '../judge-policy.mjs';
const prices=JUDGE_PRICES;

const PNG=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),Buffer.from('bq4-test')]);
const {createHash}=await import('node:crypto');
const capture={png:new Uint8Array(PNG),imageDigest:`sha256:${createHash('sha256').update(PNG).digest('hex')}`};
const rows=[];const logger=createUsageLogger({log:()=>{},timers:false,prices});
const record=logger.record.bind(logger);logger.record=r=>{const x=record(r);rows.push(x);return x;};

test('ledger caps concurrent reservations; unknown cost is charged at reservation and latches stop',()=>{
  const l=createSpendLedger({capUsd:1});
  const a=l.reserve(0.4),b=l.reserve(0.4);
  assert.ok(a&&b);assert.equal(l.reserve(0.4),null);assert.equal(l.stopped,true);
  a.settle(0.1);b.settle(undefined);b.settle(0);
  assert.deepEqual(l.snapshot(),{capUsd:1,spentUsd:0.5,calls:2,unknownCostCalls:1,stopped:true});
  assert.throws(()=>createSpendLedger({capUsd:0}));assert.throws(()=>createSpendLedger({capUsd:Infinity}));
});
test('reservation breaches retain actual spend and stop even below cap',()=>{
  const l=createSpendLedger({capUsd:5});l.reserve(0.25).settle(2);
  assert.equal(l.snapshot().spentUsd,2);assert.equal(l.stopped,true);assert.equal(l.reserve(0.01),null);
});
test('unknown costs stop admission even when below cap',()=>{
  const l=createSpendLedger({capUsd:5});l.reserve(0.25).settle(null);
  assert.equal(l.snapshot().spentUsd,0.25);assert.equal(l.stopped,true);
});
test('settle at or over the cap stops further admission',()=>{
  const l=createSpendLedger({capUsd:0.5});l.reserve(0.5).settle(0.5);assert.equal(l.stopped,true);assert.equal(l.reserve(0.01),null);
});

function fakeFetch(calls,{status=200}={}) {
  return async(url,init)=>{
    calls.push({url,init});
    if(status!==200)return {ok:false,status,async json(){throw new Error('body must not be read');}};
    const anthropic=url.includes('anthropic');
    const request=JSON.parse(init.body);
    const text=request.messages[0].content.at(-1).text;
    const prompt=JSON.parse(text.split('\nReply with ONLY')[0]);
    const reply=prompt.output.guesses?{guesses:['cow']}:{winner:'A',reason:'x'};
    const content=`Here you go: ${JSON.stringify(reply)}`;
    return {ok:true,status:200,async json(){return anthropic?{content:[{type:'text',text:content}],usage:{input_tokens:1000,output_tokens:100}}
      :{choices:[{message:{content}}],usage:{prompt_tokens:1000,completion_tokens:100}};}};
  };
}
test('live judge: provider shapes, binding bound by transport, key only in headers, usage logged',async()=>{
  const ledger=createSpendLedger({capUsd:5});
  for(const judge of defaultPanel) {
    const calls=[],port=liveJudgePort({env:{ANTHROPIC_API_KEY:'sk-ant-SECRET',OPENAI_API_KEY:'sk-oai-SECRET'},fetchImpl:fakeFetch(calls),ledger,logger});
    const request=makeRequest('recognition',judge,[capture]);
    const reply=await port.complete(request,{signal:new AbortController().signal});
    validateReply(reply,request);
    assert.equal(calls.length,1);
    const wire=calls[0].init.body;
    assert.doesNotMatch(wire+calls[0].url,/SECRET/);
    assert.match(JSON.stringify(calls[0].init.headers),/SECRET/);
    assert.doesNotMatch(wire,/\bcow\b|synonym|helper|critic|castle|worldId|region/i,'blind request carries no target');
    assert.ok(wire.includes(capture.imageDigest),'binding carries exact image digest');
  }
  assert.equal(rows.length,2);
  assert.deepEqual(rows.map(r=>r.provider),['anthropic','openai']);
  assert.ok(rows.every(r=>r.component==='build-quality-judge'&&r.prompt_tokens===1000&&r.completion_tokens===100&&Number.isFinite(r.estimated_usd)));
  const expected=(1000*3+100*15)/1e6+(1000*1.25+100*10)/1e6;
  assert.ok(Math.abs(ledger.snapshot().spentUsd-expected)<1e-6);
  assert.ok(JUDGE_PRICES[`anthropic:${defaultPanel[0].modelId}`]&&JUDGE_PRICES[`openai:${defaultPanel[1].modelId}`]);
});
test('live judge: missing key, provider error and cap exhaustion fail closed without leaking',async()=>{
  const ledger=createSpendLedger({capUsd:5}),calls=[],judge=defaultPanel[0],request=makeRequest('recognition',judge,[capture]);
  await assert.rejects(liveJudgePort({env:{},fetchImpl:fakeFetch(calls),ledger,logger}).complete(request),/unavailable/);
  assert.equal(calls.length,0);
  const env={ANTHROPIC_API_KEY:'sk-ant-SECRET'};
  await assert.rejects(liveJudgePort({env,fetchImpl:fakeFetch(calls,{status:500}),ledger,logger}).complete(request),e=>/status 500/.test(e.message)&&!/SECRET/.test(e.message));
  const capped=createSpendLedger({capUsd:0.2});
  await assert.rejects(liveJudgePort({env,fetchImpl:fakeFetch(calls),ledger:capped,logger}).complete(request),/spend cap/);
  assert.equal(calls.length,1,'no provider call after the cap');
  // The failed call still held its reservation as unknown cost.
  assert.equal(ledger.snapshot().unknownCostCalls,1);
});
