// Real owner presence -> product away policy -> shipped last-hop/text custody.
import assert from 'node:assert/strict';
import {productAwayCapture} from '../replay/product-away.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir,homedir} from 'node:os';
import {once} from 'node:events';
import {productFixture} from './product-fixture.mjs';
import mineflayer from 'mineflayer';
import {joinOwner,Owner,MC_VERSION} from '../../driver/src/owner.mjs';
import {owner,command,until,sleep} from '../../driver/conformance/fixture.mjs';
import {blockViews,handViews} from '../../driver/conformance/blocks-fixture.mjs';
import {ownerChest} from '../../driver/conformance/haul-owner-fixture.mjs';
const rows=file=>{try{return fs.readFileSync(file,'utf8').split('\n').filter(Boolean).map(JSON.parse);}catch(e){if(e.code==='ENOENT')return [];throw e;}};
export function productAwaySession(story,{dataClass='minor',replayPath}={}){
 const capture=productAwayCapture(replayPath);
 const cleanup=[];let preparation,closed=false,stage='setup',diagnostic=()=>({});
 const run=async signal=>{
  assert.equal(story.id,'US-OWN-17');signal.throwIfAborted();
  const dir=fs.mkdtempSync(path.join(tmpdir(),'product-away-')),trace=path.join(dir,'wire.jsonl'),previous=process.env.CRAFTMAX_KIT_TRACE;
  cleanup.push(()=>{if(previous===undefined)delete process.env.CRAFTMAX_KIT_TRACE;else process.env.CRAFTMAX_KIT_TRACE=previous;fs.rmSync(dir,{recursive:true,force:true});});process.env.CRAFTMAX_KIT_TRACE=trace;
  const f=await productFixture({after:fn=>cleanup.push(fn)},{dataClass});
  await command(f.o,'/helper away on','away on');
  // Wait for the authenticated setting, not the command string.
  await f.c.next(m=>m.method==='mc.state'&&m.params.body===f.body&&m.params.data.owner.away_work==='on');
  const witness=await joinOwner({host:process.env.MC_HOST??'127.0.0.1',port:Number(process.env.MC_PORT??25665),username:'AwayWitness',signal});cleanup.push(()=>witness.quit());
  await f.r.run('gamemode creative AwayWitness');await f.r.run('tp AwayWitness 0 78 3');
  const foreign=[];witness.bot.on('messagestr',l=>foreign.push(l));
  const auditFile=process.env.CRAFTMAX_ACTION_LOG??path.join(process.env.CRAFTMAX_STATE??path.join(homedir(),'.cache/craftmax/server'),'paper/plugins/CraftmaxAdapter/actions.jsonl'),baseline=rows(auditFile).length;
  const source={x:-6,y:78,z:7},block='minecraft:oak_planks';
  await f.r.run('setblock -6 78 7 chest');await f.r.run('data merge block -6 78 7 {Items:[{Slot:0b,id:"minecraft:oak_planks",count:12}]}');
  const host=await f.session.createAwayBuildHost(f.body,{observeTransition:capture.observeTransition});
  diagnostic=()=>({state:host.snapshot(),sent:rows(trace).filter(r=>r.direction==='out').map(r=>r.message.method)});
  const work=host.start({kind:'build',params:{source,shape:'floor',origin:{x:0,y:78,z:0},size:{width:2,depth:1},block}});
  stage='departure';const ended=once(f.o.bot,'end',{signal:AbortSignal.timeout(10000)});f.o.quit();await ended;
  await until(()=>host.snapshot().policy.online===false);
  stage='work';await work;await host.flush();assert.equal(host.snapshot().core.job.status,'done');
  assert.equal(host.snapshot().policy.online,false,'job must complete while owner remains offline');
  assert.equal(host.snapshot().core.job.completed.length,2);
  const offline=rows(trace).filter(r=>r.direction==='out'&&r.message.params?.body===f.body);
  assert.equal(offline.filter(r=>r.message.method==='mc.reply').length,0,'no queued offline completion text');
  stage='offline grading';const view={...f,o:witness,ownerName:'AwayWitness'};
  for(let x=0;x<2;x++)await blockViews(view,{x,y:78,z:0},block);
  await handViews(view,null);await ownerChest(view,source,[{slot:0,item:block,count:10}]);
  assert.match(await f.r.run('data get block -6 78 7 Items[{Slot:0b}].count'),/: 10$/);
  let returnedAt,shownAt;const lines=[],summary='Build complete: 2 / 2 cells verified.';
  const observe=ev=>{const m=JSON.parse(typeof ev.data==='string'?ev.data:Buffer.from(ev.data).toString('utf8'));
   if(m.method==='mc.state'&&m.params.body===f.body&&m.params.data.owner.online)returnedAt??=performance.now();};
  f.session.connector.ws.addEventListener('message',observe);cleanup.push(()=>f.session.connector.ws.removeEventListener('message',observe));
  // Register the client before login's first live owner-state notification.
  stage='return';
  const returningBot=mineflayer.createBot({host:process.env.MC_HOST??'127.0.0.1',port:Number(process.env.MC_PORT??25665),username:'Owner',version:MC_VERSION,auth:'offline',hideErrors:false});
  const returning=new Owner(returningBot);cleanup.push(()=>returning.quit());f.o=returning;
  returningBot.on('messagestr',l=>{if(l.startsWith(`${f.data.name}: `)){lines.push(l);shownAt??=performance.now();}});
  // Capture from socket creation, not after spawn: login can authorize the
  // summary before joinOwner()/owner() resolves. Never lose that real display.
  await once(returningBot,'spawn',{signal:AbortSignal.timeout(10000)});
  await until(()=>returnedAt!==undefined);
  await until(()=>lines.includes(`${f.data.name}: ${summary}`),5000);await host.flush();await sleep(1200);
  assert.equal(lines.length,1);assert.equal(host.snapshot().policy.summary.status,'shown');
  assert.ok(shownAt>=returnedAt&&shownAt-returnedAt<=5000,`return summary latency ${shownAt-returnedAt}ms`);
  // Audit/wire timestamp measure includes owner client joining. Use actual first
  // inbound owner-online notification retained by the trace.
  const all=rows(trace);
  const text=all.filter(r=>r.direction==='out'&&r.message.params?.body===f.body&&r.message.method==='mc.reply');assert.equal(text.length,1);
  const sent=all.filter(r=>r.direction==='out'&&r.message.params?.body===f.body),audit=rows(auditFile).slice(baseline);
  const shown=all.find(r=>r.direction==='in'&&r.message.id===text[0].message.id&&r.message.result).message.result;
  assert.equal(shown.code,'shown');assert.equal(shown.evidence.shown,summary);
  for(const s of sent){const receipts=all.filter(r=>r.direction==='in'&&r.message.id===s.message.id&&r.message.result),records=audit.filter(r=>(r.id??r.action?.id)===s.message.id);assert.equal(receipts.length,1);assert.equal(records.length,1);assert.deepEqual(records[0].result,receipts[0].message.result);assert.equal(receipts[0].message.result.status,'done');}
  assert.deepEqual(foreign.filter(l=>l.startsWith(`${f.data.name}: `)),[]);
  for(let x=-2;x<=2;x++)for(let z=-2;z<=2;z++)await blockViews({...f,o:returning},{x,y:78,z},z===0&&x>=0&&x<2?block:'minecraft:air');
  await handViews({...f,o:returning},null);
  const noDrops=await f.r.run('execute if entity @e[type=item,x=-8,y=77,z=-8,dx=16,dy=10,dz=16]');assert.match(noDrops,/Test failed/);
  assert.deepEqual(f.c.violations,[]);assert.equal(f.session.fault,null);signal.throwIfAborted();
  return {wire:{product:true,verified:2,total:2,offlineReplies:0,modelCalls:0,summaries:1,violations:0},owner:{displays:1,withinFiveSeconds:true,exactProgress:true,private:true},server:{exactCells:2,conservedItems:12,noDrops:true,auditMatches:true}};
 };
 return {async collect(step,{signal}){if(closed)throw Error('away story closed');preparation??=run(signal).catch(e=>{throw Error(`${e.message} at ${stage}: ${JSON.stringify(diagnostic())}`);});return (await preparation)[step.view];},async close(){closed=true;try{await preparation;}catch{}const errors=[];for(const fn of cleanup.reverse()){try{await fn();}catch(e){errors.push(e);}}
  try{capture.finish();}catch(e){errors.push(e);}
  if(errors.length)throw new AggregateError(errors,'away cleanup/capture failed');},replay:()=>capture.info()};
}
