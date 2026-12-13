import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createUsageLogger, parseUsage, estimateCost, accountCall} from '../model-port/usage.js';
import {createModelPort} from '../model-port/index.js';
import {completeModel} from '../model-port/stream.js';

const usage={prompt_tokens:1000,completion_tokens:200,completion_tokens_details:{reasoning_tokens:50}};
const metadata={component:'test',provider:'openai',model:'gpt-4o-mini',billing_mode:'api'};
const logger=options=>createUsageLogger({timers:false,log:()=>{},...options});
test('OpenAI and Anthropic usage are exact; reasoning is not double billed',()=>{
  const tokens=parseUsage({usage});
  assert.deepEqual(tokens,{prompt_tokens:1000,cached_tokens:null,completion_tokens:200,reasoning_tokens:50});
  assert.equal(estimateCost(tokens,{input:0.15,output:0.6}),0.00027);
  assert.deepEqual(parseUsage({usage:{input_tokens:10,output_tokens:20}}),
    {prompt_tokens:10,cached_tokens:null,completion_tokens:20,reasoning_tokens:null});
  for(const invalid of [undefined,{}, {prompt_tokens:-1,completion_tokens:'12'}, {prompt_tokens:NaN}]) {
    assert.equal(parseUsage(invalid).prompt_tokens,null);
  }
  assert.equal(estimateCost(parseUsage({}),{input:1,output:2}),null);
  assert.equal(estimateCost(tokens,undefined),null);
});
test('JSONL includes cumulative counts and atomic metrics; unknown is not free',t=>{
  const dir=mkdtempSync(join(tmpdir(),'model-usage-'));t.after(()=>rmSync(dir,{force:true,recursive:true}));
  const path=join(dir,'usage.jsonl'), meter=logger({path,session:'test-session',now:()=>0});
  meter.record({...metadata,usage});meter.record({...metadata,usage});
  meter.record({...metadata,model:'unpriced',usage});meter.record(metadata);
  const rows=readFileSync(path,'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(rows.length,4);assert.equal(rows[0].estimated_usd,0.00027);
  assert.equal(rows[1].cumulative.prompt_tokens,2000);
  assert.equal(rows[1].cumulative.estimated_usd,0.00054);
  assert.equal(rows[2].estimated_usd,null);assert.equal(rows[3].prompt_tokens,null);
  const totals=JSON.parse(readFileSync(`${path}.metrics.json`));
  assert.equal(totals.calls,4);assert.equal(totals.unknown_usage_calls,1);
  assert.equal(totals.unknown_cost_calls,2);assert.equal(totals.complete,false);
  assert.doesNotMatch(JSON.stringify(rows),/prompt"|reply"|authorization/);
});
test('missing reasoning stays distinguishable from explicit zero in JSONL and metrics',t=>{
  const dir=mkdtempSync(join(tmpdir(),'reasoning-usage-'));t.after(()=>rmSync(dir,{force:true,recursive:true}));
  const path=join(dir,'usage.jsonl'),meter=logger({path});
  const counts={prompt_tokens:1000,completion_tokens:200};
  const missing=meter.record({...metadata,usage:counts});
  assert.equal(missing.reasoning_tokens,null);
  assert.equal(missing.cumulative.reasoning_tokens,0); // Known subtotal only.
  assert.equal(missing.cumulative.unknown_reasoning_calls,1);
  assert.equal(missing.cumulative.unknown_usage_calls,0);
  assert.equal(missing.cumulative.complete,false);
  assert.equal(JSON.parse(readFileSync(`${path}.metrics.json`)).unknown_reasoning_calls,1);
  meter.record({...metadata,usage:{...counts,completion_tokens_details:{reasoning_tokens:0}}});
  const rows=readFileSync(path,'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(rows[1].reasoning_tokens,0);assert.equal(rows[1].cumulative.unknown_reasoning_calls,1);
  const known=logger().record({...metadata,usage:{...counts,completion_tokens_details:{reasoning_tokens:0}}});
  assert.equal(known.cumulative.reasoning_tokens,0);
  assert.equal(known.cumulative.unknown_reasoning_calls,0);assert.equal(known.cumulative.complete,true);
});
test('summary at 50 calls or 10 minutes, without resetting session totals',()=>{
  let time=0;const lines=[],meter=logger({now:()=>time,log:s=>lines.push(s)});
  for(let n=0;n<49;n++)meter.record({...metadata,usage});
  assert.equal(lines.length,0);meter.record({...metadata,usage});assert.equal(lines.length,1);
  time=600_000;meter.record({...metadata,usage});assert.equal(lines.length,2);
  assert.equal(meter.snapshot().calls,51);
});
test('wall timer prints accumulated spend even when no further calls arrive',async()=>{
  const lines=[],meter=createUsageLogger({summaryMs:10,log:s=>lines.push(s)});
  try {meter.record({...metadata,usage});await new Promise(r=>setTimeout(r,40));assert.equal(lines.length,1);}
  finally {meter.close();}
});
test('billing modes are explicit, failures and missing usage remain visible',async()=>{
  const meter=logger();
  await assert.rejects(accountCall(metadata,async()=>{throw Error('private secret');},{logger:meter}));
  const row=meter.record({...metadata,billing_mode:'subscription',usage});
  assert.equal(row.estimated_usd,0);assert.equal(meter.snapshot().calls,2);
  assert.equal(meter.snapshot().unknown_usage_calls,1);
});
test('model-port callback meters once while keeping reply/recording schema unchanged',async()=>{
  const meter=logger(), backend={usageMetadata:metadata,async complete(_r,{onUsage}) {
    return accountCall(metadata,async report=>{report({usage});return {line:'forge'};},{logger:meter,onUsage});
  }};
  const port=createModelPort({backend,mode:'live',usageLogger:meter});
  const response=await port.dispatch({kind:'llm.complete',correlation_id:'one',payload:{purpose:'test',prompt:'private',schema:{type:'object'}}});
  assert.deepEqual(response.payload.reply,{line:'forge'});assert.equal(meter.snapshot().calls,1);
  assert.equal(port.usageTotals().prompt_tokens,1000);assert.equal(meter.snapshot().estimated_usd,0.00027);
});
test('stream usage stays out of JSON output and accounts exactly once',async()=>{
  const meter=logger();
  const backend={usageMetadata:metadata,async *stream(){
    yield {type:'output_text',text:'{"line":"forge"}'};
    yield {type:'usage',usage};
  }};
  assert.deepEqual(await completeModel(backend,{}, {usageLogger:meter}),{line:'forge'});
  assert.equal(meter.snapshot().calls,1);assert.equal(meter.snapshot().reasoning_tokens,50);
});

test('cached input requires a cache-aware price instead of claiming uncached cost',()=>{
  const meter=logger();const row=meter.record({...metadata,usage:{...usage,prompt_tokens_details:{cached_tokens:500}}});
  assert.equal(row.estimated_usd,null);assert.equal(row.cumulative.unknown_cost_calls,1);
});
test('Anthropic cached input is included in per-call and cumulative prompt tokens',t=>{
  const dir=mkdtempSync(join(tmpdir(),'anthropic-usage-'));t.after(()=>rmSync(dir,{force:true,recursive:true}));
  const path=join(dir,'usage.jsonl'),meter=logger({path});
  const cached={input_tokens:100,cache_creation_input_tokens:200,cache_read_input_tokens:700,output_tokens:20};
  const meta={component:'test',provider:'anthropic',model:'my-model',billing_mode:'api'};
  const row=meter.record({...meta,usage:cached});
  assert.equal(row.prompt_tokens,1000);assert.equal(row.completion_tokens,20);
  assert.equal(row.estimated_usd,null);assert.equal(row.cumulative.unknown_usage_calls,0);
  meter.record({...meta,usage:{input_tokens:10,cache_read_input_tokens:90,output_tokens:2}});
  const rows=readFileSync(path,'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(rows[0].prompt_tokens,1000);assert.equal(rows[1].prompt_tokens,100);
  assert.equal(rows[1].cumulative.prompt_tokens,1100);
  assert.equal(JSON.parse(readFileSync(`${path}.metrics.json`)).prompt_tokens,1100);
  for(const invalid of [-1,'200',null,NaN,Number.MAX_SAFE_INTEGER]){
    assert.equal(parseUsage({...cached,cache_creation_input_tokens:invalid}).prompt_tokens,null);
  }
  assert.equal(parseUsage({cache_read_input_tokens:700,output_tokens:20}).prompt_tokens,null);
  // OpenAI prompt_tokens already includes cache usage; never add it twice.
  assert.equal(parseUsage({...usage,prompt_tokens_details:{cached_tokens:700}}).prompt_tokens,1000);
});
test('count summary resets the wall timer for the next unreported call',async()=>{
  const lines=[],meter=createUsageLogger({summaryMs:80,summaryCalls:2,log:s=>lines.push(s)});
  try {
    meter.record({...metadata,usage});await new Promise(r=>setTimeout(r,50));
    meter.record({...metadata,usage});assert.equal(lines.length,1);
    meter.record({...metadata,usage});await new Promise(r=>setTimeout(r,100));assert.equal(lines.length,2);
  } finally {meter.close();}
});
