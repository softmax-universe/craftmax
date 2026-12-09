import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {runFleet,parseArgs,parameters,resourceSample} from './fleet.mjs';
const exec=promisify(execFile);

test('retained measurements have exact raw hashes/counts and no original acceptance pass',async()=>{
  const base=new URL('../../docs/evidence/load/wire-baseline/',import.meta.url);
  const manifest=JSON.parse(await readFile(new URL('manifest.json',base)));
  assert.equal(manifest.runs.length,3);
  for(const entry of manifest.runs){
    const raw=await readFile(new URL(entry.file,base));
    assert.equal(createHash('sha256').update(raw).digest('hex'),entry.sha256);
    const r=JSON.parse(raw);
    assert.equal(r.expected,r.config.size*r.config.rounds);
    assert.equal(r.completed,r.expected);assert.equal(r.heard,r.expected);assert.equal(r.failed,0);
    assert.equal(entry.completed,r.completed);assert.equal(entry.exitCode,0);
    assert.equal(r.status,'passed-fixture-only');
    assert.equal(r.acceptance['T-LOAD-fleet'],'not-proven');
    assert.equal(r.acceptance['T-SOAK-24h'],'not-run');
    assert.equal(r.acceptance['T-LOAD-recovery'],'not-run');
  }
  await assert.rejects(exec(process.execPath,[fileURLToPath(new URL('./capture.mjs',import.meta.url)),'docs/evidence/load/wire-baseline']),e=>e.code===1&&/EEXIST/.test(e.stderr));
});

test('bounded fleet inputs reject duplicate, unknown, fractional and soak arguments',()=>{
  for(const args of [['--size','0'],['--size','3001'],['--size','1.5'],['--size','6','--size','6'],['--soak','24h'],['--scenario','recovery'],['--rounds'],['--adapters','17'],['--interval-ms','Infinity']])assert.throws(()=>parseArgs(args));
  assert.throws(()=>parameters({size:2,adapters:3}));
  assert.deepEqual(parseArgs(['--size','300','--rounds','2']),{size:300,rounds:2,intervalMs:1000,adapters:3});
});

test('inherited option names are refused before starting a fixture',async()=>{
  for(const name of ['toString','constructor','__proto__']){
    const args=[name,'1','--size','1','--adapters','1','--rounds','1','--interval-ms','1'];
    assert.throws(()=>parseArgs(args));
    await assert.rejects(exec(process.execPath,[fileURLToPath(new URL('./fleet.mjs',import.meta.url)),...args]),
      e=>e.code===2&&e.stdout===''&&/Invalid fleet arguments/.test(e.stderr));
  }
});

test('three real sockets complete every owner input and receipt, but never certify launch gates',async()=>{
  const r=await runFleet({size:15,rounds:3,adapters:3,intervalMs:100});
  assert.equal(r.status,'passed-fixture-only');
  for(const key of ['expected','ownerInputs','heard','probes','completed','adapterApplications'])assert.equal(r[key],45,key);
  assert.equal(r.failed,0);assert.equal(r.routes,15);
  assert.equal(r.rounds.length,3);assert.equal(r.samples.length,6);
  assert.ok(r.rounds.every(x=>x.completed===15&&x.heard===15&&x.adapterApplications===15));
  assert.deepEqual(r.acceptance,{'T-LOAD-fleet':'not-proven','T-SOAK-24h':'not-run','T-LOAD-recovery':'not-run'});
  assert.doesNotMatch(r.metrics,/\b[hp]_[0-9a-f]{8}\b|fixture-token|Pip|load-\d+.*text/);
  const done=r.metrics.split('\n').filter(l=>l.startsWith('craftmax_actions_total{')&&l.includes('code="stopped"')&&l.includes('status="done"')).reduce((n,l)=>n+Number(l.split(' ').at(-1)),0);
  assert.equal(done,45);
  if(process.platform==='linux')assert.ok(r.samples.every(s=>Number.isInteger(s.openFds)&&s.openFds>0));
});

test('negative control: ready routes with rejected probes are not completed work',async()=>{
  const r=await runFleet({size:6,rounds:2,adapters:3,intervalMs:100},{beforeRound:({endpoints})=>{
    for(const e of endpoints)e.respond=(ws,m)=>ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'rejected',code:'killed',note:'',evidence:{}}}));
  }});
  assert.equal(r.status,'failed');assert.equal(r.completed,0);assert.equal(r.failed,6);
  assert.equal(r.probes,6);assert.equal(r.adapterApplications,6);assert.equal(r.rounds.length,1);
  assert.equal(r.acceptance['T-LOAD-fleet'],'not-proven');
});

test('negative control: one failed helper prevents a population pass',async()=>{
  let dropped=false;
  const r=await runFleet({size:6,rounds:1,adapters:3,intervalMs:100},{beforeRound:({endpoints})=>{
    const original=endpoints[0].respond;
    endpoints[0].respond=(ws,m)=>{
      if(!dropped){dropped=true;ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'rejected',code:'not_in_claim',note:'',evidence:{}}}));}
      else original(ws,m);
    };
  }});
  assert.equal(r.status,'failed');assert.equal(r.completed,5);assert.equal(r.failed,1);
});

test('fixture capture remains bounded across many rounds',async()=>{
  const r=await runFleet({size:15,rounds:70,adapters:3,intervalMs:1});
  assert.equal(r.status,'passed-fixture-only');assert.equal(r.completed,1050);
  assert.equal(r.retainedOwnerEvents,1000);assert.equal(r.rounds.length,70);
});

test('short rounds wait for the same body admission deadline without retries',async()=>{
  const r=await runFleet({size:1,rounds:3,adapters:1,intervalMs:1});
  assert.equal(r.status,'passed-fixture-only');
  for(const key of ['expected','probes','completed','adapterApplications'])assert.equal(r[key],3,key);
  assert.equal(r.failed,0);assert.equal(r.rounds.length,3);
});

test('fixture waits for an outstanding connection admission deadline',async()=>{
  const r=await runFleet({size:6,rounds:2,adapters:3,intervalMs:1},{beforeRound:({connector})=>{
    for(const server of connector.servers.values()){
      server.connectionGap=40; // simulate a slower negotiated connection
      server.lastSend=connector.options.now();
    }
  }});
  assert.equal(r.status,'passed-fixture-only');
  for(const key of ['expected','probes','completed','adapterApplications'])assert.equal(r[key],12,key);
  assert.equal(r.failed,0);
});

test('failure closes owned sockets and does not reflect arbitrary exception strings',async()=>{
  const before=await resourceSample(performance.now());
  for(let i=0;i<3;i++){
    const r=await runFleet({size:6,rounds:1,adapters:3},{beforeRound:()=>{throw Error('fixture-token secret-reflection');}});
    assert.equal(r.status,'failed');assert.doesNotMatch(JSON.stringify(r),/secret-reflection|fixture-token/);
  }
  const after=await resourceSample(performance.now());
  if(before.openFds!==null)assert.ok(after.openFds<=before.openFds+1,`${before.openFds} -> ${after.openFds}`);
});

test('CLI exits nonzero rather than claiming unsupported 24-hour/recovery coverage',async()=>{
  for(const args of [['--soak','24h'],['--scenario','recovery']]){
    await assert.rejects(exec(process.execPath,[fileURLToPath(new URL('./fleet.mjs',import.meta.url)),...args]),e=>e.code===2&&/No soak\/recovery acceptance yet/.test(e.stderr));
  }
});
