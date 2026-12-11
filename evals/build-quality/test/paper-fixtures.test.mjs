import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {RECORDED_CASES,referenceForCase,paperJudgePort} from '../paper-fixtures.mjs';
import {captureScan} from '../capture.mjs';
import {checkCapture} from '../checks.mjs';
import {promptSet} from '../prompts.mjs';
import {defaultPanel} from '../judge-policy.mjs';
import {judgeCase,makeRequest} from '../judge.mjs';
import {calibrate} from '../calibration.mjs';
import {key} from '../scan.mjs';
import {assertRecordedGrade} from '../paper-goldens.mjs';

// Explicit synthetic complete scans for offline harness qualification, not Paper evidence.
function fixtureFor(expected,offset={x:0,y:0,z:0}){
  const move=p=>({x:p.x+offset.x,y:p.y+offset.y,z:p.z+offset.z});
  expected=expected.map(p=>({...move(p),block:p.block}));
  const region={min:move({x:0,y:1,z:0}),max:move({x:11,y:12,z:11})};
  const bounds={min:move({x:-1,y:0,z:-1}),max:move({x:12,y:13,z:12})};
  const occupied=new Map(expected.map(p=>[key(p),p.block])),before=[],after=[];
  for(let y=0;y<=13;y++)for(let z=-1;z<=12;z++)for(let x=-1;x<=12;x++){
    const pos=move({x,y,z}),block=y===0?'minecraft:stone':'minecraft:air';
    before.push({...pos,block});after.push({...pos,block:occupied.get(key(pos))??block});
  }
  return {region,groundY:offset.y,expected,before:{bounds,blocks:before},after:{bounds,blocks:after},completion:'done',
    receipts:[{id:'authored-test',result:{status:'done',evidence:{changed:expected.map(({block,...pos})=>({pos,from:'minecraft:air',to:block}))}}}]};
}
const caseSpec=promptSet.cases.find(c=>c.id==='castle-tower');
const fixture=fixtureFor(referenceForCase('castle-tower').expected);
const hard=checkCapture(fixture,caseSpec),capture=captureScan(fixture.after,fixture.region);
const config={helperModelIds:['authored-helper-fixture'],criticModelIds:[]};

test('existing reference geometry is loaded unchanged and unsupported cases fail closed',()=>{
  for(const id of ['cow','tree','cottage']){
    const reference=JSON.parse(readFileSync(new URL(`../calibration/reference-${id}.json`,import.meta.url)));
    assert.deepEqual(referenceForCase(id),{expected:reference.expected});
  }
  assert.throws(()=>referenceForCase('../cow'),/no authored helper fixture/);
  const a=referenceForCase('castle-tower');a.expected[0].block='minecraft:air';
  assert.notEqual(referenceForCase('castle-tower').expected[0].block,'minecraft:air');
});

test('authored tower is bounded, grounded, hollow, entered and crenellated under 200 cells',()=>{
  assert.ok(fixture.expected.length<=200);
  assert.equal(new Set(fixture.expected.map(key)).size,fixture.expected.length);
  assert.ok(fixture.expected.every(p=>p.x>=0&&p.x<=11&&p.z>=0&&p.z<=11&&p.y>=1&&p.y<=12));
  assert.equal(hard.pass,true,JSON.stringify(hard.checks));
  assert.ok(Object.values(hard.checks).every(Boolean));
  assert.deepEqual(hard.structural,[{rule:'entrance',pass:true}]);
  const occupied=new Set(fixture.expected.map(key));
  assert.ok(!occupied.has('5,1,7')&&!occupied.has('5,2,7')&&occupied.has('5,3,7'));
  assert.ok(!occupied.has('5,3,5')&&occupied.has('5,8,5'));
  assert.ok(occupied.has('3,9,7')&&!occupied.has('4,9,7')&&occupied.has('5,9,7'));
});

test('authored recorded replies pass canonical tower and remain bound after Paper translation',async()=>{
  const port=paperJudgePort();
  assert.equal(port.mode,'recorded');
  assert.equal(port.provenance,'authored scripted replies, not observed provider responses');
  const translated=fixtureFor(fixture.expected,{x:-6,y:77,z:-6});
  const translatedCapture=captureScan(translated.after,translated.region);
  assert.equal(translatedCapture.imageDigest,capture.imageDigest);
  for(const [f,c] of [[fixture,capture],[translated,translatedCapture]]){
    const result=await judgeCase({caseSpec,hard:checkCapture(f,caseSpec),capture:c,port,...config});
    assert.equal(result.status,'graded');assert.equal(result.passed,true);
    assert.ok(result.judges.every(j=>j.recognition.guesses.includes('castle tower')));
  }
  const request=makeRequest('rubric',defaultPanel[0],[capture],caseSpec.request+' altered');
  await assert.rejects(()=>port.complete(request),/missing judge recording/);
  const otherModel=makeRequest('recognition',{...defaultPanel[0],modelId:'unrecorded'},[capture]);
  await assert.rejects(()=>port.complete(otherModel),/missing judge recording/);
  const altered=fixtureFor(fixture.expected.filter(p=>key(p)!=='5,9,7'));
  const alteredCapture=captureScan(altered.after,altered.region);
  assert.notEqual(alteredCapture.imageDigest,capture.imageDigest);
  await assert.rejects(()=>port.complete(makeRequest('recognition',defaultPanel[0],[alteredCapture])),/missing judge recording/);
});

test('combined port preserves the frozen calibration cohort',async()=>{
  const result=await calibrate({port:paperJudgePort(),...config});
  assert.equal(result.valid,true);
});

test('all owned-Paper cases match their frozen offline image and grade expectations',async()=>{
  const port=paperJudgePort();
  for(const caseId of RECORDED_CASES){
    const spec=promptSet.cases.find(c=>c.id===caseId);
    const input=fixtureFor(referenceForCase(caseId).expected,{x:-6,y:77,z:-6});
    const capture=captureScan(input.after,input.region);
    const grade=await judgeCase({caseSpec:spec,hard:checkCapture(input,spec),capture,port,...config});
    assertRecordedGrade(caseId,capture,grade);
  }
});
