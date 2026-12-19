// Bounded loopback socket fixture, NOT physical T-LOAD-recovery qualification.
import {performance} from 'node:perf_hooks';
import {setTimeout as sleep} from 'node:timers/promises';
import {Connector} from '../../connector/index.mjs';
import {endpoint,bodyId,until} from '../../connector/test/endpoint.mjs';

export function parameters({size=300,adapters=3,timeoutMs=30000}={}) {
  for(const [key,value,max] of [['size',size,3000],['adapters',adapters,16],['timeoutMs',timeoutMs,120000]])
    if(!Number.isSafeInteger(value)||value<1||value>max)throw Error(`invalid ${key}`);
  if(adapters>size)throw Error('adapters exceeds size');
  return {size,adapters,timeoutMs};
}

// Hooks are local test controls only; the CLI accepts no endpoint or fault flags.
export async function runRecovery(options={}, {setup=()=>{},disconnected=()=>{},reconnected=()=>{},afterProbes=()=>{}}={}) {
  const config=parameters(options),start=performance.now(),cleanup=[];
  const report={version:1,scope:'socket-fixture-only',config,
    status:'failed',acceptance:{'T-LOAD-recovery':'not-proven','five-minute-outage':'not-run','launch':'not-qualified'},
    expected:config.size,probes:0,completed:0,failedProbes:0,missingHelpers:config.size,
    recoveryMs:null,adapterApplications:0,freshApplications:0,duplicateApplications:0,
    uncertainApplications:0,uncertainReplays:0,uncertainDisposition:null};
  const bodies=Array.from({length:config.size},(_,i)=>bodyId(i+1));
  const shards=Array.from({length:config.adapters},()=>[]);
  bodies.forEach((b,i)=>shards[i%config.adapters].push(b));
  const endpoints=[],completed=new Set(),freshIds=new Set();
  let connector,timer,uncertainId,recoveryStart;
  const remaining=()=>Math.max(1,config.timeoutMs-(performance.now()-start));
  const checkDeadline=()=>{if(performance.now()-start>=config.timeoutMs)throw Error('deadline');};
  const wait=async pred=>{checkDeadline();await until(pred,remaining());checkDeadline();};
  try {
    for(let i=0;i<config.adapters;i++)endpoints.push(await endpoint({after:fn=>cleanup.push(fn)},
      {id:`recovery-${i}`,bodies:shards[i]}));
    connector=new Connector({servers:endpoints.map(e=>e.config),minIntervalMs:1,maxPending:16,random:()=>0});
    // Stopping resolves pending acts as local disconnects, never as receipts.
    timer=setTimeout(()=>connector.stop(),remaining());
    await setup({connector,endpoints,shards});
    connector.start();
    await wait(()=>bodies.every((b,i)=>connector.routes.get(b)?.server===endpoints[i%config.adapters].id));
    const victim=endpoints[0],oldGeneration=connector.routes.get(shards[0][0]).generation;
    victim.hold=true;
    const uncertain=connector.act('mc.stop',shards[0][0]);
    await wait(()=>victim.applications.length===1);
    uncertainId=victim.applications[0].id;
    recoveryStart=performance.now();
    victim.latest.terminate();
    const disposition=await uncertain;
    report.uncertainDisposition=disposition.source==='local'?disposition.result.code:'unexpected-receipt';
    if(disposition.id!==uncertainId||disposition.source!=='local'||disposition.result.code!=='disconnected'||
      connector.definitelyNotSent(disposition))throw Error('uncertainty not retained');
    await wait(()=>shards[0].every(b=>!connector.routes.has(b)));
    await disconnected({connector,endpoints,shards});
    victim.hold=false;
    await wait(()=>victim.connections>=2&&shards[0].every(b=>{
      const r=connector.routes.get(b);return r?.server===victim.id&&r.generation>oldGeneration;
    }));
    await reconnected({connector,endpoints,shards});
    // An old correlated frame on the NEW socket must not satisfy any fresh probe.
    victim.respond(victim.latest,victim.applications[0]);
    const results=await Promise.allSettled(shards.map(async (shard,i)=>{
      for(const body of shard) {
        checkDeadline();
        const route=connector.routes.get(body),server=connector.servers.get(endpoints[i].id);
        if(!route||route.server!==server.id||route.generation!==server.generation||!server.ready)throw Error('missing route');
        let delay;
        while((delay=Math.max(server.lastSend+server.connectionGap,server.bodyNext.get(body)??-Infinity)-connector.options.now())>0){
          await sleep(Math.min(Math.ceil(delay),remaining()));checkDeadline();
        }
        report.probes++;
        const out=await connector.act('mc.stop',body);
        freshIds.add(out.id);
        const matches=endpoints[i].applications.filter(m=>m.id===out.id&&m.method==='mc.stop'&&m.params.body===body);
        if(out.id!==uncertainId&&out.source==='adapter'&&out.result.status==='done'&&out.result.code==='stopped'&&
          matches.length===1&&connector.routes.get(body)===route)completed.add(body);
        else report.failedProbes++;
      }
    }));
    if(results.some(r=>r.status==='rejected'))throw Error('probe worker failed');
    await afterProbes({connector,endpoints,shards});
    // Bounded post-probe observation, not an indefinite no-replay guarantee.
    await sleep(Math.min(100,remaining()));checkDeadline();
    report.recoveryMs=performance.now()-recoveryStart;
    report.status='passed-fixture-only';
  } catch {
    // No reflected payloads, credentials, identities or raw exception text.
    report.failure='recovery fixture did not complete';
  } finally {
    // Snapshot availability before our own cleanup removes every route.
    const missing=new Set(bodies.filter((b,i)=>{
      const route=connector?.routes.get(b),server=connector?.servers.get(endpoints[i%config.adapters]?.id);
      return !completed.has(b)||!server?.ready||route?.server!==server.id||route?.generation!==server.generation;
    }));
    clearTimeout(timer);connector?.stop();
    for(const fn of cleanup.reverse())await fn();
    const applications=endpoints.flatMap(e=>e.applications),counts=new Map();
    for(const m of applications)counts.set(m.id,(counts.get(m.id)??0)+1);
    report.adapterApplications=applications.length;
    report.uncertainApplications=counts.get(uncertainId)??0;
    report.uncertainReplays=Math.max(0,report.uncertainApplications-1);
    report.freshApplications=applications.filter(m=>freshIds.has(m.id)).length;
    report.duplicateApplications=[...counts.values()].reduce((n,c)=>n+Math.max(0,c-1),0);
    report.completed=completed.size;report.missingHelpers=missing.size;
    report.wallMs=performance.now()-start;
    if(recoveryStart!==undefined&&report.recoveryMs===null)report.recoveryMs=performance.now()-recoveryStart;
    if(report.missingHelpers||report.failedProbes||report.duplicateApplications||report.uncertainApplications!==1||
      report.freshApplications!==config.size||report.adapterApplications!==config.size+1||freshIds.size!==config.size){
      report.status='failed';report.failure='recovery fixture did not complete';
    }
  }
  return report;
}

export function parseArgs(args) {
  const options={},keys={'--size':'size','--adapters':'adapters','--timeout-ms':'timeoutMs'};
  for(let i=0;i<args.length;i+=2){
    const key=keys[args[i]],raw=args[i+1];
    if(!Object.hasOwn(keys,args[i])||Object.hasOwn(options,key)||!raw||!/^\d+$/.test(raw))throw Error('invalid arguments');
    options[key]=Number(raw);
  }
  return parameters(options);
}

if(process.argv[1]===new URL(import.meta.url).pathname){
  try {
    const report=await runRecovery(parseArgs(process.argv.slice(2)));
    console.log(JSON.stringify(report,null,2));
    if(report.status!=='passed-fixture-only')process.exitCode=1;
  }catch{console.error('Use --size N --adapters N --timeout-ms N; loopback socket fixture only.');process.exitCode=2;}
}
