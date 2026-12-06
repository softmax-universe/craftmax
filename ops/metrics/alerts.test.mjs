// Deterministic load/fault fixture. Virtual minute scrapes are evaluated by the
// actual pinned PromQL engine, not a JS reimplementation of the alert predicates.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {Metrics,serveMetrics,observeConnector,observeStep,observeModel} from './metrics.mjs';
import {rules} from './rules.mjs';
import {Connector} from '../../connector/index.mjs';
import {endpoint,until,bodyId} from '../../connector/test/endpoint.mjs';
import {initialMemory,step} from '../../minds/core/index.js';
import {createModelPort,recordedBackend} from '../../minds/model-port/index.js';
import {filterLine} from '../../minds/reply-filter/index.js';
const root=resolve(new URL('../..',import.meta.url).pathname);
const tool=join(root,'ops/metrics/promtool.sh');
const policy=JSON.parse(await readFile(new URL('./policy.demo.json',import.meta.url)));
const config=rules(policy);
const ruleFile=join(root,'ops/metrics/alerts.yml');
const healthyScraper={series:'up{job="craftmax",instance="fixture"}',values:'1+0x5764'};
const annotations = alert => config.groups[0].rules.find(r=>r.alert===alert).annotations;

function samples(text) {
  return new Map(text.split('\n').filter(l=>l&&!l.startsWith('#')).map(l=>{
    const i=l.lastIndexOf(' ');return [l.slice(0,i),Number(l.slice(i+1))];
  }));
}

