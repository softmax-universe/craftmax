// Private disposable wire fixture. This is not an AIDE/Paper capacity benchmark.
import {performance} from 'node:perf_hooks';
import {setTimeout as sleep} from 'node:timers/promises';
import {readdir,readFile} from 'node:fs/promises';
import {availableParallelism} from 'node:os';
import {Connector} from '../../connector/index.mjs';
import {endpoint,until} from '../../connector/test/endpoint.mjs';
import {FakeAdapter,FakeOwner} from '../../evals/owner/fake.mjs';
import {PERSONAS,personaScript} from '../../evals/personas.mjs';
import {Metrics,observeConnector} from '../metrics/metrics.mjs';
import {ArrivalProfile,arrivalParameters} from './arrival-profile.mjs';

export function parameters({size=3000,rounds=5,intervalMs=1000,adapters=3,profile,...profileOptions}={}) {
  for(const [key,value,max] of [['size',size,3000],['rounds',rounds,3600],['intervalMs',intervalMs,60000],['adapters',adapters,16]])
    if(!Number.isSafeInteger(value)||value<1||value>max)throw Error(`invalid ${key}`);
  if(adapters>size)throw Error('adapters exceeds size');
  if(profile!==undefined&&profile!=='arrival')throw Error('invalid profile');
  if(profile===undefined&&Object.keys(profileOptions).length)throw Error('invalid profile options');
  return {size,rounds,intervalMs,adapters,...(profile==='arrival'?{profile,...arrivalParameters(profileOptions)}:{})};
}

export async function resourceSample(start) {
  let handles=null;
  try {handles=(await readdir('/proc/self/fd')).length;} catch(error) {if(error.code!=='ENOENT')throw error;}
  return {elapsedMs:performance.now()-start,...process.memoryUsage(),openFds:handles};
}

