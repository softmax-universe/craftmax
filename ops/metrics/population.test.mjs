// Population regressions evaluated by the pinned Prometheus engine, not JS predicates.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {Metrics} from './metrics.mjs';
import {rules} from './rules.mjs';
const tool=new URL('./promtool.sh',import.meta.url).pathname;
const checkedRules=new URL('./alerts.yml',import.meta.url).pathname;
const policy=JSON.parse(await readFile(new URL('./policy.demo.json',import.meta.url)));
const dashboard=JSON.parse(await readFile(new URL('./dashboard.json',import.meta.url)));
const work=dashboard.panels.find(p=>p.title==='Work rate').targets[0].expr;
async function evaluate(t,spec){
  const dir=await mkdtemp(join(tmpdir(),'craftmax-population-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const file=join(dir,'test.json');
  const input_series=[{series:'up{job="craftmax",instance="fixture"}',values:'1+0x44'},...spec.input_series];
  await writeFile(file,JSON.stringify({rule_files:[checkedRules],evaluation_interval:'15s',tests:[{interval:'15s',...spec,input_series}]}));
  try {execFileSync(tool,['test','rules',file],{encoding:'utf8',stdio:['pipe','pipe','pipe']});}
  catch(e){assert.fail(`${e.stdout??''}\n${e.stderr??''}`);}
}
const counter=(name,server='a',kind='allay',mode='required',values='0+15x44')=>({series:`craftmax_${name}{server="${server}",kind="${kind}",mode="${mode}"${name==='blocks_total'?',operation="placed"':''}}`,values});
const scope=(server='a',kind='allay')=>({series:`craftmax_scope_info{server="${server}",kind="${kind}"}`,values:'1+0x44'});
const pair=(server='a',kind='allay',mode='required',values='0+15x44')=>[counter('blocks_total',server,kind,mode,values),counter('work_helper_seconds_total',server,kind,mode,values)];
const query=(exp_samples,eval_time='5m')=>({expr:work,eval_time,exp_samples});
const rateSample=(mode,value)=>({labels:`{mode="${mode}"}`,value});

test('generated and checked-in rules agree',async()=>{
  assert.deepEqual(JSON.parse(await readFile(checkedRules)),rules(policy));
});
for(const slow of ['villager','owner'])test(`ReplyLatency preserves ${slow} surface under mixed unknown-kind traffic and clears`,async t=>{
  const metrics=new Metrics({servers:['fixture']});const s=metrics.scope('fixture','unknown');
  const frames=[];
  for(let minute=0;minute<=11;minute++){
    if(minute){
      for(let i=0;i<100;i++)s.observe('reply_latency_seconds',0.1,{surface:slow==='villager'?'owner':'villager'});
      s.observe('reply_latency_seconds',minute<=3?5:0.1,{surface:slow});
    }
    frames.push(new Map(metrics.text().split('\n').filter(l=>l.startsWith('craftmax_reply_latency_seconds_bucket')).map(l=>{const i=l.lastIndexOf(' ');return [l.slice(0,i),l.slice(i+1)];})));
  }
  const alert=rules(policy).groups[0].rules.find(r=>r.alert==='CraftmaxReplyLatency');
  await evaluate(t,{interval:'1m',input_series:[...frames[0].keys()].map(series=>({series,values:frames.map(f=>f.get(series)).join(' ')})),alert_rule_test:[
    {eval_time:'0m',alertname:alert.alert,exp_alerts:[]},
    {eval_time:'3m',alertname:alert.alert,exp_alerts:[{exp_labels:{server:'fixture',kind:'unknown',surface:slow,severity:'warning'},exp_annotations:alert.annotations}]},
    {eval_time:'11m',alertname:alert.alert,exp_alerts:[]}
  ]});
});
for(const missing of ['blocks_total','work_helper_seconds_total'])test(`work rate is unknown when one contributing scope lacks ${missing}`,async t=>{
  await evaluate(t,{input_series:[scope(),scope('b'),...pair(),counter(missing==='blocks_total'?'work_helper_seconds_total':'blocks_total','b')],promql_expr_test:[query([])]});
});
for(const mismatch of ['server','kind','mode'])test(`work rate matches ${mismatch} populations before fleet aggregation`,async t=>{
  await evaluate(t,{input_series:[scope(),scope('b','golem'),...pair(),counter('blocks_total','b','golem'),counter('work_helper_seconds_total',mismatch==='server'?'a':'b',mismatch==='kind'?'allay':'golem',mismatch==='mode'?'optional':'required')],promql_expr_test:[query([])]});
});
test('work rate requires both computed inputs even with one matching raw scrape',async t=>{
  await evaluate(t,{input_series:[scope(),scope('b'),...pair(),counter('blocks_total','b'),counter('work_helper_seconds_total','b','allay','required','_ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ 0')],promql_expr_test:[query([])]});
});
test('work rate cannot omit a registered scope with unavailable producers',async t=>{
  await evaluate(t,{input_series:[scope(),scope('b'),...pair()],promql_expr_test:[query([])]});
});
test('work rate reports fully covered mode cohorts independently',async t=>{
  await evaluate(t,{input_series:[scope(),scope('b','golem'),...pair(),...pair('b','golem'),...pair('a','allay','optional','0+30x44'),...pair('b','golem','optional','0+30x44')],promql_expr_test:[query([rateSample('required',60),rateSample('optional',60)])]});
});
test('work rate keeps a covered mode when the other mode has incomplete time',async t=>{
  await evaluate(t,{input_series:[scope(),scope('b'),...pair(),...pair('b'),...pair('a','allay','optional'),counter('blocks_total','b','allay','optional')],promql_expr_test:[query([rateSample('required',60)])]});
});
test('enabled known-zero block producers contribute zero rather than unknown',async t=>{
  await evaluate(t,{input_series:[scope(),scope('b'),...pair(),counter('blocks_total','b','allay','required','0+0x44'),counter('work_helper_seconds_total','b')],promql_expr_test:[query([rateSample('required',30)])]});
});
test('fallback policy rejects unreachable share thresholds at or above one',()=>{
  for(const fallbackShare of [1,1.01,2])assert.throws(()=>rules({...policy,fallbackShare}),/threshold/);
  assert.doesNotThrow(()=>rules({...policy,fallbackShare:0.99}));
});
 test('reply policy rejects unreachable histogram thresholds at or above60s',()=>{
 for(const replySeconds of [60,90,120])assert.throws(()=>rules({...policy,replySeconds}),/threshold/);
 assert.doesNotThrow(()=>rules({...policy,replySeconds:59}));
 });
for(const state of ['missing','down','complete'])test(`idle unfinished population is complete: ${state}`,async t=>{
 const expr=dashboard.panels.find(p=>p.title==="Helpers don't get stuck").targets[1].expr;
 const input_series=[scope(),scope('b'),{series:'craftmax_idle_unfinished_helpers{server="a",kind="allay"}',values:'0+0x44'},{series:'up{job="craftmax",instance="b"}',values:state==='down'?'0+0x44':'1+0x44'}];
 if(state==='complete')input_series.push({series:'craftmax_idle_unfinished_helpers{server="b",kind="allay"}',values:'7+0x44'});
 await evaluate(t,{input_series,promql_expr_test:[{expr,eval_time:'6m15s',exp_samples:state==='complete'?[{labels:'{}',value:7}]:[]}]});
});
