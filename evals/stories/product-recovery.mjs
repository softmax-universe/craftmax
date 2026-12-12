// Real shipped host in killed/replaced processes; no saved reducer/outbox replay.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir,homedir} from 'node:os';
import {fork,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {once} from 'node:events';
import {productFixture} from './product-fixture.mjs';
import {AgentSession} from '../../driver/src/agent-session.mjs';
import {FaultProxy} from '../../driver/src/faultproxy.mjs';
import {endpointConfig} from '../../driver/src/client.mjs';
import {owner,rcon,until,sleep} from '../../driver/conformance/fixture.mjs';
import {blockViews,handViews} from '../../driver/conformance/blocks-fixture.mjs';
import {ownerChest} from '../../driver/conformance/haul-owner-fixture.mjs';
import {recoveryCapture} from '../replay/recovery-capture.mjs';
import {readStoryWireTrace} from './story-wire-trace.mjs';
import {retainPositiveObservation} from './positive-observation.mjs';
const rows=file=>{try{return fs.readFileSync(file,'utf8').split('\n').filter(Boolean).map(JSON.parse);}catch(e){if(e.code==='ENOENT')return [];throw e;}};
export function productRecoverySession(story,{dataClass='minor',replayPath}={}){
 const capture=recoveryCapture(replayPath);
 const cleanup=[];let preparation,closed=false,stage='setup';
 const run=async signal=>{
  assert.equal(story.id,'US-OWN-18');assert.ok(process.env.CRAFTMAX_STATE,'restarts require an explicitly owned disposable Paper state');signal.throwIfAborted();
  const dir=fs.mkdtempSync(path.join(tmpdir(),'product-recovery-')),trace=path.join(dir,'wire.jsonl'),previous=process.env.CRAFTMAX_KIT_TRACE;
  cleanup.push(()=>{if(previous===undefined)delete process.env.CRAFTMAX_KIT_TRACE;else process.env.CRAFTMAX_KIT_TRACE=previous;fs.rmSync(dir,{recursive:true,force:true});});
  // Only serial runtime children write/rotate this journal; grading requests
  // were excluded by PID already and must not race a child's chunk rename.
  process.env.CRAFTMAX_KIT_TRACE='';
  const f=await productFixture({after:fn=>cleanup.push(fn)},{dataClass}),limit=f.c.hello.limits.reply_chars[dataClass];
  await f.r.run('tp Owner -6 78 -6');
  const ep=endpointConfig(),proxy=await new FaultProxy({upstream:ep.url,tls:ep.tls}).start();cleanup.push(()=>proxy.close());
  const auditFile=process.env.CRAFTMAX_ACTION_LOG??path.join(process.env.CRAFTMAX_STATE??path.join(homedir(),'.cache/craftmax/server'),'paper/plugins/CraftmaxAdapter/actions.jsonl');
  const source={x:-6,y:78,z:7},block='minecraft:oak_planks',claim={min:{x:-24,y:77,z:-24},max:{x:24,y:89,z:24}};
  const cases=['uninterrupted','runtime-kill','connection-drop','server-restart'],reports=[],allLines=[];
  const observeOwner=()=>f.o.bot.on('messagestr',l=>{if(l.startsWith(`${f.data.name}: `))allLines.push(l);});observeOwner();
  const child=(mode,options)=>{
   const relay=capture.begin();
   const messages=[],p=fork(new URL('./product-recovery-child.mjs',import.meta.url),[f.body,mode,JSON.stringify({...options,...(relay?{captureDirectory:relay.directory}:{})})],{env:{...process.env,CRAFTMAX_PROXY_URL:proxy.url,CRAFTMAX_KIT_TRACE:trace},stdio:['ignore','pipe','pipe','ipc']});
   let stderr='';p.stderr.on('data',b=>{stderr+=b;});p.stdout.resume();p.on('message',m=>messages.push(m));
   const ended=once(p,'close').then(([code,signal])=>{relay?.close();return {code,signal,messages,stderr};});
   ended.catch(()=>{}); // teardown owns failure even if an earlier assertion exits
   cleanup.push(async()=>{if(p.exitCode===null&&p.signalCode===null){p.kill('SIGKILL');await ended;}});return {p,ended,messages};
  };
  for(const scenario of cases){
   stage=scenario;const startRow=readStoryWireTrace(trace).length,auditStart=rows(auditFile).length,lineStart=allLines.length;
   await f.r.run('fill 0 78 0 1 78 1 air');await f.r.run('setblock -6 78 7 chest');await f.r.run('data merge block -6 78 7 {Items:[{Slot:0b,id:"minecraft:oak_planks",count:12}]}');
   const options={admission:{claim,claimRevision:'disposable-owner-world-claim-v1',maxAgeMs:86400000},job:{kind:'build',params:{source,shape:'floor',origin:{x:0,y:78,z:0},size:{width:2,depth:2},block}}};
   let faulted=false;
   if(scenario!=='uninterrupted')proxy.rules=[{direction:'down',match:m=>m?.result?.status==='done'&&m.result.code==='placed',action:scenario==='runtime-kill'?'hold':'drop',key:'uncertain-place'}];
   f.session.close();
   const first=child('start',options);
   if(scenario==='uninterrupted')assert.equal((await first.ended).code,0,JSON.stringify(first.messages));
   else{
    await until(()=>proxy.events.some(e=>e.action===(scenario==='runtime-kill'?'hold':'drop')),30000);
    if(scenario==='runtime-kill'){first.p.kill('SIGKILL');const killed=await first.ended;assert.equal(killed.signal,'SIGKILL');}
    else {const lost=await first.ended;assert.equal(lost.code,1);assert.ok(lost.messages.some(m=>m.error),'real runtime observed lost connection');}
    faulted=true;proxy.rules=[];proxy.events=[];
    if(scenario==='server-restart'){
     const ended=once(f.o.bot,'end',{signal:AbortSignal.timeout(10000)});f.o.quit();await ended;f.session.close();f.r.close();
     for(const cmd of ['down','up'])await promisify(execFile)('bash',['demo/server.sh',cmd],{timeout:120000,env:process.env,maxBuffer:1048576});
     f.r=await rcon();f.o=await owner();observeOwner();
     f.e=await until(()=>f.o.entities('allay').find(e=>f.o.customName(e)===f.data.name));
    }
    await sleep(100);const fresh=child('resume',options),result=await fresh.ended;
    assert.equal(result.code,0,JSON.stringify(result));assert.ok(result.messages.some(m=>m.done&&m.snapshot.job.completed.length===4));
   }
   f.session=await new AgentSession().connect();const gradingSession=f.session;cleanup.push(()=>gradingSession.close());
   await until(()=>f.session.helpers.has(f.body));
   f.c={act:(op,body,args)=>f.session.request(op,body,args),get violations(){return f.session.connector.violations;}};
   await until(()=>allLines.length>lineStart);assert.deepEqual(allLines.slice(lineStart).filter(l=>l!==`${f.data.name}: resting while disconnected.`),[`${f.data.name}: Build complete: 4 / 4 cells verified.`]);
   // Independent client/server world plus full chest/hand/drops conservation.
   for(let x=-1;x<=2;x++)for(let z=-1;z<=2;z++)for(const y of [77,78])await blockViews(f,{x,y,z},y===77?'minecraft:stone':x>=0&&x<2&&z>=0&&z<2?block:'minecraft:air');
   await handViews(f,null);await ownerChest(f,source,[{slot:0,item:block,count:8}]);
   assert.deepEqual((await f.c.act('mc.query',f.body,{what:'inventory'})).result.evidence.inventory,[]);
   assert.match(await f.r.run('data get block -6 78 7 Items[{Slot:0b}].count'),/: 8$/);
   assert.match(await f.r.run('execute if entity @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]'),/Test failed/);
   const all=readStoryWireTrace(trace).slice(startRow),sent=all.filter(r=>r.pid!==process.pid&&r.direction==='out'&&r.message.params?.body===f.body),audit=rows(auditFile).slice(auditStart);
   const text=sent.filter(r=>r.message.method==='mc.reply');assert.equal(text.length,1);
   const shown=all.find(r=>r.direction==='in'&&r.message.id===text[0].message.id&&r.message.result)?.message.result;assert.equal(shown?.code,'shown');assert.equal(shown.evidence.shown,'Build complete: 4 / 4 cells verified.');
   const place=sent.filter(r=>r.message.method==='mc.place');assert.equal(place.length,4);assert.equal(new Set(place.map(r=>JSON.stringify(r.message.params.args))).size,4);
   for(const s of sent){const records=audit.filter(r=>(r.id??r.action?.id)===s.message.id);assert.equal(records.length,1);const receipt=all.find(r=>r.direction==='in'&&r.message.id===s.message.id&&r.message.result);if(receipt)assert.deepEqual(records[0].result,receipt.message.result);else assert.equal(records[0].result.code,'placed','only actual committed place receipt may be lost');}
   if(faulted){const pids=[...new Set(sent.map(r=>r.pid))],resumed=sent.filter(r=>r.pid===pids[1]);assert.equal(pids.length,2);assert.equal(resumed[0].message.method,'mc.stop');assert.equal(resumed[1].message.method,'mc.query');assert.deepEqual(resumed[1].message.params.args,{what:'inventory'});}
   retainPositiveObservation({trace,start:startRow,messages:allLines.slice(lineStart),limit,dataClass});
   assert.deepEqual(f.c.violations,[]);reports.push({scenario,placed:4,stock:8,hand:0,faulted});signal.throwIfAborted();
  }
  return {wire:{product:true,cases:4,runtimeKills:1,connectionDrops:1,serverRestarts:1,freshSummaries:4,violations:0},owner:{exactFeedback:true,worldMatchesUninterrupted:true,handEmpty:true},server:{auditMatches:true,conservedItems:12,uniquePlacements:4,noDrops:true}};
 };
 return {async collect(step,{signal}){if(closed)throw Error('recovery story closed');preparation??=run(signal).catch(e=>{throw Error(`${e.message} at ${stage}`);});return (await preparation)[step.view];},async close(){closed=true;try{await preparation;}catch{}
  const errors=[];for(const fn of cleanup.reverse()){try{await fn();}catch(e){errors.push(e);}}
  try{capture.finish();}catch(e){errors.push(e);}
  if(errors.length)throw new AggregateError(errors,'recovery cleanup/capture failed');
 },replay:()=>capture.info()};
}
