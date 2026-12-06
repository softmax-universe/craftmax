// Real Paper refusals, not invented task receipts or fixture-only callbacks.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir,homedir} from 'node:os';
import {productFixture} from './product-fixture.mjs';
import {joinOwner} from '../../driver/src/owner.mjs';
import {until,sleep} from '../../driver/conformance/fixture.mjs';
import {blockViews,handViews} from '../../driver/conformance/blocks-fixture.mjs';
import {stuckCapture} from '../replay/stuck-capture.mjs';
const rows=file=>{try{return fs.readFileSync(file,'utf8').split('\n').filter(Boolean).map(JSON.parse);}catch(e){if(e.code==='ENOENT')return [];throw e;}};
export const stuckLine='I cannot safely move that block. Please choose a clear route or placement.';
export function productStuckSession(story,{dataClass='minor',replayPath}={}){
 const capture=stuckCapture(replayPath);
 const cleanup=[];let preparation,closed=false;
 const run=async signal=>{
  assert.equal(story.id,'US-OWN-15');signal.throwIfAborted();
  const dir=fs.mkdtempSync(path.join(tmpdir(),'product-stuck-')),trace=path.join(dir,'wire.jsonl'),previous=process.env.CRAFTMAX_KIT_TRACE;
  cleanup.push(()=>{if(previous===undefined)delete process.env.CRAFTMAX_KIT_TRACE;else process.env.CRAFTMAX_KIT_TRACE=previous;fs.rmSync(dir,{recursive:true,force:true});});
  process.env.CRAFTMAX_KIT_TRACE=trace;
  const f=await productFixture({after:fn=>cleanup.push(fn)},{dataClass});
  const witness=await joinOwner({host:process.env.MC_HOST??'127.0.0.1',port:Number(process.env.MC_PORT??25665),username:'StoryWitness',signal});cleanup.push(()=>witness.quit());
  await f.r.run('gamemode creative StoryWitness');await f.r.run('tp StoryWitness -2 78 -2');
  const messages=[],foreign=[];f.o.bot.on('messagestr',line=>messages.push(line));witness.bot.on('messagestr',line=>foreign.push(line));
  const auditFile=process.env.CRAFTMAX_ACTION_LOG??path.join(process.env.CRAFTMAX_STATE??path.join(homedir(),'.cache/craftmax/server'),'paper/plugins/CraftmaxAdapter/actions.jsonl');
  const baseline=rows(auditFile).length;
  // Destinations beyond the owner's real chunk claim cause actual normal server
  // not_in_claim refusals. Two DISTINCT failed routes; the failed route is banned.
  const from={x:32,y:78,z:0},to={x:4,y:79,z:2};
  await f.r.run('setblock 4 78 2 stone');
  await f.r.run('forceload add 64 64 80 80');cleanup.push(()=>f.r.run('forceload remove 64 64 80 80'));
  await sleep(500);assert.match(await f.r.run('clone -4 77 -4 7 80 4 64 77 64 replace force'),/cloned/);
  let calls=0;
  const host=await f.session.createMindHost(f.body,{observeTransition:capture.observeTransition,replan:async request=>{
   calls++;assert.equal(request.purpose,'move-block-replan');
   const p=JSON.parse(request.prompt);assert.equal(p.failure.reason.code,'not_in_claim');assert.equal(p.banned.length,1);
   return {plan:[{kind:'mc.goto',payload:{x:33,y:78,z:0,r:1}},
    {kind:'mc.dig',payload:{...from,expectedBlock:'minecraft:dirt'}},
    {kind:'mc.goto',payload:{...to,r:1}},{kind:'mc.place',payload:{...to,block:'minecraft:dirt'}}]};
  }});
  assert.deepEqual(f.session.triage(),[]);
  const result=await host.start({id:'product-stuck',kind:'move-block',params:{from,to,block:'minecraft:dirt'}});
  assert.equal(result.status,'needs-help');await until(()=>messages.includes(`${f.data.name}: ${stuckLine}`));await sleep(500);
  const d=host.diagnostics();assert.equal(d.replan_attempts,1);assert.equal(d.failures.length,2);assert.equal(calls,1);
  assert.deepEqual(d.failures.map(f=>f.reason.code),['not_in_claim','not_in_claim']);
  assert.equal(f.session.triage().length,1);const triage=f.session.triage()[0];assert.equal(triage.body,f.body);assert.equal(triage.job_id,'product-stuck');assert.equal(triage.named_help,'move-block.help');
  assert.deepEqual(messages.filter(l=>l.startsWith(`${f.data.name}: `)),[`${f.data.name}: ${stuckLine}`]);assert.deepEqual(foreign.filter(l=>l.startsWith(`${f.data.name}: `)),[]);
  await handViews(f,null);
  for(let x=-4;x<=7;x++)for(let y=77;y<=80;y++)for(let z=-4;z<=4;z++)await blockViews(f,{x,y,z},y===77||x===4&&y===78&&z===2?'minecraft:stone':'minecraft:air');
  assert.match(await f.r.run('execute if blocks -4 77 -4 7 80 4 64 77 64 all'),/Test passed/);
  const noDrops=await f.r.run('execute if entity @e[type=item,x=-8,y=77,z=-8,dx=16,dy=10,dz=16]');assert.match(noDrops,/Test failed/);
  const all=rows(trace),sent=all.filter(r=>r.direction==='out'&&r.message.params?.body===f.body),audit=rows(auditFile).slice(baseline);
  assert.deepEqual(sent.map(r=>r.message.method),['mc.goto','mc.stop','mc.goto','mc.stop','mc.reply']);
  for(const s of sent){const receipts=all.filter(r=>r.direction==='in'&&r.message.id===s.message.id&&r.message.result),records=audit.filter(r=>(r.id??r.action?.id)===s.message.id);assert.equal(receipts.length,1);assert.equal(records.length,1);assert.deepEqual(records[0].result,receipts[0].message.result);}
  const text=sent.at(-1);assert.equal(text.message.params.args.text,stuckLine);
  const shown=all.find(r=>r.direction==='in'&&r.message.id===text.message.id&&r.message.result).message.result;assert.equal(shown.code,'shown');assert.equal(shown.evidence.shown,stuckLine);
  assert.deepEqual(f.c.violations,[]);assert.equal(f.session.fault,null);assert.equal(f.o.lastError,null);assert.equal(witness.lastError,null);
  signal.throwIfAborted();
  return {wire:{product:true,failedPredictions:2,replans:calls,stops:2,shown:1,triage:1,violations:0},owner:{namedHelp:true,private:true,worldExact:true,handEmpty:true},server:{auditMatches:true,worldUnchanged:true,noDrops:true}};
 };
 return {async collect(step,{signal}){if(closed)throw Error('stuck story closed');preparation??=run(signal);return (await preparation)[step.view];},async close(){closed=true;try{await preparation;}catch{}
  const errors=[];for(const fn of cleanup.reverse()){try{await fn();}catch(error){errors.push(error);}}
  try{capture.finish();}catch(error){errors.push(error);}
  if(errors.length)throw new AggregateError(errors,'stuck story cleanup/capture failed');
 },replay:()=>capture.info()};
}
