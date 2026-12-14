import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parse} from 'yaml';
import {plan,parseExecution,phases} from '../../demo/story-shards.mjs';
import {loadCatalog} from '../stories/catalog.mjs';
const entries=await loadCatalog(new URL('../../',import.meta.url));
test('every executable story exactly once per phase; native deadlines unchanged',()=>{
 const groups=plan(entries),ids=groups.flatMap(g=>g.ids);
 assert.deepEqual(ids.slice().sort(),entries.filter(s=>!Object.hasOwn(s,'manual')).map(s=>s.id).sort());
 assert.equal(new Set(ids).size,ids.length);
 for(const g of groups){
  assert.equal(g.budget,g.ids.reduce((n,id)=>n+entries.find(s=>s.id===id).timeoutMs+30000,0));
  assert.ok(g.budget<=1200000||g.ids.length===1);
  assert.ok(g.budget+240000<=35*60000,'build/startup/cleanup fit existing 35m cap');
 }
 assert.deepEqual(phases,['baseline','claims-off','restored']);
});
test('single public CLI result rejects partial, extra, timeout and wrong exits',()=>{
 const story=entries.find(s=>s.id==='US-NBR-01');
 const row={id:story.id,status:'passed',transcript:[]};
 const output=(r=row)=>[r,{summary:{stories:1,passed:Number(r.status==='passed'),failed:Number(r.status==='failed'),skipped:0}}].map(JSON.stringify).join('\n');
 const result={status:0,stdout:output(),stderr:''};
 assert.deepEqual(parseExecution(story,'baseline',result),row);
 assert.throws(()=>parseExecution(story,'claims-off',result));
 const failed={...row,status:'failed'};
 assert.deepEqual(parseExecution(story,'claims-off',{...result,status:1,stdout:output(failed)}),failed);
 for(const r of [{...result,status:1},{...result,error:Error('ETIMEDOUT')},{...result,stdout:output()+'\n{}'},{...result,stdout:output({...row,id:'US-OWN-02'})}])assert.throws(()=>parseExecution(story,'baseline',r));
});
test('workflow requires complete comparison; no serial mutation owner or deadline increase',()=>{
 const jobs=parse(readFileSync(new URL('../../.github/workflows/demo.yml',import.meta.url),'utf8')).jobs;
 const ref=jobs.changes.steps[0].with.ref;
 assert.match(ref,/github.event.pull_request.head.sha/);assert.match(ref,/github.event.merge_group.head_sha/);
 for(const name of ['story-shard','story-comparison'])assert.equal(jobs[name].steps[0].with.ref,ref);
 assert.equal(jobs['story-shard']['timeout-minutes'],35);
 assert.equal(jobs['story-shard'].strategy['fail-fast'],false);
 assert.ok(jobs['story-comparison'].needs.includes('story-shard'));
 assert.match(jobs['story-comparison'].if,/always\(\)/);
 assert.ok(jobs['regression-gate-physical'].needs.includes('story-comparison'));
 assert.ok(jobs.demo.needs.includes('story-comparison'));
 assert.match(jobs.demo.steps[0].run,/needs.story-comparison.result.*success/);
 const soak=parse(readFileSync(new URL('../../.github/workflows/paper-soak.yml',import.meta.url),'utf8')).jobs;
 assert.ok(!soak['paper-stories-and-soak'].strategy.matrix.group.includes('mutation'));
});
