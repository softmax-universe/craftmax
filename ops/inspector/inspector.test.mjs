import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,readFileSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {roofFixture} from './fixture.mjs';
import {buildInspector,snapshot,renderInspector,main} from '../inspector.mjs';
import {readNDJSON} from '../timeline.mjs';
import {planData,validatePlans} from './plan.mjs';
import {hash} from '../timeline/journal.mjs';
import {WireLog} from '../../connector/wire-log.mjs';
import {recordPlan} from './plan.mjs';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
function fixture(t,opts){const dir=mkdtempSync(join(tmpdir(),'inspector-test-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const path=join(dir,'wire.jsonl'),f=roofFixture(path,opts);return {...f,dir,path,rows:readNDJSON(path)};}
test('wire fixture 200 cells: pending at decision, 200 matching receipts at end, no future leakage',t=>{
 const f=fixture(t),v=buildInspector(f.rows,[f.plan],{body:f.body});
 assert.equal(snapshot(v,0).cells.length,0);assert.equal(snapshot(v,1).pending,200);
 assert.equal(snapshot(v,2).done,0);assert.equal(snapshot(v,3).done,1);
 assert.equal(snapshot(v).done,200);assert.equal(snapshot(v).failed,0);
 assert.equal(snapshot(v).trail.length,1);
 assert.equal(f.rows[1].payload.data.sha256,f.plan.plan_sha256);
 assert.deepEqual(Object.keys(f.rows[1].payload.data),['sha256']);
});
test('old wire logs render trail only and never invent a plan',t=>{
 const f=fixture(t),v=buildInspector(f.rows,[],{body:f.body});
 assert.equal(snapshot(v).cells.length,0);assert.equal(snapshot(v).trail.length,1);
 assert.match(renderInspector(v),/no plan recorded/);
});
test('failure is not done, digest and foreign helper/session joins fail closed',t=>{
 const f=fixture(t,{count:2,failure:true});
 assert.equal(snapshot(buildInspector(f.rows,[f.plan],{body:f.body})).done,1);
 assert.equal(snapshot(buildInspector(f.rows,[f.plan],{body:f.body})).failed,1);
 for(const patch of [{body:'h_foreign'},{session:'foreign'},{cause_seq:1},{plan_sha256:'0'.repeat(64)},{cells:[{x:1,y:2,z:3,block:'minecraft:dirt'}]}])
  assert.throws(()=>validatePlans([{...f.plan,...patch}],f.rows));
 assert.throws(()=>validatePlans([f.plan,f.plan],f.rows));
 assert.throws(()=>buildInspector(f.rows,[f.plan],{body:f.body,job:'missing'}));
});
test('no success for missing, duplicate, uncaused, credential-redacted or wrong-code receipts',t=>{
 const f=fixture(t,{count:1});
 for(const change of [r=>r.pop(),r=>{r[3].payload.cause_seq=null;},r=>{r[3].payload.credential_redacted=true;},r=>{r[3].payload.message.result.code='stopped';},r=>{r.push({...structuredClone(r[3]),seq:5,logical_time:5});}]){
  const rows=structuredClone(f.rows);change(rows);
  assert.equal(snapshot(buildInspector(rows,[f.plan],{body:f.body})).done,0);
 }
});
test('unrelated decisions and foreign endpoints cannot settle plan cells',t=>{
 const f=fixture(t,{count:1});
 const rows=structuredClone(f.rows);rows[2].payload.cause_seq=1;rows[2].correlation_id=rows[0].correlation_id;
 rows[3].correlation_id=rows[0].correlation_id;
 assert.equal(snapshot(buildInspector(rows,[f.plan],{body:f.body})).done,0);
 const foreign=structuredClone(f.rows);for(const r of foreign.slice(2)){r.server='other';r.payload.cause_seq=null;}
 assert.equal(snapshot(buildInspector(foreign,[f.plan],{body:f.body})).done,0);
});
test('strict bounded plan projection rejects prose, duplicates, unknown fields and nonfinite coordinates',()=>{
 const c={x:0,y:81,z:0,block:'minecraft:stone'},data={job_id:hash('job'),cells:[c]};
 assert.deepEqual(planData(data),data);
 for(const bad of [{...data,text:'secret'},{...data,cells:[c,c]},{...data,cells:[{...c,x:NaN}]},{...data,cells:[{...c,x:.5}]},{...data,cells:[{...c,text:'secret'}]},{...data,cells:[{...c,block:'<script>'}]},{...data,cells:Array(4097).fill(c)}])assert.throws(()=>planData(bad));
});
test('coercible non-string blocks fail even with internally matching plan digests',t=>{
 const f=fixture(t,{count:1});
 for(const block of [['minecraft:stone'],[['minecraft:stone']],{name:'minecraft:stone'}]){
  const cells=[{x:0,y:81,z:0,block}],plan={...f.plan,cells},rows=structuredClone(f.rows);
  plan.plan_sha256=hash({job_id:plan.job_id,cells});rows[1].payload.data.sha256=plan.plan_sha256;
  assert.throws(()=>planData({job_id:plan.job_id,cells}),/invalid spatial cell/);
  assert.throws(()=>buildInspector(rows,[plan],{body:f.body}),/invalid spatial cell/);
 }
});
test('actual root-correlated duplicate success/failure/protocol errors invalidate done',t=>{
 for(const outcome of [{result:{status:'done',code:'placed'}},{result:{status:'failed',code:'stuck'}},{error:{code:-32603,message:'private protocol detail'}}]){
  const dir=mkdtempSync(join(tmpdir(),'inspector-root-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const path=join(dir,'wire.jsonl'),log=new WireLog(path),body='h_root';
  const wire=(direction,message,context)=>log.wire({server:'fixture',generation:1,direction,message},context);
  try{
   const trigger=wire('to_runtime',{jsonrpc:'2.0',method:'mc.state',params:{body}});
   const cells=[{x:1,y:81,z:1,block:'minecraft:stone'}],plan=recordPlan(log,trigger,{job_id:'root',cells});
   const request=wire('to_adapter',{jsonrpc:'2.0',id:`action-${randomUUID()}`,method:'mc.place',params:{body,args:cells[0]}},plan.trace);
   wire('to_runtime',{jsonrpc:'2.0',id:request.wire_id,result:{status:'done',code:'placed'}},request);
   // Same path as Connector after it deletes pending context. No generated
   // records are edited to create this negative control.
   wire('to_runtime',{jsonrpc:'2.0',id:request.wire_id,...outcome});
   log.close();const rows=readNDJSON(path);
   assert.equal(rows.at(-1).body,null);assert.equal(rows.at(-1).payload.cause_seq,null);
   assert.equal(snapshot(buildInspector(rows,[plan.record],{body})).done,0);
  }finally{log.close();}
 }
});
test('mine-to-air uses shared done/broken, not an invented dig code',t=>{
 const f=fixture(t,{count:1}),rows=structuredClone(f.rows);
 const cells=[{x:0,y:81,z:0,block:'minecraft:air'}],plan={...f.plan,cells};
 plan.plan_sha256=hash({job_id:plan.job_id,cells});rows[1].payload.data.sha256=plan.plan_sha256;
 rows[2].payload.message.method='mc.dig';rows[2].payload.message.params.args={x:0,y:81,z:0,expectedBlock:'minecraft:stone'};
 rows[3].payload.message.result.code='broken';
 assert.equal(snapshot(buildInspector(rows,[plan],{body:f.body})).done,1);
 rows[3].payload.message.result.code='dug';
 assert.equal(snapshot(buildInspector(rows,[plan],{body:f.body})).done,0);
});
test('new plan cuts off old receipts; job selection never resurrects it',t=>{
 const dir=mkdtempSync(join(tmpdir(),'inspector-jobs-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const path=join(dir,'wire.jsonl'),log=new WireLog(path),body='h_jobs';
 const wire=(direction,message,context)=>log.wire({server:'fixture',generation:1,direction,message},context);
 try{
  const trigger=wire('to_runtime',{jsonrpc:'2.0',method:'mc.state',params:{body}});
  const cells=[{x:1,y:81,z:1,block:'minecraft:stone'}];
  const first=recordPlan(log,trigger,{job_id:'first',cells});
  const request=wire('to_adapter',{jsonrpc:'2.0',id:`action-${randomUUID()}`,method:'mc.place',params:{body,args:cells[0]}},first.trace);
  const next=recordPlan(log,trigger,{job_id:'next',cells});
  wire('to_runtime',{jsonrpc:'2.0',id:request.wire_id,result:{status:'done',code:'placed'}},request);
  log.close();const rows=readNDJSON(path),plans=[first.record,next.record];
  assert.equal(snapshot(buildInspector(rows,plans,{body})).done,0);
  assert.equal(snapshot(buildInspector(rows,plans,{body,job:first.record.job_id})).cells.length,0);
  assert.equal(snapshot(buildInspector(rows,plans,{body}),2).pending,1);
 }finally{log.close();}
});
test('safe private output and exact CLI path, exclusive files, no player/entity coordinates or prose',t=>{
 const f=fixture(t,{count:2});const plans=join(f.dir,'plans.jsonl'),out=join(f.dir,'page.html');
 writeFileSync(plans,JSON.stringify(f.plan)+'\n');
 const cli=spawnSync(process.execPath,[fileURLToPath(new URL('../inspector.mjs',import.meta.url)),f.path,'--body',f.body,'--plans',plans,'--out',out],{encoding:'utf8'});
 assert.equal(cli.status,0,cli.stderr);assert.match(cli.stdout,/2 planned \/ 2 done \/ 0 pending \/ 0 failed/);
 assert.equal(statSync(out).mode&0o777,0o600);
 const html=readFileSync(out,'utf8');
 // Fractional sentinels cannot collide with random hexadecimal fingerprints.
 for(const raw of ['12345.125','6789.375',f.body,'roof-fixture','fixture</script>'])assert.ok(!html.includes(raw),raw);
 assert.match(html,/script-src 'sha256-/);assert.doesNotMatch(html,/<script src=|fetch\(|WebSocket\(/);
 assert.throws(()=>main([f.path,'--body',f.body,'--out',out]));
});
