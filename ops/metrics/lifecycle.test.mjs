import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {Metrics,observeConnector,observeStep} from './metrics.mjs';
import {Connector} from '../../connector/index.mjs';
import {endpoint,until,bodyId} from '../../connector/test/endpoint.mjs';
import {initialSmallJobsMemory,smallJobsStep} from '../../minds/core/small-jobs.js';

test('work rate is unknown beyond a failed configured target reporting window',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'metrics-outage-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const dashboard=JSON.parse(await readFile(new URL('./dashboard.json',import.meta.url)));
  const expr=dashboard.panels.find(p=>p.title==='Work rate').targets[0].expr;
  const series=(name,server,values)=>({series:`craftmax_${name}{server="${server}",kind="allay"${name==='scope_info'?'':',mode="required"'}${name==='blocks_total'?',operation="placed"':''}}`,values});
  const inputs=[series('scope_info','a','1+0x30'),series('scope_info','b','1+0x4 stale'),...['blocks_total','work_helper_seconds_total'].flatMap(name=>[series(name,'a','0+15x30'),series(name,'b','0+15x4 stale')]),{series:'up{job="craftmax",instance="a"}',values:'1+0x30'},{series:'up{job="craftmax",instance="b"}',values:'1+0x4 0+0x25'}];
  const file=join(dir,'test.json');await writeFile(file,JSON.stringify({tests:[{interval:'15s',input_series:inputs,promql_expr_test:[{expr,eval_time:'6m15s',exp_samples:[]}]}]}));
  assert.match(execFileSync(new URL('./promtool.sh',import.meta.url).pathname,['test','rules',file],{encoding:'utf8'}),/SUCCESS/);
});

for(const up of [true,false])test(`removed endpoint has no stale connection gauge after refresh: up=${up}`,async t=>{
  const e=await endpoint(t),c=new Connector({servers:[e.config],minIntervalMs:1});
  const metrics=new Metrics({servers:['fixture']}),scope=metrics.scope('fixture','unknown');
  const observed=observeConnector(c,()=>scope,{localScope:scope});t.after(()=>{observed.close();c.stop();});
  c.start();await until(()=>c.routes.size===1);if(!up)c.stop();observed.refresh();
  assert.match(metrics.text(),new RegExp('connection_up\\{kind="unknown",server="fixture"\\} '+(up?1:0)+'\\n'));
  c.reconcileServers([]);await until(()=>c.health().length===0);observed.refresh();
  assert.doesNotMatch(metrics.text(),/^craftmax_connection_up\{/m);
});

for(const queued of [false,true])test(`real small-job replacement counts old and queued dispositions once: queued=${queued}`,()=>{
  const metrics=new Metrics({servers:['fixture']}),scope=metrics.scope('fixture','allay'),step=observeStep(smallJobsStep,scope);
  let memory=initialSmallJobsMemory(bodyId(1),{owner:'p_owner1',ops:['mc.goto','mc.stop','mc.reply'],deadline_s_max:60,claim:[]});
  const feed=(kind,payload,correlation_id)=>{const out=step({kind,body:bodyId(1),payload,correlation_id},memory);memory=out.memory;return out;};
  feed('mc.state',{owner:{online:true}});
  feed('job.start',{id:'come',kind:'come',params:{}});
  const replacement=feed('job.start',{id:'wait',kind:'wait',params:{}}),stop=replacement.actions.find(a=>a.kind==='mc.stop');assert.ok(stop);
  if(queued)feed('job.start',{id:'latest-wait',kind:'wait',params:{}});
  feed('mc.result',{status:'done',code:'stopped',evidence:{}},stop.correlation_id);
  feed('mc.result',{status:'done',code:'stopped',evidence:{}},stop.correlation_id);
  assert.equal(memory.job.id,queued?'latest-wait':'wait');assert.equal(memory.job.status,'done');
  assert.match(metrics.text(),/jobs_total\{kind="allay",outcome="done",server="fixture"\} 1\n/);
  assert.match(metrics.text(),/jobs_total\{kind="allay",outcome="stopped",server="fixture"\} 1\n/);
  assert.match(metrics.text(),new RegExp('jobs_total\\{kind="allay",outcome="cancelled",server="fixture"\\} '+(queued?1:0)+'\\n'));
});
