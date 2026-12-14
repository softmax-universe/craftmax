import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {Metrics,observeConnector} from './metrics.mjs';
import {Connector} from '../../connector/index.mjs';
import {WireLog} from '../../connector/wire-log.mjs';
import {endpoint,until} from '../../connector/test/endpoint.mjs';
import {rules} from './rules.mjs';

test('bodyless health crosses real Connector socket, exports gauges and joins subsequent trace rows',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'tick-health-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const e=await endpoint(t,{bodies:[],serverHealth:true});
  const log=new WireLog(join(dir,'wire.ndjson'));
  const c=new Connector({servers:[{...e.config,serverHealth:true}],wireLog:log});
  const metrics=new Metrics({servers:['a']});
  const o=observeConnector(c,(_s,k)=>metrics.scope('a',k),{localScope:metrics.scope('a','unknown')});
  t.after(()=>{o.close();c.stop();log.close();});c.start();await until(()=>c.health()[0].ready);
  assert.deepEqual(e.messages[0].params.capabilities,['server.health']);
  const sample={seq:++e.latest.seq,at:Date.now(),tps:12,mspt:70};
  let trace;c.on('notification',n=>{trace=n.trace;});
  e.latest.send(JSON.stringify({jsonrpc:'2.0',method:'server.health',params:sample}));
  await until(()=>trace);
  assert.match(metrics.text(),/craftmax_server_mspt\{kind="unknown",server="a"\} 70/);
  assert.match(metrics.text(),/craftmax_server_tps\{kind="unknown",server="a"\} 12/);
  assert.equal(c.routes.size,0);
  assert.deepEqual(trace.server_health,{tps:12,mspt:70,at:sample.at});
  // Unrelated response retains latest server sample without becoming a helper event.
  const unmatched=once(c,'status');
  e.latest.send(JSON.stringify({jsonrpc:'2.0',id:'unknown',result:{status:'done',code:'stopped',note:'',evidence:{cancelled:null}}}));
  assert.equal((await unmatched)[0].state,'unmatched-response');
  const rows=(await readFile(join(dir,'wire.ndjson'),'utf8')).trim().split('\n').map(JSON.parse);
  assert.deepEqual(rows.at(-1).server_health,trace.server_health);
  assert.equal(rows[0].server_health,null);
});

test('legacy hello stays compatible and unnegotiated telemetry is refused',async t=>{
  const e=await endpoint(t,{bodies:[]});
  const c=new Connector({servers:[e.config]});
  t.after(()=>c.stop());
  c.start();
  await until(()=>c.health()[0].ready);
  assert.equal(e.messages.length,1);
  assert.equal(e.messages[0].params.capabilities,undefined);

  c.reconcileServers([{...e.config,serverHealth:true}]);
  await until(()=>e.connections===2 && c.health()[0].ready);
  assert.deepEqual(e.messages.slice(1).map(m=>m.params.capabilities),[['server.health'],undefined]);
  let notifications=0;
  c.on('notification',()=>notifications++);
  e.latest.send(JSON.stringify({jsonrpc:'2.0',method:'server.health',
    params:{seq:++e.latest.seq,at:Date.now(),tps:12,mspt:70}}));
  await until(()=>!c.health()[0].ready);
  assert.equal(notifications,0);
});

test('replacement clears lag gauges without an intervening refresh',async t=>{
  const a=await endpoint(t,{bodies:[],serverHealth:true});
  const b=await endpoint(t,{bodies:[],serverHealth:true});
  const c=new Connector({servers:[{...a.config,serverHealth:true}]});
  const metrics=new Metrics({servers:['a']});
  const scope=metrics.scope('a','unknown');
  const observed=observeConnector(c,()=>scope,{localScope:scope});
  t.after(()=>{observed.close();c.stop();});
  c.start();
  await until(()=>c.health()[0].ready);
  observed.refresh();
  a.latest.send(JSON.stringify({jsonrpc:'2.0',method:'server.health',
    params:{seq:++a.latest.seq,at:Date.now(),tps:12,mspt:70}}));
  await until(()=>metrics.text().includes('craftmax_server_mspt{'));
  c.reconcileServers([{...b.config,serverHealth:true}]);
  await until(()=>b.latest && c.health()[0].ready);
  observed.refresh();
  assert.doesNotMatch(metrics.text(),/craftmax_server_(?:tps|mspt|health_at_seconds)\{/);
});

test('Prometheus: >50 MSPT for 2m fires server lagging; helper slow held only on that server',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'tick-alert-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const policy=JSON.parse(await readFile(new URL('./policy.demo.json',import.meta.url)));
  const config=rules(policy);const ruleFile=join(dir,'rules.json');await writeFile(ruleFile,JSON.stringify(config));
  const input_series=[];
  for(const server of ['lag','slow','absent']) {
    for(const le of ['3','5','10','+Inf'])input_series.push({series:`craftmax_reply_latency_seconds_bucket{server="${server}",kind="allay",surface="owner",le="${le}"}`,values:le==='3'?'0+0x24':'0+15x24'});
    if(server!=='absent') {
      input_series.push({series:`craftmax_server_mspt{server="${server}",kind="unknown"}`,values:server==='lag'?'70+0x12 40+0x11':'50+0x24'});
      input_series.push({series:`craftmax_server_health_at_seconds{server="${server}",kind="unknown"}`,values:'0+15x24'});
    }
  }
  const annotation=name=>config.groups[0].rules.find(r=>r.alert===name).annotations;
  const lag={exp_labels:{server:'lag',severity:'warning'},exp_annotations:annotation('CraftmaxServerLagging')};
  const slow=server=>({exp_labels:{server,kind:'allay',surface:'owner',severity:'warning'},exp_annotations:annotation('CraftmaxReplyLatency')});
  const file=join(dir,'test.json');await writeFile(file,JSON.stringify({rule_files:[ruleFile],evaluation_interval:'15s',tests:[{interval:'15s',input_series,alert_rule_test:[
    {eval_time:'1m45s',alertname:'CraftmaxServerLagging',exp_alerts:[]},
    {eval_time:'2m',alertname:'CraftmaxServerLagging',exp_alerts:[lag]},
    {eval_time:'2m30s',alertname:'CraftmaxReplyLatency',exp_alerts:[slow('absent'),slow('slow')]},
    {eval_time:'4m',alertname:'CraftmaxServerLagging',exp_alerts:[]},
    {eval_time:'4m',alertname:'CraftmaxReplyLatency',exp_alerts:['absent','lag','slow'].map(slow)},
  ]}]}));
  assert.match(execFileSync(fileURLToPath(new URL('./promtool.sh',import.meta.url)),['test','rules',file],{encoding:'utf8'}),/SUCCESS/);
});
