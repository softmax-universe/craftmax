import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {measureCorpus} from '../programs/measure.js';
const valid=JSON.stringify({version:1,do:{act:'mc.goto',args:{x:1,y:64,z:1}},until:{blockAt:{x:1,y:64,z:1},is:'minecraft:air'}});
const row=(id,original=valid,repair)=>({id,provenance:{provider:'fixture',model:'authored',size:'small',source:'fixture:test',captured_at:'2026-12-04T00:00:00Z',request_id:`request:${id}`},original,...(repair===undefined?{}:{repair})});
const corpus=rows=>({version:1,kind:'fixture',records:rows});

test('measurement counts cumulative one-repair success against all originals, never fixture model scores',()=>{
 const input=corpus([row('a'),row('b','bad',valid),row('c','bad','still bad'),row('d','bad')]);
 const before=JSON.stringify(input); const result=measureCorpus(input);
 assert.equal(JSON.stringify(input),before);
 assert.equal(result.kind,'fixture');assert.equal(result.is_model_measurement,false);
 assert.equal(result.coverage_complete,false);
 assert.deepEqual(result.groups[0],{provider:'fixture',model:'authored',size:'small',total:4,first_pass:1,repair_attempted:2,repair_success:1,within_one_repair:2,first_pass_percent:25,within_one_repair_percent:50});
 assert.equal(JSON.stringify(result).includes('still bad'),false);
});
test('declared model provenance is reported as unverified and small/mid coverage is required',()=>{
 const data=corpus([row('a'),row('b')]); data.kind='recorded-model';
 data.records[0].provenance={...data.records[0].provenance,provider:'owner-recorded',model:'recorded-small'};
 data.records[1].provenance={...data.records[1].provenance,provider:'owner-recorded',model:'recorded-mid',size:'mid'};
 const out=measureCorpus(data);assert.equal(out.is_model_measurement,true);assert.equal(out.coverage_complete,true);
 assert.equal(out.provenance_verification,'declared-only; source authenticity requires owner review');
 assert.equal(measureCorpus({...data,records:[data.records[0]]}).coverage_complete,false);
});
test('reject malformed corpus/provenance, duplicate originals, unsupported versions and unknown fields',()=>{
 const bad=[null,{},corpus([]),{...corpus([row('a')]),version:2},{...corpus([row('a')]),kind:'live'},
 corpus([row('a'),row('a')]),corpus([{...row('a'),original:{}}]),corpus([{...row('a'),repair:null}]),
 corpus([{...row('a'),provenance:{...row('a').provenance,size:'large'}}]),
 corpus([{...row('a'),provenance:{...row('a').provenance,captured_at:'not a date'}}]),
 corpus([{...row('a'),provenance:{...row('a').provenance,source:''}}]),
 corpus([{...row('a'),provenance:{...row('a').provenance,secret:'no'}}]),
 corpus([{...row('a'),extra:true}]),corpus([row('a',valid,valid)]),
 corpus([row('a'),{...row('b'),provenance:{...row('b').provenance,request_id:'request:a'}}])];
 for(const input of bad) assert.throws(()=>measureCorpus(input));
});
test('structural parser validity is not claim/kit/world correctness; unsafe-shaped and code replies fail parse',()=>{
 const out=measureCorpus(corpus([row('a',valid),row('b','goto(Owner)'),row('c',JSON.stringify({done:true})),row('d',' '.repeat(32769))]));
 assert.equal(out.groups[0].first_pass,1);assert.match(out.scope,/not intent, kit, safety or world-execution accuracy/);
});
test('CLI executes offline, reports fixture label and fails closed without leaking malformed source',async()=>{
 const dir=await mkdtemp(join(process.env.TMPDIR??tmpdir(),'arc-measure-'));
 const run=file=>spawnSync(process.execPath,[new URL('../programs/measure.js',import.meta.url).pathname,file],{encoding:'utf8',timeout:5000});
 try {
  const file=join(dir,'corpus.json');await writeFile(file,JSON.stringify(corpus([row('a')])));
  let out=run(file);assert.equal(out.status,0,out.stderr);assert.equal(JSON.parse(out.stdout).is_model_measurement,false);
  await writeFile(file,'SENSITIVE INVALID CORPUS');out=run(file);assert.equal(out.status,1);assert.equal(out.stdout,'');assert.equal(out.stderr.includes('SENSITIVE'),false);
  out=run(join(dir,'absent'));assert.equal(out.status,1);assert.equal(out.stdout,'');
  out=run(dir);assert.equal(out.status,1);assert.equal(out.stdout,'');
  await writeFile(file,' '.repeat(16*1024*1024+1));out=run(file);assert.equal(out.status,1);assert.equal(out.stdout,'');
  const fifo=join(dir,'fifo');assert.equal(spawnSync('mkfifo',[fifo],{encoding:'utf8'}).status,0);
  out=run(fifo);assert.equal(out.error,undefined);assert.equal(out.status,1);assert.equal(out.stdout,'');
  assert.equal(out.stderr,'Cannot measure corpus: expected a valid, bounded corpus JSON file.\n');
 } finally {await rm(dir,{recursive:true,force:true});}
});