const scenarios = ['ConnectionDown','RejectSpike','StuckRate','ReplyLatency','VillagerFallback','ModelErrors','SpendRate','MinorFilterHit','MetricsMissing'];
for (const scenario of scenarios) test(`T-OPS-alerts: ${scenario} baseline -> fires -> clears`,async t=>{
  const dir=await mkdtemp(join(tmpdir(),'craftmax-alerts-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const metrics=new Metrics({servers:['load-rig']});const scope=metrics.scope('load-rig','allay');
  // Explicitly available synthetic producers, registered before first scrape.
  for (const name of ['villager_answers_total','model_spend_usd_total','filter_hits_total']) scope.enable(name);
  const e=await endpoint(t,{bodies:Array.from({length:100},(_,i)=>bodyId(i+1))});
  let now=0;
  // Same real Connector paths as production; endpoint is a labelled fake game,
  // not Paper/physical-world or runtime-capacity evidence.
  const c=new Connector({servers:[e.config],minIntervalMs:1,random:()=>0,now:()=>now,
    ...(scenario==='ReplyLatency'?{textSafety:{root:join(dir,'text'),context:()=>({owner:'p_owner1',available:true,policy:{data_class:'minor',reply_chars:{minor:120,adult:300},owner_online:true,reply_allowed:true}})}}:{})});
  const o=observeConnector(c,(_id,kind)=>metrics.scope('load-rig',kind),{localScope:metrics.scope('load-rig','unknown'),kindFor:()=> 'allay',now:()=>now});
  t.after(()=>{o.close();c.stop();});c.start();await until(()=>c.routes.size===100);
  if (scenario==='RejectSpike') e.respond=(ws,m)=>ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'rejected',code:'not_in_claim',note:'',evidence:{}}}));
  const decorated=observeStep(step,scope);
  const model=observeModel(createModelPort({backend:recordedBackend()}),scope,{now:()=>now});
  let exporterFault=false;
  const server=await serveMetrics(metrics,{refresh:()=>{if(exporterFault)throw new Error('scripted exporter fault');o.refresh();}});
  t.after(()=>new Promise(r=>server.close(r)));
  const url=`http://127.0.0.1:${server.address().port}/metrics`;
  const frames=[];
  // Minute0 initializes zero-valued series; fault at1..3, restore at4..11.
  for(let minute=0;minute<=11;minute++) {
    now=minute*60000;const fault=minute>=1&&minute<=3;
    if(scenario==='ConnectionDown') {
      if(minute===1)c.stop();
      if(minute===4){c.start();await until(()=>c.routes.size===100);}
    }
    if(scenario==='RejectSpike') {
      if(fault)for(let i=0;i<10;i++){now+=1000;const out=await o.act('mc.stop',bodyId(i+1));assert.equal(out.result.code,'not_in_claim');}
    }
    if(scenario==='StuckRate') {
      if(fault)for(let i=0;i<5;i++){
        const body=`load-${minute}-${i}`;
        const out=decorated({kind:'job.start',body,payload:{id:'one',kind:'move-block',params:{from:{x:0,y:77,z:0},to:{x:1,y:77,z:0},block:'minecraft:dirt'}}},initialMemory(body));
        const next=decorated({kind:'mc.stuck',body,correlation_id:out.memory.inFlight.action.correlation_id,payload:{}},out.memory);
        assert.equal(next.actions.filter(a=>a.kind==='llm.complete').length,1);
      }
    }
    if(scenario==='ReplyLatency'){
      const heard=JSON.parse(await readFile(new URL('../../spec/v0.1/examples/valid/event.mc.heard.json',import.meta.url))).message;
      Object.assign(heard.params,{body:bodyId(1),seq:++e.latest.seq,at:Date.now()});
      const receipt=new Promise(resolve=>{const listener=({server,message})=>{if(message.method==='mc.heard'&&message.params.seq===heard.params.seq){c.off('notification',listener);resolve(message);}};c.on('notification',listener);});
      e.latest.send(JSON.stringify(heard));const replyTo=await receipt;
      e.respond=(ws,m)=>{now+=fault?5000:100;ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'done',code:'shown',note:'',evidence:{shown:m.params.args.text,moderation:'passed'}}}));};
      const out=await o.act('mc.reply',bodyId(1),{text:'I can help with Minecraft jobs inside your claim.'},undefined,replyTo);
      assert.equal(out.source,'adapter');assert.equal(out.result.code,'shown');
    }
    if(scenario==='VillagerFallback') {
      // Trusted adapter answer dispositions; no fabricated model tokens/costs.
      scope.add('villager_answers_total',fault?10:0,{outcome:'fallback'});
      scope.add('villager_answers_total',fault?0:10,{outcome:'model'});
    }
    if(scenario==='ModelErrors') {
      if(fault)for(let i=0;i<5;i++)await assert.rejects(model.dispatch({kind:'llm.complete',correlation_id:'fault',payload:{purpose:'load-rig-absent-recording',prompt:'fault fixture',schema:{type:'object'}}}),/Missing model recording/);
    }
    if(scenario==='SpendRate')scope.add('model_spend_usd_total',fault?2:0); // Explicit synthetic invoice fixture, not real spending.
    if(scenario==='MinorFilterHit') {
      if(fault){const out=filterLine('unreviewed off-topic prose',{data_class:'minor',reply_chars:{minor:120,adult:300}});assert.notEqual(out.decision,'allow');scope.add('filter_hits_total',1,{class:'minor',rule:'other'});}
      // Adult-only traffic must not keep the minor alert alive after recovery.
      if(minute>=4)scope.add('filter_hits_total',1,{class:'adult',rule:'other'});
    }
    exporterFault=scenario==='MetricsMissing'&&fault;
    const res=await fetch(url);assert.equal(res.status,exporterFault?503:200);const text=await res.text();
    assert.doesNotMatch(text,/h_000000|fixture-token|off-topic prose/);
    await writeFile(join(dir,`scrape-${minute}.txt`),text);
    if(res.status===200)execFileSync(tool,['check','metrics'],{input:text,stdio:['pipe','pipe','pipe']});
    const frame=res.status===200?samples(text):new Map();
    // `up` is generated by Prometheus's scraper, not by the application exporter.
    frame.set('up{job="craftmax",instance="load-rig"}',res.status===200?1:0);
    frames.push(frame);
  }
  const all=new Set(frames.flatMap(m=>[...m.keys()]));
  const input_series=[...all].map(series=>({series,values:frames.map(m=>m.get(series)??'_').join(' ')}));
  const name=`Craftmax${scenario}`;
  const exp_labels=scenario==='MetricsMissing'?{severity:'critical',job:'craftmax',instance:'load-rig'}:
    {severity:['ConnectionDown','MinorFilterHit'].includes(scenario)?'critical':'warning',server:'load-rig',kind:scenario==='ConnectionDown'?'unknown':'allay',...(scenario==='ReplyLatency'?{surface:'owner'}:{})};
  const tests=[{interval:'1m',input_series,alert_rule_test:scenarios.flatMap(s=>s===scenario?[
    {eval_time:'0m',alertname:`Craftmax${s}`,exp_alerts:[]},
    {eval_time:'3m',alertname:`Craftmax${s}`,exp_alerts:[{exp_labels,exp_annotations:annotations(name)}]},
    {eval_time:'11m',alertname:`Craftmax${s}`,exp_alerts:[]},
  ]:Array.from({length:12},(_,minute)=>({eval_time:`${minute}m`,alertname:`Craftmax${s}`,exp_alerts:[]})))}];
  const file=join(dir,'test.yml');
  await writeFile(file,JSON.stringify({rule_files:[ruleFile],evaluation_interval:'15s',tests},null,2));
  const output=execFileSync(tool,['test','rules',file],{encoding:'utf8'});
  assert.match(output,/SUCCESS/);
  console.log(`${name}: actual promtool baseline healthy, fires at3m, clears at11m; all8 unrelated alerts remain clear`);
});

