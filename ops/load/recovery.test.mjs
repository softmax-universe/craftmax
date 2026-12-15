import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {runRecovery,parameters,parseArgs} from './recovery.mjs';
import {until} from '../../connector/test/endpoint.mjs';

const small={size:6,adapters:3,timeoutMs:2500};
test('all helpers need fresh correlated receipts after one shard reconnects; uncertain probe is not replayed',async()=>{
  const r=await runRecovery(small);
  assert.equal(r.status,'passed-fixture-only');
  assert.equal(r.completed,6);assert.equal(r.probes,6);assert.equal(r.missingHelpers,0);
  assert.equal(r.failedProbes,0);assert.equal(r.adapterApplications,7);
  assert.equal(r.freshApplications,6);assert.equal(r.uncertainApplications,1);
  assert.equal(r.uncertainReplays,0);assert.equal(r.duplicateApplications,0);
  assert.equal(r.uncertainDisposition,'disconnected');assert.ok(r.recoveryMs>=1000);
  assert.equal(r.scope,'socket-fixture-only');
  assert.equal(r.acceptance['T-LOAD-recovery'],'not-proven');
});
test('unavailable shard cannot pass on initial routes',async()=>{
  const r=await runRecovery(small,{disconnected:({endpoints})=>endpoints[0].tokens.clear()});
  assert.equal(r.status,'failed');assert.ok(r.missingHelpers>0);assert.equal(r.completed,0);
});
test('one missing reannouncement fails even with all other routes',async()=>{
  const r=await runRecovery(small,{disconnected:({endpoints,shards})=>{
    const e=endpoints[0],announce=e.announce;
    e.announce=(ws,b)=>{if(b!==shards[0][1])announce(ws,b);};
  }});
  assert.equal(r.status,'failed');assert.ok(r.missingHelpers>0);
});
test('one failed receipt fails complete recovery, not just the shard',async()=>{
  const r=await runRecovery(small,{reconnected:({endpoints})=>{
    const e=endpoints[1];e.respond=(ws,m)=>ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,
      result:{status:'cancelled',code:'disconnected',note:'',evidence:{}}}));
  }});
  assert.equal(r.status,'failed');assert.equal(r.failedProbes,2);assert.equal(r.missingHelpers,2);
});
test('old receipt cannot stand in for missing fresh correlated receipt',async()=>{
  const r=await runRecovery(small,{reconnected:({endpoints})=>{
    const e=endpoints[0],old=e.applications[0];e.respond=ws=>ws.send(JSON.stringify({jsonrpc:'2.0',id:old.id,
      result:{status:'done',code:'stopped',note:'',evidence:{cancelled:null}}}));
  }});
  assert.equal(r.status,'failed');assert.ok(r.failedProbes>0);assert.ok(r.missingHelpers>0);
});
test('a shard lost after fresh receipts cannot pass on historical completion',async()=>{
  const r=await runRecovery(small,{afterProbes:async({connector,endpoints,shards})=>{
    const e=endpoints[1];e.tokens.clear();e.latest.terminate();
    await until(()=>shards[1].every(b=>!connector.routes.has(b)));
  }});
  assert.equal(r.status,'failed');assert.equal(r.completed,6);assert.equal(r.missingHelpers,2);
});
test('a duplicate actual application fails even when every fresh receipt passed',async()=>{
  const r=await runRecovery(small,{afterProbes:async({connector,endpoints})=>{
    const e=endpoints[1],n=e.applications.length;
    connector.servers.get(e.id).ws.send(JSON.stringify(e.applications[0]));
    await until(()=>e.applications.length>n);
  }});
  assert.equal(r.status,'failed');assert.equal(r.completed,6);assert.equal(r.duplicateApplications,1);
});
test('uncertain pre-disconnect replay is detected independently of new receipts',async()=>{
  const r=await runRecovery(small,{afterProbes:async({connector,endpoints})=>{
    const e=endpoints[0],n=e.applications.length;
    connector.servers.get(e.id).ws.send(JSON.stringify(e.applications[0]));
    await until(()=>e.applications.length>n);
  }});
  assert.equal(r.status,'failed');assert.equal(r.completed,6);assert.equal(r.uncertainReplays,1);
});
test('deadline bounds missing receipts and cleans sockets',async()=>{
  const start=performance.now();
  const r=await runRecovery({...small,timeoutMs:1500},{reconnected:({endpoints})=>endpoints.forEach(e=>e.hold=true)});
  assert.equal(r.status,'failed');assert.ok(r.failedProbes>0);assert.ok(performance.now()-start<2500);
});
test('single helper/shard is supported',async()=>{
  assert.equal((await runRecovery({size:1,adapters:1,timeoutMs:2500})).status,'passed-fixture-only');
});
test('bounded args exclude external endpoints, duplicate flags and unsupported scenarios',()=>{
  assert.deepEqual(parseArgs(['--size','300','--adapters','3','--timeout-ms','30000']),parameters());
  for(const args of [['--url','ws://example.com'],['--size','1','--size','2'],['--size','0'],['--timeout-ms','120001'],['--scenario','recovery'],['--size']])
    assert.throws(()=>parseArgs(args));
  assert.throws(()=>parameters({size:1,adapters:2}));
  assert.throws(()=>parameters({size:NaN}));
});
test('CLI exit codes distinguish pass, incomplete and invalid arguments; paths are cwd independent',()=>{
  const cli=new URL('./recovery.mjs',import.meta.url).pathname;
  const run=args=>spawnSync(process.execPath,[cli,...args],{encoding:'utf8',cwd:new URL('../',import.meta.url),timeout:5000});
  assert.equal(run(['--url','ws://remote']).status,2);
  const fail=run(['--timeout-ms','1']);assert.equal(fail.status,1);assert.equal(JSON.parse(fail.stdout).status,'failed');
  const pass=run(['--size','1','--adapters','1']);assert.equal(pass.status,0);assert.equal(JSON.parse(pass.stdout).completed,1);
});
