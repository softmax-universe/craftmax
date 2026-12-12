import test from 'node:test';
import assert from 'node:assert/strict';
import {panel,provision} from '../broker-paper-host.mjs';
import {cohort,defaultPanel,validatePanel} from '../judge-policy.mjs';
import {createSpendLedger} from '../spend.mjs';
import {liveJudgePort} from '../live-judge.mjs';
import {makeRequest} from '../judge.mjs';
import {createHash} from 'node:crypto';

test('operator broker panel is disjoint, new cohort and shares the hard budget',async()=>{
 const ledger=createSpendLedger({capUsd:15});
 const host=await provision({signal:new AbortController().signal,ledger});
 assert.equal(host.spendLedger,ledger);
 assert.equal(host.physicalPort.mode,'live-paper');
 validatePanel(panel,host.helperModelIds,host.criticModelIds);
 assert.notEqual(cohort(panel),cohort(defaultPanel));
 assert.deepEqual(ledger.snapshot(),{capUsd:15,spentUsd:0,calls:0,unknownCostCalls:0,stopped:false});
});
test('Sonnet 5.5 metered transport reserves full 1M context, logs actual usage and binds images',async()=>{
 const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),Buffer.from('transport-test')]),capture={png,imageDigest:`sha256:${createHash('sha256').update(png).digest('hex')}`};
 const request=makeRequest('recognition',panel[0],[capture]);
 let calls=0;
 const fetchImpl=async(url,init)=>{
  calls++;assert.equal(url,'https://api.anthropic.com/v1/messages');
  const body=JSON.parse(init.body);assert.equal(body.model,'claude-sonnet-5-5');
  assert.equal(body.messages[0].content[1].source.data,png.toString('base64'));
  return {ok:true,json:async()=>({content:[{type:'text',text:'{"guesses":["cow"]}'}],usage:{input_tokens:1000,output_tokens:100}})};
 };
 const env={ANTHROPIC_API_KEY:'test-placeholder'},logger={record(){}};
 const tooSmall=createSpendLedger({capUsd:2});
 await assert.rejects(liveJudgePort({env,ledger:tooSmall,fetchImpl,logger}).complete(request),/spend cap/);
 assert.equal(calls,0);
 const ledger=createSpendLedger({capUsd:15});
 const result=await liveJudgePort({env,ledger,fetchImpl,logger}).complete(request);
 assert.deepEqual(result.binding,request.binding);
 assert.equal(calls,1);assert.equal(ledger.snapshot().spentUsd,0.003);
});