test('work-rate dashboard uses independently measured mode cohort time',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'craftmax-work-cohort-'));
  try{
    const dash=JSON.parse(await readFile(new URL('./dashboard.json',import.meta.url)));
    const expr=dash.panels.find(p=>p.title==='Work rate').targets[0].expr;
    const input_series=['required','optional'].flatMap(mode=>[
      {series:`craftmax_blocks_total{server="a",kind="allay",mode="${mode}",operation="placed"}`,values:'0+15x20'},
      {series:`craftmax_work_helper_seconds_total{server="a",kind="allay",mode="${mode}"}`,values:'0+15x20'},
    ]);
    input_series.push({series:'craftmax_helper_seconds_total{server="a",kind="allay"}',values:'0+30x20'},healthyScraper);
    const file=join(dir,'work.yml');await writeFile(file,JSON.stringify({tests:[{interval:'15s',input_series,promql_expr_test:[{expr,eval_time:'5m',exp_samples:['required','optional'].map(mode=>({labels:`{mode="${mode}"}`,value:60}))}]}]}));
    assert.match(execFileSync(tool,['test','rules',file],{encoding:'utf8'}),/SUCCESS/);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('dashboard, generated rules and launch mapping are reproducible/complete; policy is explicit',async()=>{
  assert.deepEqual(JSON.parse(await readFile(ruleFile)),config);
  assert.throws(()=>rules({}));assert.throws(()=>rules({...policy,spendUsd:NaN}));
  const gates=JSON.parse(await readFile(new URL('./gates.json',import.meta.url)));
  const dash=JSON.parse(await readFile(new URL('./dashboard.json',import.meta.url)));
  assert.equal(gates.length,10);assert.equal(dash.panels.length,10);
  const launch=await readFile(new URL('../../docs/launch.md',import.meta.url),'utf8');
  const rows=launch.slice(launch.indexOf('| Gate |'),launch.indexOf('\n\nMetric definitions')).trim().split('\n').slice(2).map(row=>row.split('|')[1].trim());
  assert.deepEqual(rows,gates.map(g=>g.gate));
  const dir=await mkdtemp(join(tmpdir(),'craftmax-dashboard-'));
  try {
    const file=join(dir,'dashboard-rules.yml');
    await writeFile(file,JSON.stringify({groups:[{name:'dashboard',rules:dash.panels.flatMap((p,i)=>p.targets.map((t,j)=>({record:`craftmax_dashboard_${i}_${j}`,expr:t.expr})))}]}));
    assert.match(execFileSync(tool,['check','rules',file],{encoding:'utf8'}),/SUCCESS/);
  } finally { await rm(dir,{recursive:true,force:true}); }
  for(const gate of gates){assert.ok(launch.includes(gate.gate));for(const metric of gate.metrics)assert.ok(launch.includes('`'+metric+'`'),metric);assert.ok(dash.panels.some(p=>p.title===gate.gate));}
});

test('fleet cost stays unknown when a configured scrape target outlives its scope samples',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'craftmax-outage-'));
  try {
    const dash=JSON.parse(await readFile(new URL('./dashboard.json',import.meta.url)));
    const tests=[];
    for(const [i,denom] of ['helper_seconds_total','active_owner_day_observations_total'].entries()){
      const n=i===0?24:5764,eval_time=i===0?'6m':'24h1m';
      const s=(metric,server,values)=>({series:`craftmax_${metric}{server="${server}",kind="allay"}`,values});
      tests.push({interval:'15s',input_series:[
        s('scope_info','a',`1+0x${n}`),s('model_spend_usd_total','a',`0+0.25x${n}`),s(denom,'a',`0+${i===0?15:0.25}x${n}`),
        s('scope_info','b',`1+0x4 stale`),s('model_spend_usd_total','b','0+1x4 stale'),s(denom,'b','0+15x4 stale'),
        {series:'up{job="craftmax",instance="a"}',values:`1+0x${n}`},
        {series:'up{job="craftmax",instance="b"}',values:`1+0x4 0+0x${n-5}`},
      ],promql_expr_test:[{expr:dash.panels.find(p=>p.title==='Cost').targets[i].expr,eval_time,exp_samples:[]}]});
    }
    const file=join(dir,'outage.yml');await writeFile(file,JSON.stringify({rule_files:[ruleFile],fuzzy_compare:true,evaluation_interval:'15s',tests}));
    assert.match(execFileSync(tool,['test','rules',file],{encoding:'utf8'}),/SUCCESS/);
  } finally {await rm(dir,{recursive:true,force:true});}
});

