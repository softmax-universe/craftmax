// One-action progress lag proved against real world mutations with held receipts.
import assert from 'node:assert/strict';
import {ownerRepliesCapture} from '../replay/owner-replies-capture.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir,homedir} from 'node:os';
import {FaultProxy} from '../../driver/src/faultproxy.mjs';
import {productFixture} from './product-fixture.mjs';
import {until,sleep} from '../../driver/conformance/fixture.mjs';
import {blockViews,handViews} from '../../driver/conformance/blocks-fixture.mjs';
const rows=p=>{try{return fs.readFileSync(p,'utf8').split('\n').filter(Boolean).map(JSON.parse);}catch(e){if(e.code==='ENOENT')return [];throw e;}};
import {progressExpectations} from './product-progress-contract.mjs';
export function productProgressSession(story,{dataClass='minor',replayPath}={}){
 const capture=ownerRepliesCapture(replayPath);
 assert.equal(story.id,'US-OWN-09');const cleanup=[];let preparation,closed=false;
 const run=async signal=>{
  const previousPort=process.env.ADAPTER_PORT,previousTrace=process.env.CRAFTMAX_KIT_TRACE;
  const dir=fs.mkdtempSync(path.join(tmpdir(),'progress-story-')),trace=path.join(dir,'trace.jsonl');
  cleanup.push(()=>{if(previousPort===undefined)delete process.env.ADAPTER_PORT;else process.env.ADAPTER_PORT=previousPort;if(previousTrace===undefined)delete process.env.CRAFTMAX_KIT_TRACE;else process.env.CRAFTMAX_KIT_TRACE=previousTrace;fs.rmSync(dir,{recursive:true,force:true});});
  let digId,placeId;
  const proxy=new FaultProxy({upstream:`ws://${process.env.MC_HOST??'127.0.0.1'}:${previousPort??25680}`,rules:[
   {direction:'up',action:'delay',ms:0,repeat:true,match:m=>{if(m?.method==='mc.dig')digId=m.id;if(m?.method==='mc.place')placeId=m.id;return false;}},
   {direction:'down',action:'hold',key:'dig',match:m=>digId!==undefined&&m?.id===digId&&!!m.result},
   {direction:'down',action:'hold',key:'place',match:m=>placeId!==undefined&&m?.id===placeId&&!!m.result}
  ]});cleanup.push(()=>proxy.close());await proxy.start();
  process.env.ADAPTER_PORT=String(new URL(proxy.url).port);process.env.CRAFTMAX_KIT_TRACE=trace;
  const f=await productFixture({after:fn=>cleanup.push(fn)},{dataClass}),messages=[];f.o.bot.on('messagestr',line=>messages.push(line));
  const auditFile=path.join(process.env.CRAFTMAX_STATE??path.join(homedir(),'.cache/craftmax/server'),'paper/plugins/CraftmaxAdapter/actions.jsonl'),baseline=rows(auditFile).length;
  const from={x:4,y:78,z:0},to={x:4,y:79,z:2};
  await f.r.run('setblock 4 78 0 dirt');await f.r.run('setblock 4 78 2 stone');
  let calls=0;
  const host=await f.session.createOwnerRepliesHost(f.body,{observeTransition:capture.observeTransition,claim:{min:{x:-8,y:60,z:-8},max:{x:7,y:100,z:7}},allowed_blocks:['minecraft:dirt'],capabilities:['move-block'],port:{async dispatch(a){calls++;return {kind:'llm.reply',correlation_id:a.correlation_id,payload:{reply:{type:'job',kind:'move-block',params:{from:{position:from},to:{position:to},block:'minecraft:dirt',count:1}}}};}}});
  const status=async text=>{
   const before=messages.length;f.o.bot.chat('Pip, how\'s it going?');
   await until(()=>messages.slice(before).includes(`${f.data.name}: ${text}`),10000);
   assert.equal(calls,1,'status must not invoke the scripted model');
   const line=messages.slice(before).filter(s=>s.startsWith(`${f.data.name}: `));assert.deepEqual(line,[`${f.data.name}: ${text}`]);
  };
  f.o.bot.chat('Pip, move dirt from (4,78,0) to (4,79,2)');
  await until(()=>proxy.events.some(e=>e.action==='hold')&&!!host.snapshot(f.body).grounding.core.inFlight,30000);
  // A dig changed the world but no receipt crossed the proxy. Zero confirmed
  // digs is exactly one action behind independent vanilla + server evidence.
  await blockViews(f,from,'minecraft:air');await blockViews(f,to,'minecraft:air');
  assert.equal(host.snapshot(f.body).grounding.core.job.dug,false);
  await status('Blocks placed: 0/1; source dug: 0/1.');proxy.release('dig');
  await until(()=>proxy.events.filter(e=>e.action==='hold').length===2,30000);
  await blockViews(f,to,'minecraft:dirt');assert.equal(host.snapshot(f.body).grounding.core.job.dug,true);
  assert.notEqual(host.snapshot(f.body).grounding.core.job.status,'done');
  await status('Blocks placed: 0/1; source dug: 1/1.');proxy.release('place');
  await until(()=>host.snapshot(f.body).grounding.core.job.status==='done'&&messages.includes(`${f.data.name}: I moved the block.`),10000);
  await status('Blocks placed: 1/1; source dug: 1/1.');await host.flush();await sleep(300);signal.throwIfAborted();
  await handViews(f,null);
  const all=rows(trace),sent=all.filter(r=>r.direction==='out'&&r.message.params?.body===f.body),audit=rows(auditFile).slice(baseline);
  assert.deepEqual(sent.filter(r=>['mc.goto','mc.dig','mc.place'].includes(r.message.method)).map(r=>r.message.method),['mc.goto','mc.dig','mc.goto','mc.place']);
  const expectedLines=['I will move one block inside your claim.','Blocks placed: 0/1; source dug: 0/1.','Blocks placed: 0/1; source dug: 1/1.','I moved the block.','Blocks placed: 1/1; source dug: 1/1.'];
  assert.deepEqual(sent.filter(r=>r.message.method==='mc.reply').map(r=>r.message.params.args.text),expectedLines);
  assert.deepEqual(messages.filter(s=>s.startsWith(`${f.data.name}: `)),expectedLines.map(s=>`${f.data.name}: ${s}`));
  const statuses=sent.filter(r=>r.message.method==='mc.reply'&&r.message.params.args.text.startsWith('Blocks placed:'));
  assert.deepEqual(statuses.map(r=>r.message.params.args.text),['Blocks placed: 0/1; source dug: 0/1.','Blocks placed: 0/1; source dug: 1/1.','Blocks placed: 1/1; source dug: 1/1.']);
  for(const s of sent){const result=all.filter(r=>r.direction==='in'&&r.message.id===s.message.id&&r.message.result),a=audit.filter(r=>(r.id??r.action?.id)===s.message.id);assert.equal(result.length,1);assert.equal(a.length,1);assert.deepEqual(a[0].result,result[0].message.result);if(s.message.method==='mc.reply')assert.equal(result[0].message.result.evidence.shown,s.message.params.args.text);}
  assert.deepEqual(f.c.violations,[]);assert.equal(f.o.lastError,null);
  return {...structuredClone(progressExpectations),owner:{...progressExpectations.owner,data_class:dataClass}};
 };
 return {async collect(step,{signal}){if(closed)throw Error('progress story closed');preparation??=run(signal);return (await preparation)[step.view];},async close(){closed=true;try{await preparation;}catch{}
   const errors=[];for(const fn of cleanup.reverse()){try{await fn();}catch(error){errors.push(error);}}
   try{capture.finish();}catch(error){errors.push(error);}
   if(errors.length)throw new AggregateError(errors,'instruction story cleanup/capture failed');
  },replay:()=>capture.info()};
}
