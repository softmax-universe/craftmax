import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseStory,validateStory} from '../stories/catalog.mjs';
import {executeStory} from '../stories/execute.mjs';
import {mainEvidence} from '../stories/status.mjs';
const story=parseStory(await readFile(new URL('../../stories/US-VIL-01.yaml',import.meta.url),'utf8'));

test('villager catalog rejects vacuous, duplicate, unknown or missing assertions and unsafe fixture fields',()=>{
  for(const mutate of [s=>s.steps.pop(),s=>s.steps[1].view='wire',s=>s.steps[0].expect={},
    s=>s.steps[0].expect.extra=true,s=>s.steps[0].command='op Owner',s=>s.steps[0].expect.say={},
    s=>s.id='US-OWN-01',s=>s.needs='server',s=>s.timeoutMs=0]) {
    const s=structuredClone(story);mutate(s);assert.throws(()=>validateStory(s));
  }
});
for(const bad of [null,'wire','owner','server'])test(`villager three-view execution independently checks ${bad??'all'}`,async()=>{
  let closed=0;
  const r=await executeStory(story,()=>({collect:async step=>step.view===bad?{}:step.expect,close:async()=>closed++}));
  assert.equal(r.status,bad?'failed':'passed');assert.equal(closed,1);
  if(bad)assert.equal(r.transcript.at(-1).ok,false);
});
test('main evidence imports new full-story job/step but not unrelated unit logs',()=>{
  const run={event:'push',headBranch:'main',status:'completed',headSha:'a'.repeat(40),databaseId:1,
    url:'https://github.com/softmax-universe/craftmax/actions/runs/1',workflowName:'demo'};
  const results=['US-SRV-07','US-VIL-01','US-VIL-02','US-VIL-03','US-VIL-04'].map(id=>({id,status:'passed',transcript:['wire','owner','server'].map(view=>({view,ok:true}))}));
  const logs=[...results,{summary:{stories:5,passed:5,failed:0,skipped:0}}].map(x=>`paper-stories-and-soak\tThree-view stories\t2026-12-04T00:00:00Z ${JSON.stringify(x)}`).join('\n');
  assert.equal(mainEvidence(run,logs).results.length,5);
  assert.equal(mainEvidence(run,logs.replaceAll('paper-stories-and-soak','paper-stories-and-soak (stories)')).results.length,5);
  assert.throws(()=>mainEvidence(run,logs.replaceAll('paper-stories-and-soak','paper-stories-and-soak (mutation)')));
  assert.throws(()=>mainEvidence(run,logs.replaceAll('paper-stories-and-soak','minds-unit')));
});
