// Actual Paper native-stuck -> private product reducer qualification only.
// Not attack injection, full237 composition, or MIN03 readiness.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {productFixture} from './product-fixture.mjs';
import {withTeamHost} from './product-team-control.mjs';
import {until,sleep} from '../../driver/conformance/fixture.mjs';
import {validateMessage} from '../../driver/src/schema.mjs';
const rows=file=>fs.readFileSync(file,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
export async function collectPaperStuck({dataClass='minor',signal=AbortSignal.timeout(1800000)}={}){
 assert.ok(['minor','adult'].includes(dataClass));
 signal.throwIfAborted();
 const cleanup=[];
 try{
  // Walking navigation retains the clock-based stuck event; exhausted flights end with no_path.
  const f=await productFixture({after:fn=>cleanup.push(fn)},{dataClass,kind:'golem',signal});
  let host;
  return await withTeamHost({close(){host?.close();if(signal.aborted)f.session.close();}},signal,async()=>{
  const pos=f.e.position,x=Math.floor(pos.x),y=Math.floor(pos.y),z=Math.floor(pos.z);
  await f.r.run(`fill ${x-1} ${y-1} ${z-1} ${x+1} ${y+2} ${z+1} glass hollow`);
  signal.throwIfAborted();
  await until(()=>f.o.blockAt(x+1,y,z)==='glass');
  signal.throwIfAborted();
  assert.match(await f.r.run(`execute if block ${x+1} ${y} ${z} glass`),/Test passed/);
  const auditFile=path.join(process.env.CRAFTMAX_STATE,'paper/plugins/CraftmaxAdapter/actions.jsonl');
  const offset=rows(auditFile).length;
  const replans=[];
  signal.throwIfAborted();
  host=await f.session.createMindHost(f.body,{replan:request=>{
   replans.push(structuredClone(request));return {plan:[]};
  }});
  signal.throwIfAborted();
  const start=Date.now();
  const pending=host.start({id:'actual-native-stuck',kind:'move-block',params:{
   from:{x:16,y,z},to:{x:18,y,z},block:'minecraft:dirt'}});
  // Read an actual native notification; never call host.nativeStuck/receive.
  const {cursor:stuckCursor,...stuck}=await f.c.next(m=>m.method==='mc.stuck'&&m.params.body===f.body);
  const checked=validateMessage('to_runtime',stuck);
  assert.equal(checked.ok,true,JSON.stringify({stuck,errors:checked.errors}));
  assert.ok(Date.now()-start>=2900,'real no-progress interval');
  const result=await pending;
  assert.equal(result.status,'needs-help');
  assert.equal(replans.length,1,'one scripted semantic replan, no live inference');
  const diagnostics=host.diagnostics();
  assert.equal(diagnostics.failures.length,1);assert.equal(diagnostics.replan_attempts,1);
  const failure=diagnostics.failures[0];
  assert.equal(failure.reason.kind,'mc.stuck');
  assert.deepEqual(failure.reason.payload,stuck.params.data);
  assert.notEqual(failure.action.correlation_id,stuck.params.data.task,'logical and wire task remain distinct');
  await until(()=>rows(auditFile).slice(offset).some(r=>r.op==='mc.reply'));
  await sleep(300);
  const audit=rows(auditFile).slice(offset);
  const gotos=audit.filter(r=>r.op==='mc.goto'),stops=audit.filter(r=>r.op==='mc.stop');
  assert.equal(gotos.length,1);assert.equal(gotos[0].id,stuck.params.data.task);
  assert.equal(stops.length,1);assert.equal(stops[0].result.evidence.cancelled,gotos[0].id);
  assert.equal(gotos[0].result.status,'cancelled');assert.equal(gotos[0].result.code,'stopped');
  assert.equal(audit.filter(r=>r.op==='mc.reply').length,1);
  assert.ok(audit.every(r=>['mc.goto','mc.stop','mc.reply'].includes(r.op)),'no dig/place or hidden physical continuation');
  assert.deepEqual(f.c.violations,[]);
  const shown=audit.find(r=>r.op==='mc.reply').result.evidence.shown;
  assert.equal(shown,'I cannot safely move that block. Please choose a clear route or placement.');
  assert.ok(f.e.position.x>x&&f.e.position.x<x+1&&f.e.position.z>z&&f.e.position.z<z+1,'owner sees body inside enclosure');
  return {scope:'actual Paper native stuck + direct private reducer/scripted replan only; NOT attack/no-contact/full237/D2 readiness',
   paper:true,ready:false,dataClass,body:f.body,stuck,result,diagnostics,replans,audit,shown,modelCalls:0};
  });
 }finally{
  const errors=[];for(const close of cleanup.reverse())try{await close();}catch(e){errors.push(e);}
  if(errors.length)throw new AggregateError(errors,'stuck qualification cleanup failed');
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await collectPaperStuck({dataClass:process.argv[2]??'minor'})));}
 catch(error){console.error(error.stack);process.exitCode=1;}
}