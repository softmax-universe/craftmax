import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,readdirSync,statSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {writeReports} from '../kit/reports.mjs';
const report={version:'test',status:'incomplete',suites:[{name:'connection',status:'pass',checks:[{name:'completed',status:'pass'}]}]};
for(const publicOutput of [false,true])test(`atomic checkpoints retain ${publicOutput?'host-readable':'private'} permissions`,t=>{
  const out=mkdtempSync(join(tmpdir(),'kit-atomic-'));t.after(()=>rmSync(out,{recursive:true,force:true}));
  writeReports(out,report,{publicOutput});
  for(const name of ['report.json','report.html','junit.xml'])assert.equal(statSync(join(out,name)).mode&0o777,publicOutput?0o644:0o600);
  assert.equal(JSON.parse(readFileSync(join(out,'report.json'))).status,'incomplete');
  assert.deepEqual(readdirSync(out).sort(),['junit.xml','report.html','report.json']);
  // A failed next JSON publication must not truncate the last valid checkpoint.
  mkdirSync(join(out,'report.json.tmp'));
  assert.throws(()=>writeReports(out,{...report,status:'pass'},{publicOutput}));
  assert.equal(JSON.parse(readFileSync(join(out,'report.json'))).status,'incomplete');
});
