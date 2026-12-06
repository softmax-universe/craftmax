import {readFile} from 'node:fs/promises';
import {loadCatalog} from '../stories/catalog.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mainEvidence,renderStatus} from '../stories/status.mjs';
test('T-STORY-status: committed table reproduces from status-only main snapshot offline',async()=>{
 const root=new URL('../../',import.meta.url);
 const markdown=await readFile(new URL('docs/stories.md',root),'utf8');
 const snapshot=JSON.parse(await readFile(new URL('evals/stories/main-status.json',root),'utf8'));
 assert.equal(renderStatus(markdown,await loadCatalog(root),snapshot),markdown);
});
const run = {event:'push',headBranch:'main',status:'completed',headSha:'a'.repeat(40),databaseId:1,url:'https://github.com/softmax-universe/craftmax/actions/runs/1',workflowName:'demo'};
const result = {id:'US-SRV-07',status:'passed',transcript:['owner','wire','server'].map(view=>({view,ok:true}))};
const line = value => `paper-conformance\tThree-view version-mismatch story\t2026-12-04T12:34:26Z ${JSON.stringify(value)}`;
const log = [line(result),line({summary:{stories:1,passed:1,failed:0,skipped:0}})].join('\n');
const md = '# User stories\n\nText\n\n| ID | Story | Passes when | Tests | Built by |\n| --- | --- | --- | --- | --- |\n| US-SRV-07 | Story | Rule | Test | Idea |\n| US-NBR-01 | Other | Rule | Test | Idea |\n';
const entries = [{id:'US-SRV-07'},{id:'US-NBR-01',manual:'Not implemented'}];
test('T-STORY-status: real main metadata and three-view results render with SHA; manual never passes',()=>{
 const evidence=mainEvidence(run,log), output=renderStatus(md,entries,evidence);
 assert.match(output,/US-SRV-07 .* passed \|/);
 assert.match(output,/US-NBR-01 .* deferred \(manual\) \|/);
 assert.ok(output.includes(run.headSha));
 assert.equal(renderStatus(output,entries,evidence),output);
});
test('T-STORY-status: rejects PR, dispatch, wrong branch/repo/workflow and unfinished runs',()=>{
 for (const change of [{event:'pull_request'},{event:'workflow_dispatch'},{headBranch:'topic'},{status:'in_progress'},{headSha:'bad'},{databaseId:0},{url:'https://example.com'},{workflowName:'unit'}]) assert.throws(()=>mainEvidence({...run,...change},log));
});
test('T-STORY-status: refuses missing/duplicate/inconsistent evidence and unit-test lookalikes',()=>{
 for (const invalid of ['',line(result),log+'\n'+line(result),log+'\n'+line({summary:{stories:1,passed:1,failed:0,skipped:0}}),log.replace('"passed":1','"passed":2'),log.replaceAll('paper-conformance','minds-unit'),log.replace('"ok":true','"ok":false')]) assert.throws(()=>mainEvidence(run,invalid));
});
test('T-STORY-status: absent executable is not run; the server operator deferrals and failures are not passes',()=>{
 const evidence={run,results:[]};
 assert.match(renderStatus(md,entries,evidence),/US-SRV-07 .* not run \|/);
 assert.match(renderStatus(md,[entries[0],{...entries[1],needs:'server'}],evidence),/deferred \(needs server staging\)/);
 assert.match(renderStatus(md,entries,{run,results:[{id:'US-SRV-07',status:'failed'}]}),/ failed \|/);
 assert.throws(()=>renderStatus(md,entries,{run,results:[{id:'US-NBR-01',status:'passed'}]}));
 assert.throws(()=>renderStatus(md,entries,{run,results:[{id:'US-DEV-99',status:'passed'}]}));
 assert.throws(()=>renderStatus(md,entries.slice(1),evidence));
});