test('actual cost dashboard query: missing billing is unknown; enabled zero billing is zero',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'craftmax-billing-'));
  try {
    const dash=JSON.parse(await readFile(new URL('./dashboard.json',import.meta.url)));
    const expr=dash.panels.find(p=>p.title==='Cost').targets[0].expr;
    const info={series:'craftmax_scope_info{server="load-rig",kind="allay"}',values:'1+0x20'};
    const helper={series:'craftmax_helper_seconds_total{server="load-rig",kind="allay"}',values:'0+15x20'};
    const enabledZero={series:'craftmax_model_spend_usd_total{server="load-rig",kind="allay"}',values:'0+0x20'};
    const file=join(dir,'billing.yml');
    await writeFile(file,JSON.stringify({rule_files:[ruleFile],fuzzy_compare:true,evaluation_interval:'15s',tests:[
      {interval:'15s',input_series:[healthyScraper,info,helper],promql_expr_test:[{expr,eval_time:'5m',exp_samples:[]}]},
      {interval:'15s',input_series:[healthyScraper,info,helper,enabledZero],promql_expr_test:[{expr,eval_time:'5m',exp_samples:[{labels:'{}',value:0}]}]},
    ]}));
    assert.match(execFileSync(tool,['test','rules',file],{encoding:'utf8'}),/SUCCESS/);
  } finally {await rm(dir,{recursive:true,force:true});}
});

