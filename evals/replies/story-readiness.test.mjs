import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {loadStoryMap,validateStoryMap,fullReadiness,checkStoryExecution,executionCoverageComplete,assertProductFixtureSource} from './story-map.mjs';
const id='US-GOL-03';
const output=()=>({exitCode:0,error:null,stdout:[
 {id,status:'passed',transcript:['wire','owner','server'].map((view,i)=>({step:i+1,view,ok:true,observed:{real:true},expected:{real:true}}))},
 {summary:{stories:1,passed:1,failed:0,skipped:0}}
].map(JSON.stringify).join('\n')});
function deferredMap(){
 const m=loadStoryMap();m.stories.find(s=>s.id==='US-MIN-03').productReadiness={status:'deferred',blockers:['authored unresolved product scope']};return m;
}
test('default readiness fails any known incomplete scope without starting a server',()=>{
 // Repository membership is now complete; explicitly inject the incomplete
 // scope so this regression still protects the fail-before-execution guard.
 const result=fullReadiness(deferredMap(),{run(){throw Error('must not start Paper');}});
 assert.equal(result.gate,'failed');assert.equal(result.inventory.selectedDeferred,1);
 assert.ok(result.remaining.some(s=>s.id==='US-MIN-03'));
 assert.equal(result.executionStatus,'not-run');assert.deepEqual(result.executions,[]);
 assert.equal(result.moderatorMeasurement,'not-run');
});
test('explicit inventory is not the full-readiness command',()=>{
 const r=spawnSync(process.execPath,['evals/replies/story-map.mjs','--inventory'],{encoding:'utf8',cwd:new URL('../../',import.meta.url)});
 assert.equal(r.status,0);assert.equal(JSON.parse(r.stdout).scope,'inventory-only');
});
test('legacy away membership cannot be relabeled as product readiness',()=>{
 // OWN17 now has a real product host. Keep testing the SAME production
 // assertion against the legacy fixture text, rather than making this vacuous.
 assert.throws(()=>assertProductFixtureSource('US-OWN-17','fixture: paper-away\n'),/non-product fixture/);
 assertProductFixtureSource('US-OWN-17','fixture: paper-product-instruction\n');
});
test('manual and unresolved product blockers cannot be promoted',()=>{
 for(const target of ['US-GOL-01','US-GOL-03']){
  const m=loadStoryMap(),s=m.stories.find(s=>s.id===target);
  s.productReadiness={status:'executable-on-product-path',blockers:['not finished']};
  assert.throws(()=>validateStoryMap(m));
 }
});
test('run-ready diagnoses every ready ID in BOTH classes but cannot pass remaining scope',()=>{
 const calls=[],m=deferredMap();
 const result=fullReadiness(m,{runReady:true,run:(id,dataClass)=>{
  calls.push([id,dataClass]);const o=output();const lines=o.stdout.split('\n').map(JSON.parse);lines[0].id=id;o.stdout=lines.map(JSON.stringify).join('\n');return o;
 }});
 const ready=m.stories.filter(s=>s.productReadiness?.status==='executable-on-product-path');
 assert.deepEqual(calls,ready.flatMap(s=>['minor','adult'].map(c=>[s.id,c])));
 assert.equal(result.executions.length,68);assert.ok(result.executions.every(e=>e.status==='passed'));
 assert.equal(result.gate,'failed');assert.equal(result.remaining.length,1);
});
test('one failed class remains a failed invocation without masking the other',()=>{
 const result=fullReadiness(loadStoryMap(),{runReady:true,run:(id,dataClass)=>{
  if(id==='US-GOL-03'&&dataClass==='adult')return {...output(),exitCode:2};
  const o=output();const lines=o.stdout.split('\n').map(JSON.parse);lines[0].id=id;o.stdout=lines.map(JSON.stringify).join('\n');return o;
 }});
 assert.deepEqual(result.executions.filter(e=>e.status==='failed').map(e=>[e.id,e.dataClass]),[['US-GOL-03','adult']]);
 assert.equal(result.gate,'failed');
});
test('strict CLI parser accepts only a complete single three-view pass',()=>checkStoryExecution(id,'minor',output()));
for(const [name,mutate] of [
 ['skipped',o=>{const a=o.stdout.split('\n').map(JSON.parse);a[1].summary.skipped=1;o.stdout=a.map(JSON.stringify).join('\n');}],
 ['wrong ID',o=>{o.stdout=o.stdout.replaceAll(id,'US-GOL-01');}],
 ['missing view',o=>{const a=o.stdout.split('\n').map(JSON.parse);a[0].transcript.pop();o.stdout=a.map(JSON.stringify).join('\n');}],
 ['false view',o=>{o.stdout=o.stdout.replace('"ok":true','"ok":false');}],
 ['failed story with passing summary',o=>{o.stdout=o.stdout.replace('"status":"passed"','"status":"failed"');}],
 ['extra result',o=>{o.stdout+='\n{}';}],
 ['timeout',o=>{o.error='timed out';o.exitCode=null;}],
 ['nonzero exit',o=>{o.exitCode=1;}],
 ['no output',o=>{o.stdout='';}]
])test(`reject ${name}`,()=>{const o=output();mutate(o);assert.throws(()=>checkStoryExecution(id,'adult',o));});
test('full coverage needs every ID/class exactly once, not just equal totals',()=>{
 const ids=['US-OWN-02','US-GOL-03'],executions=ids.flatMap(id=>['minor','adult'].map(dataClass=>({id,dataClass,status:'passed'})));
 assert.equal(executionCoverageComplete(ids,[],executions),true);
 for(const bad of [executions.slice(1),[...executions,executions[0]],executions.map(e=>({...e,dataClass:'minor'})),executions.map((e,i)=>i?e:{...e,status:'failed'})])
  assert.equal(executionCoverageComplete(ids,[],bad),false);
 assert.equal(executionCoverageComplete(ids,[{id:ids[0]}],executions),false);
 assert.equal(executionCoverageComplete([],[],[]),false);
});
test('forged ok flag cannot mask mismatching observed and expected evidence',()=>{
 const o=output();o.stdout=o.stdout.replace('"observed":{"real":true}','"observed":{"real":false}');
 assert.throws(()=>checkStoryExecution(id,'minor',o));
});
test('changing a required text story to non-text cannot shrink gate scope',()=>{
 const m=loadStoryMap(),s=m.stories.find(s=>s.id==='US-GOL-01');
 Object.assign(s,{classification:'non-text',surfaces:[],profile:null,missingWork:[],productReadiness:null});
 assert.throws(()=>validateStoryMap(m),/text selection must not shrink/);
});
