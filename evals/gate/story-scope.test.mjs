import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {heavyProductStories,storyScope,scopedBaseline,scopeStoryMetrics} from './story-scope.mjs';
import {compare} from './scorecard.mjs';
import {storyMetrics} from './measure.mjs';
const stories=[{id:'US-OWN-05'},{id:'US-MIN-02'},{id:'US-GOL-02'},{id:'US-MIN-05',manual:'not ready'},{id:'US-NBR-04'}];
const c={stories};
const metrics={'stories.US-OWN-05.passed':{value:1,tier:'stories',direction:'higher',tolerance:0},'stories.US-MIN-02.passed':{value:1,tier:'stories',direction:'higher',tolerance:0},'stories.US-GOL-02.passed':{value:1,tier:'stories',direction:'higher',tolerance:0},'stories.passed':{value:4,tier:'stories',direction:'higher',tolerance:0}};
const b={version:1,members:{stories:stories.map(s=>s.id)},metrics};
test('full/default scope retains every story and original numeric policy',()=>{
 const s=storyScope(c);assert.deepEqual(s.stories,stories);assert.deepEqual(s.omitted,[]);
 assert.equal(scopedBaseline(b,s),b);assert.equal(scopeStoryMetrics(metrics,s),metrics);
 assert.throws(()=>storyScope(c,'anything'));assert.equal(heavyProductStories.length,7);
});
test('PR scope omits only exact executable D2 IDs; legacy, unknown and deferrals remain',()=>{
 const s=storyScope(c,'pr-smoke');assert.deepEqual(s.omitted,['US-MIN-02','US-GOL-02']);
 assert.deepEqual(s.stories.map(s=>s.id),['US-OWN-05','US-MIN-05','US-NBR-04']);
 assert.equal(s.complete,false);
 const p=scopedBaseline(b,s);assert.deepEqual(p.members,b.members);assert.deepEqual(Object.keys(p.metrics),['stories.US-OWN-05.passed']);
 assert.equal(b.metrics['stories.passed'].value,4);
 assert.deepEqual(scopeStoryMetrics(metrics,s),Object.fromEntries(Object.entries(metrics).filter(([k])=>k!=='stories.passed')));
});
test('partial measurement cannot pass the full gate or hide a retained story regression',()=>{
 const s=storyScope(c,'pr-smoke'),p=scopedBaseline(b,s);
 const measured={'stories.US-OWN-05.passed':1};
 assert.equal(compare({metrics:measured,members:b.members,selected:['stories'],baseline:b}).passed,false);
 assert.equal(compare({metrics:measured,members:b.members,selected:['stories'],baseline:p}).passed,true);
 assert.equal(compare({metrics:{'stories.US-OWN-05.passed':0},members:b.members,selected:['stories'],baseline:p}).passed,false);
});
test('full policy validation rejects weakened omitted metrics and removed membership before projection',()=>{
 const weakened=structuredClone(b);weakened.metrics['stories.US-MIN-02.passed'].value=0;
 assert.equal(compare({metrics:{},members:b.members,selected:[],baseline:weakened,base:b}).passed,false);
 const removed=structuredClone(b);delete removed.metrics['stories.US-GOL-02.passed'];
 assert.equal(compare({metrics:{},members:b.members,selected:[],baseline:removed,base:b}).passed,false);
 const missing=structuredClone(b);missing.members.stories.pop();
 assert.equal(compare({metrics:{},members:b.members,selected:[],baseline:missing,base:b}).passed,false);
});
test('full story metrics demand all rows, no full aggregate from a partial execution',()=>{
 const rows=stories.map(s=>({id:s.id,status:s.manual?'skipped':'passed',transcript:[{ok:true}]}));
 assert.equal(storyMetrics(c,rows)['stories.passed'].value,4);
 assert.throws(()=>storyMetrics(c,rows.filter(r=>r.id!=='US-GOL-02')));
});
test('PR default full is refused before any Paper acquisition; stale scorecards invalidated',()=>{
 const r=spawnSync(process.execPath,['evals/gate/run.mjs','--tier','full'],{encoding:'utf8',env:{...process.env,GITHUB_EVENT_NAME:'pull_request'}});
 assert.equal(r.status,1);assert.match(r.stderr,/PR physical runs require explicit pr-smoke/);
 const card=JSON.parse(readFileSync(new URL('../out/scorecard.json',import.meta.url)));
 assert.equal(card.passed,false);assert.deepEqual(card.metrics,{});
});
test('workflow explicitly selects PR smoke, retaining default full for other events',()=>{
 const yaml=readFileSync(new URL('../../.github/workflows/demo.yml',import.meta.url),'utf8');
 assert.match(yaml,/if \[ "\$\{\{ github.event_name \}\}" = "pull_request" \]; then\s+CRAFTMAX_JOBS_DISPOSABLE=yes bash scripts\/check.sh full --story-scope pr-smoke\s+else\s+CRAFTMAX_STORY_RESULTS=evals\/out\/sharded\/baseline.json CRAFTMAX_JOBS_DISPOSABLE=yes bash scripts\/check.sh full\s+fi/);
 const run=readFileSync(new URL('./run.mjs',import.meta.url),'utf8');
 assert.match(run,/card\.fullReadiness=false/);assert.match(run,/card\.unmeasuredStoryIds=scope\.omitted/);
 assert.ok(run.indexOf('const integrity=compare')<run.indexOf('scopedBaseline(baseline,scope)'));
});
