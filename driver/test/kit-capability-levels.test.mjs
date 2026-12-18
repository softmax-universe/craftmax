import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, mkdtempSync, rmSync, cpSync, mkdirSync, writeFileSync, symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {capabilityEvidence, capabilityLevels} from '../kit/capability-levels.mjs';
import {writeReports} from '../kit/reports.mjs';
const example=name=>JSON.parse(readFileSync(new URL(`../../spec/v0.1/examples/valid/${name}.json`,import.meta.url))).message;
const appeared=example('event.body.appeared'),hello=example('hello.result');
const body=appeared.params.body;
const record=(direction,message,connection='a')=>({pid:1,connection,direction,message});
const setup=()=>[record('out',{jsonrpc:'2.0',id:'hello-1',method:'hello',params:{version:'0.1'}}),record('in',hello),record('in',appeared)];
const request=id=>record('out',{jsonrpc:'2.0',id,method:'mc.goto',params:{body,deadline_s:10,args:{x:8,y:78,z:8,r:1}}});
const receipt=(id,status='done')=>record('in',{jsonrpc:'2.0',id,result:{status,note:'fixture',code:status==='done'?'arrived':'unsupported',evidence:status==='done'?{pos:{x:8,y:78,z:8}}:{}}});
const observation=id=>record('observation',{id,body,op:'mc.goto',check:'observed',views:['server','owner']});
const trial=id=>[request(id),receipt(id),observation(id)];
const suite=(records,status='pass',checkStatus='pass')=>({name:'movement',status,checks:[{name:'observed',status:checkStatus}],capabilityEvidence:capabilityEvidence(records.map(r=>JSON.stringify(r)).join('\n'))});
const row=(records,status,checkStatus)=>capabilityLevels([suite(records,status,checkStatus)]).find(c=>c.op==='mc.goto');

test('advertisement, authenticated connection, activity, observed completion and repeat are distinct',()=>{
  assert.equal(row([record('in',appeared)]).level,'available');
  assert.equal(row(setup()).level,'connected');
  assert.equal(row([...setup(),request('one'),receipt('one')]).level,'acting');
  assert.equal(row([...setup(),...trial('one')]).level,'completed');
  const repeated=row([...setup(),...trial('one'),...trial('two')]);
  assert.equal(repeated.level,'reliable');assert.equal(repeated.completedTrials,2);
  assert.ok(repeated.evidence.every(e=>e.source && e.connection && e.suite));
});

test('receipt alone, disconnected dispatch, rejection and wrong attribution cannot complete',()=>{
  assert.deepEqual(capabilityLevels([suite([receipt('one'),observation('one')])]),[]);
  assert.equal(row([...setup(),record('transport',{closed:true}),...trial('one')]).level,'connected');
  assert.equal(row([...setup(),request('one'),receipt('one','rejected'),observation('one')]).levels.completed,false);
  for(const mutate of [r=>r.connection='other',r=>r.message.body='h_other',r=>r.message.op='mc.dig',r=>r.message.views=['server'],r=>r.message.id='wrong']) {
    const obs=observation('one');mutate(obs);
    assert.equal(row([...setup(),request('one'),receipt('one'),obs]).levels.completed,false);
  }
});

test('two suite names cannot turn one request into repeat completion',()=>{
  const one=suite([...setup(),...trial('one')]);
  const duplicate={...one,name:'duplicate'};
  const result=capabilityLevels([one,duplicate]).find(c=>c.op==='mc.goto');
  assert.equal(result.completedTrials,1);
  assert.equal(result.level,'completed');
  assert.equal(result.levels.reliable,false);
});

test('missing repeat, cached IDs, conflicting results and invalid native evidence never prove reliability',()=>{
  assert.equal(row([...setup(),...trial('one'),...trial('one')]).completedTrials,1);
  assert.equal(row([...setup(),...trial('one'),request('two'),receipt('two')]).levels.reliable,false);
  const conflict=row([...setup(),...trial('one'),...trial('two'),receipt('one','rejected')]);
  assert.equal(conflict.levels.reliable,false);assert.equal(conflict.completedTrials,1);
  const invalid=receipt('one');invalid.message.result.evidence={};
  assert.equal(row([...setup(),request('one'),invalid,observation('one')]).levels.completed,false);
  const reused=request('one');reused.message.params.args.x=9;
  assert.equal(row([...setup(),...trial('one'),reused]).levels.completed,false);
});