// Maximum one round retained. Test-only endpoint capture arrays are cleared each round.
// A single loopback socket per adapter; at most one outstanding probe per body.
export async function runFleet(options={}, {beforeRound=()=>{}}={}) {
  const config=parameters(options), {size,rounds,intervalMs,adapters}=config;
  if(config.profile==='arrival')return runArrivalFleet(config,{beforeRound});
  const start=performance.now(),cpu=process.cpuUsage(),cleanup=[];
  const report={version:1,scope:'wire-fake owner input -> Connector -> scripted mc.stop receipt; no mind, model, AIDE, Paper or physical work',
    config,connectorMinIntervalMs:1,clock:'wall; interval is a test load interval, not simulated minutes',
    node:process.version,availableParallelism:availableParallelism(),expected:size*rounds,
    ownerInputs:0,heard:0,probes:0,completed:0,failed:0,adapterApplications:0,
    samples:[],rounds:[],acceptance:{'T-LOAD-fleet':'not-proven','T-SOAK-24h':'not-run','T-LOAD-recovery':'not-run'}};
  let connector,observed;
  report.samples.push(await resourceSample(start));
  try {
    const fake=new FakeAdapter(),personas=Object.keys(PERSONAS);
    const owners=Array.from({length:size},(_,i)=>new FakeOwner(fake,`load-${i}`,PERSONAS[personas[i%personas.length]]));
    await Promise.all(owners.map(o=>o.logOn()));
    const bodies=owners.map(o=>fake.state(o.id).helper);
    if(new Set(bodies).size!==size)throw Error('synthetic helper identity collision');
    const byBody=new Map(owners.map(o=>[fake.state(o.id).helper,fake.state(o.id)]));
    const appeared=JSON.parse(await readFile(new URL('../../spec/v0.1/examples/valid/event.body.appeared.json',import.meta.url))).message;
    const shards=Array.from({length:adapters},()=>[]);
    bodies.forEach((b,i)=>shards[i%adapters].push(b));
    const endpoints=[];
    for(let i=0;i<adapters;i++)endpoints.push(await endpoint({after:fn=>cleanup.push(fn)},{id:`load-${i}`,bodies:shards[i]}));
    for(const e of endpoints)e.announce=(ws,body)=>{
      const state=byBody.get(body),event=structuredClone(appeared);
      Object.assign(event.params,{body,seq:++ws.seq,at:Date.now()});
      Object.assign(event.params.data.owner,{player:state.player,data_class:state.dataClass});
      ws.send(JSON.stringify(event));
    };
    const metrics=new Metrics({servers:endpoints.map(e=>e.id)});
    connector=new Connector({servers:endpoints.map(e=>e.config),maxPending:16,minIntervalMs:1,random:()=>0});
    observed=observeConnector(connector,(id,kind)=>metrics.scope(id,kind),{localScope:metrics.scope('load-0','unknown'),kindFor:()=> 'allay'});
    let heardRound=new Map(),foreign=false;
    connector.on('notification',({server,message})=>{
      if(message.method!=='mc.heard')return;
      const key=message.params.body;
      heardRound.set(key,(heardRound.get(key)??0)+1);
      report.heard++;
      const expectedOwner=byBody.get(key);
      if(connector.routes.get(key)?.server!==server||!expectedOwner||
        message.params.data.player!==expectedOwner.player||message.params.data.data_class!==expectedOwner.dataClass)foreign=true;
    });
    connector.start();await until(()=>connector.routes.size===size,10000);
    for(const e of endpoints){e.messages.length=0;e.applications.length=0;}
    report.samples.push(await resourceSample(start));
    for(let round=0;round<rounds;round++) {
      if(round)await sleep(intervalMs);
      await beforeRound({round,connector,endpoints});
      const roundStart=performance.now();heardRound=new Map();
      const beforeSeq=fake.seq;
      for(let i=0;i<size;i++) {
        const script=personaScript(personas[i%personas.length]);
        await owners[i].say(script.steps[1+round%(script.steps.length-1)].args);
        report.ownerInputs++;
        const event=structuredClone(fake.events.at(-1));
        const e=endpoints[i%adapters];
        event.params.seq=++e.latest.seq;event.params.at=Date.now();
        e.latest.send(JSON.stringify(event));
      }
      if(fake.seq-beforeSeq!==size)throw Error('owner did not emit exactly one instruction');
      await until(()=>heardRound.size===size,10000);
      if(foreign||[...heardRound.values()].some(n=>n!==1))throw Error('duplicate heard event');
      let complete=0;
      // No model interprets the persona text: this fixed host probe tests only transport.
      const outcomes=(await Promise.all(shards.map(async shard=>{
        const results=[];
        for(const body of shard){
          // Each shard exclusively owns one connection. Wait on its actual
          // admission deadlines: timers may wake early, and the same body can
          // recur before its separate gap expires. Never retry a refused act.
          const server=connector.servers.get(connector.routes.get(body)?.server);
          let remaining;
          while((remaining=Math.max(server.lastSend+server.connectionGap,
            server.bodyNext.get(body)??-Infinity)-connector.options.now())>0)
            await sleep(Math.ceil(remaining));
          report.probes++;
          const out=await observed.act('mc.stop',body);
          const ok=out.source==='adapter'&&out.result.status==='done'&&out.result.code==='stopped';
          if(ok){complete++;report.completed++;}else report.failed++;
          results.push(ok);
        }
        return results;
      }))).flat();
      const applications=endpoints.reduce((n,e)=>n+e.applications.length,0);
      report.adapterApplications+=applications;
      report.rounds.push({round,heard:heardRound.size,completed:complete,adapterApplications:applications,elapsedMs:performance.now()-roundStart});
      report.samples.push(await resourceSample(start));
      for(const e of endpoints){e.messages.length=0;e.applications.length=0;}
      if(outcomes.some(ok=>!ok)||applications!==size)throw Error('incomplete probe round');
    }
    report.retainedOwnerEvents=fake.events.length;
    report.routes=connector.routes.size;
    observed.refresh();report.metrics=metrics.text();
    if(report.completed!==report.expected||report.heard!==report.expected||report.routes!==size)throw Error('incomplete population');
    report.status='passed-fixture-only';
  } catch(error) {
    // Do not print arbitrary reflected endpoint payloads or credentials.
    report.status='failed';report.failure=error.message.startsWith('invalid ')?error.message:'fleet fixture did not complete';
  } finally {
    observed?.close();connector?.stop();
    for(const fn of cleanup.reverse())await fn();
    const used=process.cpuUsage(cpu);
    report.wallMs=performance.now()-start;report.cpuUserMs=used.user/1000;report.cpuSystemMs=used.system/1000;
    report.samples.push(await resourceSample(start));
  }
  return report;
}

