import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {trace as sdkTrace} from '../../sdk/js/src/trace.mjs';
import {trace as kitTrace} from '../kit/trace.mjs';

const CAP=4*1024*1024;
function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bounded-trace-'));
  const file=path.join(dir,'wire.jsonl'),old=process.env.CRAFTMAX_KIT_TRACE;
  process.env.CRAFTMAX_KIT_TRACE=file;
  t.after(()=>{
    if(old===undefined)delete process.env.CRAFTMAX_KIT_TRACE;else process.env.CRAFTMAX_KIT_TRACE=old;
    fs.rmSync(dir,{recursive:true,force:true});
  });
  return file;
}
const rows=file=>fs.readFileSync(file,'utf8').trim().split('\n').map(JSON.parse);
for(const [name,trace] of [['SDK',sdkTrace],['kit',kitTrace]]){
  test(`${name}: large records remain complete JSONL and redact secrets`,t=>{
    const file=fixture(t),secret='credential-"\\雪';
    const textValue='x'.repeat(70000)+'界🙂'.repeat(14000);
    const message={id:'large',result:{text:textValue+secret,token:secret}};
    trace('in',JSON.stringify(message),[secret]);
    trace('in','malformed '+secret+'界'.repeat(70000),[secret]);
    trace('out',{id:'next'});
    const records=rows(file),text=fs.readFileSync(file,'utf8');
    assert.equal(records.length,3);
    assert.deepEqual(records[0].message,{id:'large',result:{text:textValue+'[REDACTED]',token:'[REDACTED]'}});
    assert.equal(records[1].message,'malformed [REDACTED]'+'界'.repeat(70000));
    assert.equal(records[2].message.id,'next');
    assert.equal(text.includes(secret),false);
    assert.equal(text.includes(JSON.stringify(secret).slice(1,-1)),false);
    assert.ok(fs.statSync(file).size<CAP);
  });
  test(`${name}: UTF-8 file budget ends with explicit incomplete evidence, not a sliced row`,t=>{
    const file=fixture(t),message={id:'multibyte',result:'界🙂'.repeat(14000)};
    for(let i=0;i<50;i++)trace('in',message);
    const records=rows(file),last=records.at(-1);
    assert.equal(fs.statSync(file).size,CAP);
    assert.equal(last.direction,'trace');
    assert.equal(last.message.type,'trace_overflow');
    assert.equal(last.message.incomplete,true);
    assert.equal(last.message.limitBytes,CAP);
    assert.ok(records.length>1);
    for(const record of records.slice(0,-1))assert.deepEqual(record.message,message);
    const before=fs.readFileSync(file);
    trace('in',{id:'after-overflow'});
    assert.deepEqual(fs.readFileSync(file),before);
  });
  test(`${name}: a single oversized frame is replaced by an incomplete marker without leaking payload`,t=>{
    const file=fixture(t);
    trace('in',{secret:'never-log-this',text:'🙂'.repeat(CAP/4)});
    const records=rows(file);
    assert.equal(fs.statSync(file).size,CAP);
    assert.equal(records.length,1);
    assert.equal(records[0].message.incomplete,true);
    assert.equal(fs.readFileSync(file,'utf8').includes('never-log-this'),false);
  });
}
