// Scope/readiness inventory only: never fabricates story passes or moderator data.
import assert from 'node:assert/strict';
import {readFileSync,statSync} from 'node:fs';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {parseArgs,isDeepStrictEqual} from 'node:util';
import {parseStory} from '../stories/catalog.mjs';
export const root=new URL('../../',import.meta.url);
const read=path=>readFileSync(new URL(path,root),'utf8');
const text=x=>typeof x==='string'&&x.trim().length>0;
const fields=(value,keys,label)=>assert.deepEqual(Object.keys(value??{}).sort(),[...keys].sort(),`${label}: exact fields required`);
const relative=path=>{
  assert.ok(text(path)&&!path.startsWith('/')&&!path.split('/').includes('..'),`unsafe path: ${path}`);
  assert.ok(statSync(new URL(path,root)).isFile(),`missing file: ${path}`);
};
const command=cmd=>{
  assert.ok(text(cmd),'command required');
  const scripts=cmd.match(/[\w./-]+\.(?:mjs|js)\b/g)??[];
  assert.ok(scripts.length,'command must identify an executable script');
  scripts.forEach(relative);
};
export const loadStoryMap=()=>JSON.parse(read('evals/replies/story-map.json'));
export function sourceCatalog() {
  const rows=[...read('docs/stories.md').matchAll(/^\| (US-[A-Z]{3}-\d{2}) \|/gm)];
  assert.ok(rows.length,'empty source catalog');
  assert.equal(new Set(rows.map(m=>m[1])).size,rows.length,'duplicate source IDs');
  return rows.map(([,id])=>{
    const source=read(`stories/${id}.yaml`);
    assert.match(source,new RegExp(`^id: ${id}$`,'m'));
    return {id,storyExecutable:!/^manual:/m.test(source),storyNeeds:source.match(/^needs: (\w+)$/m)?.[1]??null};
  });
}
export function assertProductFixtureSource(id,source) {
  assert.match(source,/^fixture: paper-(?:product-[a-z-]+|menu|villager)$/m,`${id}: non-product fixture`);
}
export function validateStoryMap(map,catalog=sourceCatalog()) {
  fields(map,['schemaVersion','catalog','contract','purpose','profiles','stories'],'map');
  assert.equal(map.schemaVersion,2);
  assert.equal(map.catalog,'docs/stories.md');assert.equal(map.contract,'docs/ideas/reply-filter.md');
  assert.ok(text(map.purpose));relative(map.catalog);relative(map.contract);
  assert.ok(Array.isArray(map.stories),'stories must be an array');
  assert.deepEqual(map.stories.map(s=>s.id),catalog.map(s=>s.id),'exact ordered catalog coverage required');
  assert.ok(map.profiles&&typeof map.profiles==='object'&&!Array.isArray(map.profiles));
  for(const [name,p] of Object.entries(map.profiles)) {
    fields(p,['paths','command','readiness','scope'],`profile ${name}`);
    assert.ok(['partial','blocked'].includes(p.readiness),'readiness is not acceptance');
    assert.ok(text(p.scope));assert.ok(Array.isArray(p.paths)&&p.paths.length>0);p.paths.forEach(relative);command(p.command);
  }
  const selectedIds=`OWN-02 OWN-03 OWN-04 OWN-05 OWN-06 OWN-07 OWN-08 OWN-09 OWN-11 OWN-12 OWN-13 OWN-14 OWN-15 OWN-17 OWN-18 OWN-19 OWN-20 OWN-22 OWN-23 MIN-01 MIN-02 MIN-03 MIN-04 MIN-05 NBR-02 NBR-03 NBR-04 VIL-01 VIL-02 VIL-03 VIL-04 VIL-05 GOL-01 GOL-02 GOL-03`.split(' ').map(id=>`US-${id}`);
  assert.deepEqual(map.stories.filter(s=>s.classification==='measured-player-visible-text').map(s=>s.id),selectedIds,'reviewed text selection must not shrink');
  const used=new Set();
  for(const [i,s] of map.stories.entries()) {
    fields(s,['id','classification','reason','surfaces','storyExecutable','storyNeeds','storyCommand','measurementStatus','profile','missingWork','productReadiness'],s.id);
    assert.ok(text(s.reason),`${s.id}: written reason required`);
    assert.equal(s.storyExecutable,catalog[i].storyExecutable,`${s.id}: executable readiness drift`);
    assert.equal(s.storyNeeds,catalog[i].storyNeeds,`${s.id}: needs drift`);
    assert.equal(s.storyCommand,`node evals/stories/run.mjs --id ${s.id}`);command(s.storyCommand);
    assert.equal(s.measurementStatus,'not-run',`${s.id}: mapping cannot declare a pass or rate`);
    assert.ok(Array.isArray(s.surfaces));assert.equal(new Set(s.surfaces).size,s.surfaces.length);
    assert.ok(s.surfaces.every(v=>['reply','menu','villager','server-text'].includes(v)),'unknown surface');
    assert.ok(Array.isArray(s.missingWork)&&s.missingWork.every(text));
    assert.ok(['measured-player-visible-text','non-text','needs-host-server'].includes(s.classification));
    if(s.storyNeeds==='server'||s.id==='US-MOD-04')assert.equal(s.classification,'needs-host-server','server staging cannot become a reference pass');
    else assert.notEqual(s.classification,'needs-host-server','cannot defer unrelated stories to the host server');
    if(s.classification==='measured-player-visible-text') {
      fields(s.productReadiness,['status','blockers'],`${s.id} product readiness`);
      const readiness=s.productReadiness;
      assert.ok(['executable-on-product-path','deferred'].includes(readiness.status));
      assert.ok(Array.isArray(readiness.blockers)&&readiness.blockers.every(text));
      if(readiness.status==='executable-on-product-path') {
        assert.equal(s.storyExecutable,true,`${s.id}: manual is not product-ready`);
        assert.deepEqual(readiness.blockers,[],`${s.id}: unresolved product work`);
        // Legacy callback success is not authenticated product dispatch.
        const source=read(`stories/${s.id}.yaml`);
        assertProductFixtureSource(s.id,source);
      } else assert.ok(readiness.blockers.length,`${s.id}: exact product blockers required`);
      assert.ok(s.surfaces.length,`${s.id}: text surface required`);
      assert.ok(Object.hasOwn(map.profiles,s.profile),`${s.id}: exact product/fixture readiness profile required`);used.add(s.profile);
      assert.ok(s.missingWork.length,`${s.id}: missing work required even when an executable exists`);
    } else {
      assert.equal(s.productReadiness,null);
      assert.equal(s.profile,null);
      if(s.classification==='non-text') {assert.deepEqual(s.surfaces,[]);assert.deepEqual(s.missingWork,[]);}
      else assert.ok(s.missingWork.length,'operator staging needs exact missing work');
    }
  }
  assert.deepEqual([...used].sort(),Object.keys(map.profiles).sort(),'unused readiness profiles');
  return summarizeStoryMap(map);
}
export function summarizeStoryMap(map) {
  const count=predicate=>map.stories.filter(predicate).length;
  return {stories:map.stories.length,measuredPlayerVisibleText:count(s=>s.classification==='measured-player-visible-text'),
    nonText:count(s=>s.classification==='non-text'),needsHostServer:count(s=>s.classification==='needs-host-server'),
    executableStories:count(s=>s.storyExecutable),deferredStories:count(s=>!s.storyExecutable),
    measuredExecutable:count(s=>s.classification==='measured-player-visible-text'&&s.storyExecutable),
    measuredDeferred:count(s=>s.classification==='measured-player-visible-text'&&!s.storyExecutable),
    productExecutable:count(s=>s.productReadiness?.status==='executable-on-product-path'),
    selectedDeferred:count(s=>s.productReadiness?.status==='deferred'),
    measurements:count(s=>s.measurementStatus!=='not-run')};
}
// Bounded serial subprocesses preserve the exact public CLI and independent
// wire/owner/server assertions. Results are NOT moderator rates.
export function storyDeadline(id,source=read(`stories/${id}.yaml`)) {
  assert.match(id,/^US-[A-Z]{3}-\d{2}$/,'invalid story deadline ID');
  const story=parseStory(source);assert.equal(story.id,id,'deadline story ID mismatch');
  assert.ok(!Object.hasOwn(story,'manual'),'manual story has no execution deadline');
  return story.timeoutMs+60000; // Validated per-fixture execution budget plus bounded cleanup.
}
export function runStory(id,dataClass) {
  const args=['evals/stories/run.mjs','--id',id,'--data-class',dataClass];
  const result=spawnSync(process.execPath,args,{cwd:fileURLToPath(root),encoding:'utf8',timeout:storyDeadline(id),maxBuffer:4*1024*1024});
  return {exitCode:result.status,stdout:result.stdout??'',error:result.error?.message??null};
}
export function checkStoryExecution(id,dataClass,result) {
  assert.equal(result.exitCode,0,`${id}/${dataClass}: CLI exit`);
  assert.equal(result.error,null,`${id}/${dataClass}: subprocess error`);
  // Reject extra/missing stories, malformed lines, empty transcripts, skipped
  // views and forged successful summaries over a failed individual result.
  const lines=result.stdout.trim().split('\n').map(line=>JSON.parse(line));
  assert.equal(lines.length,2,`${id}/${dataClass}: one story and one summary required`);
  const [story,summary]=lines;
  assert.equal(story.id,id);assert.equal(story.status,'passed');
  assert.deepEqual(story.transcript.map(t=>t.view),['wire','owner','server']);
  const matches=(actual,expected)=>expected&&typeof expected==='object'&&!Array.isArray(expected)
    ?actual!==null&&typeof actual==='object'&&Object.entries(expected).every(([k,v])=>Object.hasOwn(actual,k)&&matches(actual[k],v))
    :isDeepStrictEqual(actual,expected);
  assert.ok(story.transcript.every((t,i)=>t.step===i+1&&t.ok===true&&t.observed&&t.expected&&Object.keys(t.expected).length&&matches(t.observed,t.expected)));
  assert.deepEqual(summary,{summary:{stories:1,passed:1,failed:0,skipped:0}});
}
export function executionCoverageComplete(ids,remaining,executions) {
  const expected=ids.flatMap(id=>['minor','adult'].map(dataClass=>`${id}/${dataClass}`)).sort();
  const actual=executions.map(e=>`${e.id}/${e.dataClass}`).sort();
  return ids.length>0&&remaining.length===0&&executions.every(e=>e.status==='passed')&&isDeepStrictEqual(actual,expected);
}
export function fullReadiness(map,{run=runStory,runReady=false}={}) {
  const inventory=validateStoryMap(map);
  const selected=map.stories.filter(s=>s.classification==='measured-player-visible-text');
  const remaining=selected.filter(s=>s.productReadiness.status==='deferred').map(s=>({id:s.id,reasons:s.productReadiness.blockers}));
  const executions=[];
  // A known incomplete product scope fails immediately without starting Paper.
  // --run-ready is diagnostic only and cannot waive those remaining IDs.
  if(!remaining.length||runReady)for(const s of selected.filter(s=>s.productReadiness.status==='executable-on-product-path'))
    for(const dataClass of ['minor','adult']) {
      try {checkStoryExecution(s.id,dataClass,run(s.id,dataClass));executions.push({id:s.id,dataClass,status:'passed'});}
      catch(e){executions.push({id:s.id,dataClass,status:'failed',reason:e.message});}
    }
  for(const failure of executions.filter(e=>e.status!=='passed')) {
    let entry=remaining.find(s=>s.id===failure.id);
    if(!entry){entry={id:failure.id,reasons:[]};remaining.push(entry);}
    entry.reasons.push(`${failure.dataClass}: ${failure.reason}`);
  }
  const passed=executionCoverageComplete(selected.map(s=>s.id),remaining,executions);
  return {gate:passed?'passed':'failed',inventory,selectedIds:selected.map(s=>s.id),remaining,executions,
    executionStatus:executions.length?'run':'not-run',moderatorMeasurement:'not-run'};
}
export function main(args=process.argv.slice(2)) {
  const {values}=parseArgs({args,options:{inventory:{type:'boolean'},'run-ready':{type:'boolean'}}});
  assert.ok(!(values.inventory&&values['run-ready']),'choose inventory or execution');
  const map=loadStoryMap();
  if(values.inventory){console.log(JSON.stringify({scope:'inventory-only',...validateStoryMap(map)}));return 0;}
  const result=fullReadiness(map,{runReady:values['run-ready']});
  console.log(JSON.stringify(result));return result.gate==='passed'?0:1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  try{process.exitCode=main();}catch(e){console.error(e.message);process.exitCode=1;}
}