for(const [status,check] of [['skipped','skipped'],['fail','pass'],['pass','skipped'],['incomplete','pass']]) test(`${status}/${check} cannot qualify completion`,()=>{
  const r=row([...setup(),...trial('one'),...trial('two')],status,check);
  assert.equal(r.level,'acting');
});

test('JSON and HTML integrate the same projection, retain skipped and escape evidence',t=>{
  const out=mkdtempSync(join(tmpdir(),'kit-capability-'));t.after(()=>rmSync(out,{recursive:true,force:true}));
  const s=suite([...setup(),...trial('one')]);s.capabilityEvidence[0].source='<script>';
  const report={version:'test',status:'incomplete',suites:[s,{name:'blocks',status:'skipped',reason:'not selected',checks:[]}]};
  writeReports(out,report);
  const json=JSON.parse(readFileSync(join(out,'report.json'))),html=readFileSync(join(out,'report.html'),'utf8');
  assert.deepEqual(json.capabilities,capabilityLevels(report.suites));
  assert.equal(json.suites[1].status,'skipped');assert.equal(json.status,'incomplete');
  assert.match(html,/Capability evidence levels/);assert.match(html,/completed/);assert.match(html,/&lt;script&gt;/);assert.equal(html.includes('<script>'),false);
});
test('dispatch alone and rejected receipt do not demonstrate acting',()=>{
  assert.equal(row([...setup(),request('one')]).level,'connected');
  assert.equal(row([...setup(),request('one'),receipt('one','rejected')]).level,'connected');
});

test('disconnect, replacement, overflow and malformed capture retire completion attribution',()=>{
  for(const boundary of [record('transport',{closed:true}),record('in',appeared)]) {
    assert.equal(row([...setup(),request('one'),receipt('one'),boundary,observation('one')]).levels.completed,false);
  }
  const records=[...setup(),...trial('one'),...trial('two')];
  const text=records.map(r=>JSON.stringify(r)).join('\n');
  for(const suffix of ['\n{broken', '\nnull', '\n42', '\n[]', '\n'+JSON.stringify({direction:'trace',message:{type:'trace_overflow'}})]) {
    const s=suite([]);s.capabilityEvidence=capabilityEvidence(text+suffix);
    assert.equal(capabilityLevels([s]).find(r=>r.op==='mc.goto').levels.completed,false);
  }
});

test('body.gone retires pending and future requests; malformed observation views cannot complete',()=>{
  const gone=example('event.body.gone.removed');gone.params.body=body;
  for(const records of [
    [...setup(),record('in',gone),...trial('one')],
    [...setup(),request('one'),receipt('one'),record('in',gone),observation('one')],
  ]) assert.equal(row(records).levels.completed,false);
  for(const views of ['server owner',42,{},null]) {
    const obs=observation('one');obs.message.views=views;
    assert.equal(row([...setup(),request('one'),receipt('one'),obs]).levels.completed,false);
  }
});

test('runner carries synthetic trace evidence into actual JSON and HTML output',t=>{
  const dir=mkdtempSync(join(tmpdir(),'kit-capability-run-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const driver=fileURLToPath(new URL('../',import.meta.url));
  cpSync(join(driver,'kit'),join(dir,'kit'),{recursive:true});
  symlinkSync(join(driver,'src'),join(dir,'src'),'dir');
  symlinkSync(join(driver,'node_modules'),join(dir,'node_modules'),'dir');
  mkdirSync(join(dir,'conformance'));
  const records=[...setup(),...trial('one'),...trial('two')];
  writeFileSync(join(dir,'conformance/connection.test.mjs'),`import {test} from 'node:test';import {writeFileSync} from 'node:fs';test('observed',()=>writeFileSync(process.env.CRAFTMAX_KIT_TRACE,${JSON.stringify(records.map(r=>JSON.stringify(r)).join('\n'))}));`);
  writeFileSync(join(dir,'config.json'),'{}');
  const r=spawnSync(process.execPath,[join(dir,'kit/run.mjs'),'--suite','connection','--config',join(dir,'config.json'),'--out',join(dir,'report')],{encoding:'utf8'});
  assert.equal(r.status,0,r.stderr+r.stdout);
  const report=JSON.parse(readFileSync(join(dir,'report/report.json')));
  assert.equal(report.capabilities.find(c=>c.op==='mc.goto').level,'reliable');
  assert.match(readFileSync(join(dir,'report/report.html'),'utf8'),/reliable/);
  assert.ok(report.suites.some(s=>s.status==='skipped'));
});