// Arrival mode uses absolute owner deadlines, not receipt-paced rounds. Each
// adapter has at most one in-flight input/probe, with no retry or deferred queue.
async function runArrivalFleet(config,{beforeRound}) {
  const {size,adapters}=config,profile=new ArrivalProfile(config);
  const start=performance.now(),cpu=process.cpuUsage(),cleanup=[];
  const report={version:1,scope:'synthetic open-loop owner input -> Connector -> scripted mc.stop receipt; no mind, model, AIDE, Paper or physical work',
    config,clock:'monotonic wall clock; absolute schedule starts after socket handshake',expected:profile.stats.scheduled,
    ownerInputs:0,heard:0,clicked:0,probes:0,completed:0,failed:0,adapterApplications:0,samples:[],
    acceptance:{'T-LOAD-fleet':'not-proven','T-SOAK-24h':'not-run','T-LOAD-recovery':'not-run'}};
  let connector,observed,epoch;
  const pending=new Map(),tasks=new Set();
  report.samples.push(await resourceSample(start));
  try {
    const fake=new FakeAdapter(),personas=Object.keys(PERSONAS);
    const owners=Array.from({length:size},(_,i)=>new FakeOwner(fake,`load-${i}`,PERSONAS[personas[i%personas.length]]));
    const bodies=owners.map(o=>fake.state(o.id).helper);
    if(new Set(bodies).size!==size)throw Error('synthetic helper identity collision');
    const byBody=new Map(bodies.map((body,i)=>[body,i]));
    const appeared=JSON.parse(await readFile(new URL('../../spec/v0.1/examples/valid/event.body.appeared.json',import.meta.url))).message;
    const endpoints=[];
    for(let i=0;i<adapters;i++)endpoints.push(await endpoint({after:fn=>cleanup.push(fn)},{id:`load-${i}`,bodies:[]}));
    const metrics=new Metrics({servers:endpoints.map(e=>e.id)});
    connector=new Connector({servers:endpoints.map(e=>e.config),maxPending:16,minIntervalMs:1,random:()=>0});
    observed=observeConnector(connector,(id,kind)=>metrics.scope(id,kind),{localScope:metrics.scope('load-0','unknown'),kindFor:()=> 'allay'});
    let foreign=false;
    connector.on('notification',({server,message})=>{
      if(!['mc.heard','mc.clicked'].includes(message.method))return;
      const body=message.params.body,i=byBody.get(body),state=i===undefined?null:fake.state(owners[i].id),input=pending.get(i%adapters);
      if(!state||input?.owner!==i||input.received||connector.routes.get(body)?.server!==server||
        message.params.data.player!==state.player||message.params.data.data_class!==state.dataClass||
        message.method!==(input.kind==='click'?'mc.clicked':'mc.heard')){foreign=true;return;}
      input.received=true;report.heard++;if(input.kind==='click')report.clicked++;
    });
    connector.start();await until(()=>[...connector.servers.values()].every(s=>s.ready),10000);
    await beforeRound({round:0,connector,endpoints});
    epoch=performance.now();
    const callbacks={
      arrive:i=>{
        // FakeOwner changes state synchronously before returning its promise.
        owners[i].logOn();
        const state=fake.state(owners[i].id),event=structuredClone(appeared),e=endpoints[i%adapters];
        Object.assign(event.params,{body:bodies[i],seq:++e.latest.seq,at:Date.now()});
        Object.assign(event.params.data.owner,{player:state.player,data_class:state.dataClass});
        e.latest.send(JSON.stringify(event));
      },
      depart:i=>{owners[i].logOff();endpoints[i%adapters].gone(endpoints[i%adapters].latest,bodies[i]);},
      emit:input=>{
        const i=input.owner,shard=i%adapters,e=endpoints[shard],server=connector.servers.get(e.id);
        if(pending.has(shard)||!server.ready||Math.max(server.lastSend+server.connectionGap,
          server.bodyNext.get(bodies[i])??-Infinity)>connector.options.now())return false;
        pending.set(shard,input);
        const task=(async()=>{
          try {
            const before=fake.seq;
            let emitted;
            if(input.kind==='click')emitted=owners[i].clickHelper({helper:bodies[i]});
            else {
              const script=personaScript(personas[i%personas.length]);
              emitted=owners[i].say(script.steps[1+input.ordinal%(script.steps.length-1)].args);
            }
            if(fake.seq!==before+1)throw Error('owner input emission mismatch');
            // Each input owns the event object before any subsequent timer wake.
            const event=structuredClone(fake.events.at(-1));
            await emitted;
            event.params.seq=++e.latest.seq;event.params.at=Date.now();
            e.latest.send(JSON.stringify(event));report.ownerInputs++;
            await until(()=>input.received,10000);
            // Departure never creates a later act. A terminal receipt for an
            // already admitted act can still settle after departure.
            if(performance.now()-epoch>=profile.owners[i].depart)throw Error('departed before probe');
            report.probes++;
            const out=await observed.act('mc.stop',bodies[i]);
            if(out.source==='adapter'&&out.result.status==='done'&&out.result.code==='stopped')report.completed++;
            else report.failed++;
          }catch {report.failed++;}
          finally {pending.delete(shard);}
        })();
        tasks.add(task);task.finally(()=>tasks.delete(task));
        return true;
      }
    };
    while(Number.isFinite(profile.nextAt())){
      const delay=profile.nextAt()-(performance.now()-epoch);
      if(delay>0)await sleep(Math.ceil(delay));
      profile.advance(performance.now()-epoch,callbacks);
      for(const e of endpoints){report.adapterApplications+=e.applications.length;e.messages.length=0;e.applications.length=0;}
    }
    await Promise.all(tasks);
    await until(()=>connector.routes.size===0,10000);
    for(const e of endpoints)report.adapterApplications+=e.applications.length;
    report.retainedOwnerEvents=fake.events.length;report.routes=connector.routes.size;
    observed.refresh();report.metrics=metrics.text();
    if(foreign||report.failed||report.ownerInputs!==profile.stats.emitted||report.heard!==report.ownerInputs||
      report.completed!==report.ownerInputs||report.adapterApplications!==report.probes)throw Error('incomplete input delivery');
    report.status='passed-fixture-only';
  }catch {report.status='failed';report.failure='arrival fixture did not complete';}
  finally {
    report.workload={...profile.stats,expectedActiveAtEnd:profile.owners.filter(o=>o.arrive<=profile.endMs&&profile.endMs<o.depart).length,endMs:profile.endMs,
      retainedScheduleEntries:profile.owners.length,maxInFlight:config.adapters};
    observed?.close();connector?.stop();
    await Promise.all(tasks);
    for(const fn of cleanup.reverse())await fn();
    const used=process.cpuUsage(cpu);
    report.wallMs=performance.now()-start;report.cpuUserMs=used.user/1000;report.cpuSystemMs=used.system/1000;
    report.samples.push(await resourceSample(start));
  }
  return report;
}

export function parseArgs(args) {
  const options={};
  const keys={'--size':'size','--rounds':'rounds','--interval-ms':'intervalMs','--adapters':'adapters',
    '--profile':'profile','--arrival-ms':'arrivalMs','--max-batch':'maxBatch','--max-late-ms':'maxLateMs','--click-percent':'clickPercent'};
  for(let i=0;i<args.length;i+=2){
    const key=keys[args[i]],raw=args[i+1];
    if(!Object.hasOwn(keys,args[i])||Object.hasOwn(options,key)||!raw||
      (key==='profile'?raw!=='arrival':!/^\d+$/.test(raw)))throw Error('invalid fleet arguments');
    options[key]=key==='profile'?raw:Number(raw);
  }
  return parameters(options);
}

if(process.argv[1]===new URL(import.meta.url).pathname) {
  try {
    const result=await runFleet(parseArgs(process.argv.slice(2)));
    console.log(JSON.stringify(result,null,2));
    if(result.status!=='passed-fixture-only')process.exitCode=1;
  }catch {console.error('Invalid fleet arguments; use --size N [--rounds N --interval-ms N --adapters N]. No soak/recovery acceptance yet.');process.exitCode=2;}
}
