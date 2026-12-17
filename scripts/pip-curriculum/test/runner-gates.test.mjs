import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {run} from '../runner.mjs';
test('runner enforces observed latency and spin gates, retains failed metrics and cancels admitted work',async t=>{
 for(const mode of ['pass','recall','missing-action','slow','spin','zombie']) {
  const output=await mkdtemp(join(tmpdir(),'pip-gates-'));t.after(()=>rm(output,{recursive:true,force:true}));
  let submitted=false,stops=0;
  const rows=[];
  const deck={get:async()=>({entries:rows}),overview:async()=>({server_session:'s',state:{body:'pip'},status:{connected:true,busy:false},chat:submitted?[{id:'r',role:'cogent'}]:[]}),post:async path=>{
   if(path==='/api/command'){stops++;return {ok:true,result:{guest:{committed:{journal:{status:'committed'}}},stop:{result:{status:'done',code:'stopped'}}}};}
   submitted=true;
   if(mode==='slow')await new Promise(r=>setTimeout(r,15));
   if(!['missing-action','recall'].includes(mode)) for(let i=0;i<(mode==='spin'?4:1);i++) rows.push({seq:i+1,kind:'action',phase:'dispatch-attempt',body:'pip',id:'q'+i,op:'mc.query',args:{what:'blocks'}});
   if(mode==='zombie') rows.push({seq:2,kind:'action',phase:'result',body:'pip',id:'q0',op:'mc.query',status:'cancelled'},{seq:3,kind:'action',phase:'dispatch-attempt',body:'pip',id:'q0',op:'mc.query'});
   return {accepted:true};
  }};
  const report=await run({episode:mode==='recall'?'recent-recall':'dance',output,timeoutMs:500},{ownedFixture:true,deck,player:{},latencyBudget:mode==='slow'?{submit_to_first_reply_ms:1}:undefined});
  assert.equal(report.status,['pass','recall'].includes(mode)?'completed':'failed',mode);
  assert.equal(stops,1);
  const events=(await readFile(report.events,'utf8')).trim().split('\n').map(JSON.parse);
  const gate=events.find(e=>e.type==='episode_gates');assert.equal(gate.passed,['pass','recall'].includes(mode),mode);
  assert.ok(Object.hasOwn(report.results[0],'latency'));
  // Failed live gates must keep the measurements and defects (never gates:null).
  if(mode==='slow'||mode==='spin'||mode==='missing-action'||mode==='zombie'){const g=report.results[0].gates;assert.ok(g&&g.passed===false&&g.defects.length>0,mode);assert.match(report.results[0].reason,/Live gates failed/);}
  else assert.equal(report.results[0].gates.passed,true);
 }
});
