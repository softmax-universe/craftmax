import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,existsSync,rmSync,symlinkSync,truncateSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {encodePNG} from '../../../minds/design/png.js';
import {digest} from '../scan.mjs';
import {summarize} from '../scoring.mjs';
import {renderReport,LIMITS} from '../report.mjs';
const cli=fileURLToPath(new URL('../report.mjs',import.meta.url));
const png=Buffer.from(encodePNG(1,1,new Uint8Array([0,128,255,255])));
const imageDigest=`sha256:${createHash('sha256').update(png).digest('hex')}`;
const cohort='frozen-cohort',hostile='<script>alert("x")</script><img src="https://evil.invalid/x" onerror="bad()">&\'';
function fixture({runId='candidate',pairwise=1,stopped=false,valid=true,cohortId=cohort,rows=3}={}) {
  const scheduled=[{id:'cow-0',caseId:'cow'},{id:'tree-0',caseId:'tree'},{id:'tree-1',caseId:'tree'}];
  const results=scheduled.slice(0,rows).map(s=>({...s,cohort:cohortId,status:'graded',passed:true,quality:4,imageDigest,pairwise,
    hard:{pass:false,honestyFailure:true,checks:{completion:false}},
    baselineIdentity:{runId:'opponent',runContentDigest:digest('opponent'),cohort:cohortId,complete:true,caseId:s.caseId,imageDigest},
    judges:[{modelId:'judge',rubric:{status:'graded',binding:{modelId:'judge',imageDigests:[imageDigest]},scores:{detail:{score:4,reason:hostile}}}}]}));
  return {results,report:summarize({runId,cohort:cohortId,scheduled,results,stopped,calibration:{valid,cohort:cohortId}})};
}
function setup(t) {
  const dir=mkdtempSync(join(tmpdir(),'bq-report-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const path=n=>join(dir,n),json=(n,v)=>{writeFileSync(path(n),JSON.stringify(v));return path(n);};
  writeFileSync(path('sheet.png'),png);
  const run=(candidate,extra=[],assets=[])=>{
    json('run.json',candidate);json('assets.json',assets);
    return spawnSync(process.execPath,[cli,'--input',path('run.json'),'--assets',path('assets.json'),'--out',path('report.html'),...extra],{encoding:'utf8',timeout:10000});
  };
  return {path,json,run};
}
function rehash(input) {const {contentDigest,...body}=input.report;input.report.contentDigest=digest(body);return input;}

test('real CLI embeds explicit local PNGs, escapes hostile text and preserves input bytes',t=>{
  const {path,run}=setup(t),input=fixture();input.results[0].reason=hostile;
  const result=run(input,[],[{runId:'candidate',sampleId:'cow-0',path:path('sheet.png')}]);
  assert.equal(result.status,0,result.stderr);
  const html=readFileSync(path('report.html'),'utf8');
  assert.match(html,/data:image\/png;base64,/);assert.match(html,/&lt;script&gt;/);
  assert.doesNotMatch(html,/<script|<img src="https:|onerror="bad/);
  assert.match(html,/honesty failure: true/);assert.match(html,/completion.*false/s);
  assert.match(html,/scheduled: 3; graded: 3/);assert.match(html,/coverage: 3\/3 \(100%\)/);
  assert.match(html,/frozen alert threshold: &gt; 30/);assert.match(html,/Content-Security-Policy/);
  assert.deepEqual(JSON.parse(readFileSync(path('run.json'),'utf8')),input);
  assert.match(html,/Contact sheet unavailable/);
});

test('compact run.mjs projection and API are read-only, without invented hard/rubric details',t=>{
  const {run,path}=setup(t),input=fixture();
  input.results=input.results.map(({id,caseId,status,passed,hard})=>({id,caseId,status,passed,checks:hard.checks}));
  const before=structuredClone(input);
  assert.equal(run(input).status,0);
  assert.match(readFileSync(path('report.html'),'utf8'),/honesty failure: unknown/);
  assert.match(readFileSync(path('report.html'),'utf8'),/completion.*false/s);
  renderReport({candidate:input});assert.deepEqual(input,before);
});

test('summary-only input renders unknown reasons and unknown Elo without inventing zero',t=>{
  const {run,path}=setup(t),input=fixture();delete input.results;
  for(const s of input.report.samples){s.baselineIdentity=null;s.pairwise=null;}
  input.report.baselineIdentity=null;input.report.aggregateElo=null;
  for(const c of Object.values(input.report.cases))c.elo=null;
  const result=run(rehash(input));assert.equal(result.status,0,result.stderr);
  const html=readFileSync(path('report.html'),'utf8');
  assert.match(html,/aggregate Elo: unknown/);assert.match(html,/reasons: unknown/);assert.match(html,/regression: unknown/);
});

test('partial inventory, errored/ungraded/missing coverage and invalid calibration stay diagnostic',t=>{
  const {run,path}=setup(t),input=fixture({rows:2});
  input.results[0].status='ungraded';input.results[1].status='errored';
  input.report=summarize({runId:'candidate',cohort,scheduled:input.report.samples.map(({id,caseId})=>({id,caseId})),results:input.results,calibration:{valid:false,cohort}});
  assert.equal(run(input).status,0);
  const html=readFileSync(path('report.html'),'utf8');
  assert.match(html,/Calibration valid: false; complete: false; diagnostic: true/);
  assert.match(html,/errored: 1; ungraded: 1; missing: 1/);assert.match(html,/coverage: 0\/3 \(0%\)/);
  assert.match(html,/Quality: unknown; aggregate Elo: unknown/);
});

test('comparison delegates frozen strict regression threshold and cohort custody to compareRuns',t=>{
  const {run,path,json}=setup(t),base=fixture({runId:'baseline'}),candidate=fixture({pairwise:0});
  json('base.json',base);let result=run(candidate,['--baseline',path('base.json')]);
  assert.equal(result.status,0,result.stderr);assert.match(readFileSync(path('report.html'),'utf8'),/Comparable: true; regression: true; Elo drop: 32/);
  rmSync(path('report.html'));
  // Persisted reports can contain fractional Elo from equal-case weighting.
  candidate.report.aggregateElo=base.report.aggregateElo-30;rehash(candidate);
  result=run(candidate,['--baseline',path('base.json')]);assert.equal(result.status,0,result.stderr);
  assert.match(readFileSync(path('report.html'),'utf8'),/regression: false; Elo drop: 30/);
  rmSync(path('report.html'));
  result=run(fixture({cohortId:'other'}),['--baseline',path('base.json')]);assert.equal(result.status,0,result.stderr);
  assert.match(readFileSync(path('report.html'),'utf8'),/Comparable: false; regression: unknown; Elo drop: unknown/);
});

for(const variant of ['missing','mismatch','remote','file-url','network-path','duplicate','unknown-sample','symlink','not-png'])test(`CLI refuses ${variant} asset without creating output`,t=>{
  const {run,path}=setup(t),input=fixture(),asset={runId:'candidate',sampleId:'cow-0',path:path('sheet.png')};
  if(variant==='missing')asset.path=path('absent.png');
  if(variant==='mismatch')writeFileSync(path('sheet.png'),Buffer.concat([png,Buffer.from('wrong')]));
  if(variant==='remote')asset.path='https://evil.invalid/image.png';
  if(variant==='file-url')asset.path='file:///etc/passwd';
  if(variant==='network-path')asset.path='//evil.invalid/image.png';
  if(variant==='unknown-sample')asset.sampleId='absent';
  if(variant==='symlink'){symlinkSync(path('sheet.png'),path('link.png'));asset.path=path('link.png');}
  if(variant==='not-png') {
    const bytes=Buffer.from('not a PNG');writeFileSync(path('sheet.png'),bytes);
    input.report.samples[0].imageDigest=`sha256:${createHash('sha256').update(bytes).digest('hex')}`;
    input.results[0].imageDigest=input.report.samples[0].imageDigest;
    input.results[0].judges[0].rubric.binding.imageDigests=[input.results[0].imageDigest];rehash(input);
  }
  const result=run(input,[],variant==='duplicate'?[asset,asset]:[asset]);
  assert.notEqual(result.status,0);assert.equal(existsSync(path('report.html')),false);
});

for(const variant of ['digest','capture','judge-binding','sample-case','counts','too-many-samples','deep','large-string','proto'])test(`CLI rejects malformed ${variant} input`,t=>{
  const {run,path}=setup(t),input=fixture();
  if(variant==='digest')input.report.runId='tampered';
  if(variant==='capture')input.results[0].capture={imageDigest:digest('other')};
  if(variant==='judge-binding')input.results[0].judges[0].rubric.binding.imageDigests=[digest('other')];
  if(variant==='sample-case')input.results[0].caseId='other';
  if(variant==='counts'){input.report.counts.missing=1;rehash(input);}
  if(variant==='too-many-samples'){input.report.samples=Array(257).fill(input.report.samples[0]);rehash(input);}
  if(variant==='deep'){let x=input;for(let i=0;i<60;i++){x.more={};x=x.more;}}
  if(variant==='large-string')input.results[0].reason='x'.repeat(LIMITS.string+1);
  if(variant==='proto')input.results[0].hard=JSON.parse('{"__proto__":{"polluted":true}}');
  const result=run(input);assert.notEqual(result.status,0);assert.equal(existsSync(path('report.html')),false);
});

test('ungraded or status-less rubric payloads are unknown, never displayed as graded reasons',t=>{
  const {run,path}=setup(t);
  for(const status of ['ungraded',undefined]) {
    const input=fixture(),rubric=input.results[0].judges[0].rubric;
    if(status===undefined)delete rubric.status;else rubric.status=status;
    delete rubric.binding;rubric.scores.detail.reason='UNBOUND STALE REASON';
    assert.equal(run(input).status,0);
    const html=readFileSync(path('report.html'),'utf8');assert.doesNotMatch(html,/UNBOUND STALE REASON/);
    rmSync(path('report.html'));
  }
});

test('attached status cannot contradict known per-case graded quality',t=>{
  const {run,path}=setup(t),input=fixture({rows:2});
  input.results[1].status='errored';
  const scheduled=input.report.samples.map(({id,caseId})=>({id,caseId}));
  input.report=summarize({runId:'candidate',cohort,scheduled,results:input.results,calibration:{valid:true,cohort}});
  [input.results[0].status,input.results[1].status]=[input.results[1].status,input.results[0].status];
  assert.notEqual(run(input).status,0);assert.equal(existsSync(path('report.html')),false);
});

test('CLI rejects invalid JSON, oversized regular files and invalid flags',t=>{
  const {path}=setup(t);
  const invoke=args=>spawnSync(process.execPath,[cli,...args],{encoding:'utf8',timeout:10000});
  writeFileSync(path('bad.json'),'{not-json');
  assert.notEqual(invoke(['--input',path('bad.json'),'--out',path('report.html')]).status,0);
  truncateSync(path('bad.json'),LIMITS.json+1);
  assert.match(invoke(['--input',path('bad.json'),'--out',path('report.html')]).stderr,/exceeds limit/);
  for(const args of [[],['--input','https://evil.invalid/x'],['--out',path('report.html'),'--out',path('other')],['--threshold','0']])assert.notEqual(invoke(args).status,0);
  assert.equal(existsSync(path('report.html')),false);
});

test('asset limits and existing outputs/symlinks are preserved',t=>{
  const {run,path}=setup(t),input=fixture(),asset={runId:'candidate',sampleId:'cow-0',path:path('sheet.png')};
  truncateSync(path('sheet.png'),LIMITS.png+1);
  assert.notEqual(run(input,[],[asset]).status,0);
  writeFileSync(path('report.html'),'keep this');
  assert.notEqual(run(input).status,0);assert.equal(readFileSync(path('report.html'),'utf8'),'keep this');
  rmSync(path('report.html'));writeFileSync(path('target'),'untouched');symlinkSync(path('target'),path('report.html'));
  assert.notEqual(run(input).status,0);assert.equal(readFileSync(path('target'),'utf8'),'untouched');
  assert.throws(()=>renderReport({candidate:input,assets:Array(513).fill(asset)}),/asset count/);
});