for(const [i,denom] of ['helper_seconds_total','active_owner_day_observations_total'].entries()) {
  test(`fleet cost ${i===0?'5m/hour':'1d/day'} waits for both computed inputs, then includes the new scope`,async()=>{
    const dir=await mkdtemp(join(tmpdir(),'craftmax-cost-readiness-'));
    try {
      const dash=JSON.parse(await readFile(new URL('./dashboard.json',import.meta.url)));
      const expr=dash.panels.find(p=>p.title==='Cost').targets[i].expr;
      const n=i===0?20:5760;
      const series=(name,server,values)=>({series:`craftmax_${name}{server="${server}",kind="allay"}`,values});
      const late=values=>`${'_ '.repeat(n)}${values}`;
      const input_series=[healthyScraper,
        series('scope_info','a',`1+0x${n+1}`),
        series('model_spend_usd_total','a',`0+0.25x${n+1}`),
        series(denom,'a',`0+${i===0?15:0.25}x${n+1}`),
        series('scope_info','b',late('1 1')),
        series('model_spend_usd_total','b',late('0 1')),
        series(denom,'b',late(`0 ${i===0?30:0.5}`)),
      ];
      // One aligned scrape satisfies coverage counts, but rate/increase cannot
      // yet return either B input. At the next scrape B must change the price.
      // A covers the full window; B starts at zero, so its increase is exactly
      // the observed delta (Prometheus does not extrapolate below counter zero).
      const spend=i===0?5:1440, denominator=i===0?300:1440;
      const value=(i===0?3600:1)*(spend+1)/(denominator+(i===0?30:0.5));
      const file=join(dir,'readiness.yml');
      await writeFile(file,JSON.stringify({rule_files:[ruleFile],fuzzy_compare:true,evaluation_interval:'15s',tests:[{
        interval:'15s',input_series,promql_expr_test:[
          {expr,eval_time:`${n*15}s`,exp_samples:[]},
          {expr,eval_time:`${(n+1)*15}s`,exp_samples:[{labels:'{}',value}]},
        ],
      }]}));
      assert.match(execFileSync(tool,['test','rules',file],{encoding:'utf8'}),/SUCCESS/);
    } finally {await rm(dir,{recursive:true,force:true});}
  });
}

test('fleet cost panels require expected population and aligned complete-window samples',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'craftmax-coverage-'));
  try {
    const dash=JSON.parse(await readFile(new URL('./dashboard.json',import.meta.url)));
    const targets=dash.panels.find(p=>p.title==='Cost').targets;
    const tests=[];
    for(const [i,denom] of ['helper_seconds_total','active_owner_day_observations_total'].entries()) {
      const n=i===0?20:5760, eval_time=i===0?'5m':'1d';
      const series=(name,server,values)=>({series:`craftmax_${name}{server="${server}",kind="allay"}`,values});
      const infoA=series('scope_info','a',`1+0x${n}`),infoB=series('scope_info','b',`1+0x${n}`);
      const spendA=series('model_spend_usd_total','a',`0+0.25x${n}`);
      const denomA=series(denom,'a',`0+${i===0?15:0.25}x${n}`);
      const denomB=series(denom,'b',denomA.values),spendB=series('model_spend_usd_total','b',spendA.values);
      const check=(input_series,exp_samples)=>tests.push({interval:'15s',input_series:[healthyScraper,...input_series],promql_expr_test:[{expr:targets[i].expr,eval_time,exp_samples}]});
      const price=[{labels:'{}',value:i===0?60:1}];
      check([infoA,spendA,denomA],price);
      check([infoA,infoB,spendA,denomA,denomB],[]);
      check([infoA,infoB,spendA,denomA,spendB],[]);
      check([infoA,infoB,spendA,denomA],[]); // expected working population missing BOTH inputs
      check([infoA,infoB,spendA,denomA,denomB,{...spendB,values:`_ _ _ 0+0.25x${n-3}`}],[]);
      const shifted=(delta,missing)=>Array.from({length:n+1},(_,j)=>j===missing?'_':j*delta).join(' ');
      check([infoA,{...spendA,values:shifted(0.25,5)},{...denomA,values:shifted(i===0?15:0.25,10)}],[]);
      check([infoA,infoB,spendA,denomA,denomB,spendB],price);
    }
    const file=join(dir,'coverage.yml');
    await writeFile(file,JSON.stringify({rule_files:[ruleFile],fuzzy_compare:true,evaluation_interval:'15s',tests}));
    assert.match(execFileSync(tool,['test','rules',file],{encoding:'utf8'}),/SUCCESS/);
  } finally {await rm(dir,{recursive:true,force:true});}
});
