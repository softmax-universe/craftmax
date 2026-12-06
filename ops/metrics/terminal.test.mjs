import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {Metrics,observeStep} from './metrics.mjs';
import {initialSmallJobsMemory,smallJobsStep} from '../../minds/core/small-jobs.js';

test('completed come followed by idle-follow preemption retains its first terminal outcome',()=>{
 const metrics=new Metrics({servers:['fixture']}),scope=metrics.scope('fixture','allay'),step=observeStep(smallJobsStep,scope);
 let memory=initialSmallJobsMemory('h_one',{owner:'p_owner1',ops:['mc.goto','mc.follow','mc.stop','mc.reply'],deadline_s_max:60,claim:[]});
 const feed=(kind,payload,correlation_id)=>{const out=step({kind,body:'h_one',payload,correlation_id},JSON.parse(JSON.stringify(memory)));memory=out.memory;return out;};
 feed('mc.state',{owner:{online:true}});
 const first=feed('job.start',{id:'come',kind:'come',params:{}});
 const initialStop=first.actions.find(a=>a.kind==='mc.stop');
 const come=feed('mc.result',{status:'done',code:'stopped',evidence:{}},initialStop.correlation_id).actions.find(a=>a.kind==='mc.goto');
 feed('mc.result',{status:'done',code:'arrived',evidence:{pos:{x:0,y:78,z:0}}},come.correlation_id);
 assert.equal(memory.job.status,'done');assert.equal(memory.pending.action.kind,'mc.follow');
 const stop=feed('job.start',{id:'wait',kind:'wait',params:{}}).actions.find(a=>a.kind==='mc.stop');
 const ignored=step({kind:'body.gone',body:'h_other',payload:{}},memory);memory=ignored.memory;
 feed('mc.result',{status:'done',code:'stopped',evidence:{}},stop.correlation_id);
 assert.match(metrics.text(),/jobs_total\{kind="allay",outcome="done",server="fixture"\} 2\n/);
 assert.match(metrics.text(),/jobs_total\{kind="allay",outcome="stopped",server="fixture"\} 0\n/);
 assert.match(metrics.text(),/jobs_total\{kind="allay",outcome="cancelled",server="fixture"\} 0\n/);
});

test('bounded first-terminal custody fails telemetry without changing reducer output',()=>{
 const metrics=new Metrics({servers:['fixture']}),scope=metrics.scope('fixture','allay');
 const reducer=(_event,memory)=>({actions:[],memory:{...memory,job:{id:'one',status:'done'}}});
 const wrapped=observeStep(reducer,scope,{maxBodies:1});
 const first={body:'h_one',job:null},second={body:'h_two',job:null};
 assert.deepEqual(wrapped({},first),reducer({},first));
 assert.deepEqual(wrapped({},second),reducer({},second));
 assert.throws(()=>metrics.text(),/observation failed/);
});

for(const state of ['missing-time','complete','outage'])test(`escalation rate preserves fleet population: ${state}`,async t=>{
 const dir=await mkdtemp(join(tmpdir(),'metrics-escalation-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const dash=JSON.parse(await readFile(new URL('./dashboard.json',import.meta.url)));
 const expr=dash.panels.find(p=>p.title==="Helpers don't get stuck").targets[0].expr;
 const s=(name,server,values)=>({series:`craftmax_${name}{server="${server}",kind="allay"}`,values});
 const inputs=[s('scope_info','a','1+0x20'),s('scope_info','b','1+0x20'),s('escalations_total','a','0+0x20'),s('escalations_total','b','0+1x20'),s('helper_seconds_total','a','0+15x20'),{series:'up{job="craftmax",instance="a"}',values:'1+0x20'},{series:'up{job="craftmax",instance="b"}',values:state==='outage'?'0+0x20':'1+0x20'}];
 if(state!=='missing-time')inputs.push(s('helper_seconds_total','b','0+15x20'));
 const file=join(dir,'test.json');await writeFile(file,JSON.stringify({fuzzy_compare:true,tests:[{interval:'15s',input_series:inputs,promql_expr_test:[{expr,eval_time:'5m',exp_samples:state==='complete'?[{labels:'{}',value:120}]:[]}]}]}));
 assert.match(execFileSync(new URL('./promtool.sh',import.meta.url).pathname,['test','rules',file],{encoding:'utf8'}),/SUCCESS/);
});
 test('unsupported accepted give contributes a non-success terminal outcome',()=>{
 const metrics=new Metrics({servers:['fixture']}),scope=metrics.scope('fixture','allay'),step=observeStep(smallJobsStep,scope);
 let memory=initialSmallJobsMemory('h_one',{owner:'p_owner1',ops:['mc.goto','mc.stop','mc.reply'],deadline_s_max:60,claim:[]});
 const feed=(kind,payload)=>{const out=step({kind,body:'h_one',payload},memory);memory=out.memory;};
 feed('mc.state',{owner:{online:true}});
 feed('job.start',{id:'wait',kind:'wait',params:{}});
 feed('job.start',{id:'give',kind:'give',params:{item:'minecraft:dirt',count:1}});
 assert.equal(memory.job.status,'unsupported');
 assert.match(metrics.text(),/jobs_total\{kind="allay",outcome="done",server="fixture"\} 1\n/);
 assert.match(metrics.text(),/jobs_total\{kind="allay",outcome="unsupported",server="fixture"\} 1\n/);
 });