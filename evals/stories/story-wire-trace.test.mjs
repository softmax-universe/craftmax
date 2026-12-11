import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {trace} from '../../sdk/js/src/trace.mjs';
import {readStoryWireTrace,rotateStoryWireTrace} from './story-wire-trace.mjs';
function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'story-trace-test-')),file=path.join(dir,'wire.jsonl'),old=process.env.CRAFTMAX_KIT_TRACE;
 process.env.CRAFTMAX_KIT_TRACE=file;
 t.after(()=>{if(old===undefined)delete process.env.CRAFTMAX_KIT_TRACE;else process.env.CRAFTMAX_KIT_TRACE=old;fs.rmSync(dir,{recursive:true,force:true});});return file;
}
const state={jsonrpc:'2.0',method:'mc.state',params:{body:'test',data:{scan:'x'.repeat(30000)}}};
test('SDK cap marks incomplete evidence instead of partially recording a request',t=>{
 const file=fixture(t);
 // A request that cannot fit is replaced with an explicit overflow marker;
 // its receipt is subsequently dropped from diagnostics, not the runtime.
 while(!fs.existsSync(file)||fs.statSync(file).size<4*1024*1024-40000)trace('in',state);
 assert.ok(fs.statSync(file).size<4*1024*1024);
 trace('out',{id:'last-action',method:'mc.query',params:{padding:'x'.repeat(45000)}});
 trace('in',{id:'last-action',result:{status:'done'}});
 const rows=readStoryWireTrace(file);
 assert.equal(rows.filter(r=>r.direction==='out'&&r.message.id==='last-action').length,0);
 assert.equal(rows.filter(r=>r.direction==='in'&&r.message.id==='last-action').length,0);
 assert.equal(rows.at(-1).message.type,'trace_overflow');
 assert.equal(rows.at(-1).message.incomplete,true);
 assert.equal(fs.statSync(file).size,4*1024*1024);
});
test('rotation retains every actual SDK frame beyond 4 MiB across serial runtimes',t=>{
 const file=fixture(t);let count=0;
 for(let runtime=0;runtime<3;runtime++){
  const rotation=rotateStoryWireTrace(file);t.after(()=>rotation.close());
  for(let i=0;i<80;i++){
   trace('in',{...state,id:`state-${count++}`});rotation.poll();
  }
  trace('out',{id:`action-${runtime}`,method:'mc.place',params:{}});
  trace('in',{id:`action-${runtime}`,result:{status:'done',code:'placed'}});
  rotation.close();
 }
 const rows=readStoryWireTrace(file);
 assert.equal(rows.length,count+6);
 assert.equal(new Set(rows.filter(r=>r.message.method==='mc.state').map(r=>r.message.id)).size,count);
 for(let i=0;i<3;i++)assert.equal(rows.filter(r=>r.direction==='in'&&r.message.id===`action-${i}`).length,1);
 assert.ok(fs.readdirSync(path.dirname(file)).filter(n=>n.includes('.part-')).length>0);
});
test('missed rotation fails closed instead of scoring an incomplete journal',t=>{
 const file=fixture(t),rotation=rotateStoryWireTrace(file);
 while(!fs.existsSync(file)||fs.statSync(file).size<4*1024*1024)trace('in',state);
 assert.throws(()=>rotation.close(),/SDK cap; evidence is incomplete/);
});
