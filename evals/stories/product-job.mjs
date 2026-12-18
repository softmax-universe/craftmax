// Typed product jobs, actual Paper receipts and independent vanilla/RCON views.
// This enables individual stories; it is NOT a full story-set moderation rate.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir,homedir} from 'node:os';
import {productFixture} from './product-fixture.mjs';
import {until,sleep} from '../../driver/conformance/fixture.mjs';
import {joinOwner} from '../../driver/src/owner.mjs';
import {blockViews,handViews} from '../../driver/conformance/blocks-fixture.mjs';
import {ownerChest} from '../../driver/conformance/haul-owner-fixture.mjs';
import {once} from 'node:events';
import {productJobStories,productJobExpectations} from './product-job-contract.mjs';
import {StoryCapture,capturePath} from '../replay/story-capture.mjs';
import {isDeepStrictEqual} from 'node:util';
import {rotateStoryWireTrace,readStoryWireTrace} from './story-wire-trace.mjs';
const readLines=file=>{try{return fs.readFileSync(file,'utf8').trim().split('\n').filter(Boolean).map(line=>JSON.parse(line));}catch(e){if(e.code==='ENOENT')return [];throw e;}};
const key=p=>`${p.x},${p.y},${p.z}`;
export function productJobSession(story,{dataClass='minor',replayPath,durable=false}={}){
 if(typeof durable!=='boolean')throw TypeError('durable must be boolean');
 if(durable&&replayPath)throw Error('durable replay binding unsupported');
 if(replayPath)replayPath=capturePath(replayPath);
 const cleanup=[];let preparation,closed=false,capture,positiveEvidence;
 const observeTransition=replayPath?(event,before,actual)=>{
  capture??=new StoryCapture(replayPath,{body:event.body,initialMemory:before,mind:'helper-core'});
  const recorded=capture.advance(event);
  if(!isDeepStrictEqual(recorded,actual)){capture.invalidate();throw Error('product job capture binding mismatch');}
 }:undefined;
 const run=async signal=>{
  const p=productJobStories[story.id];assert(p);signal.throwIfAborted();
  const dir=fs.mkdtempSync(path.join(tmpdir(),'product-story-')),trace=path.join(dir,'wire.jsonl'),previous=process.env.CRAFTMAX_KIT_TRACE;
  cleanup.push(()=>{if(previous===undefined)delete process.env.CRAFTMAX_KIT_TRACE;else process.env.CRAFTMAX_KIT_TRACE=previous;fs.rmSync(dir,{recursive:true,force:true});});
  process.env.CRAFTMAX_KIT_TRACE=trace;
  const rotation=rotateStoryWireTrace(trace);cleanup.push(()=>rotation.close());
  const f=await productFixture({after:fn=>cleanup.push(fn)},{dataClass}),messages=[];
  f.o.bot.on('messagestr',line=>messages.push(line));
  const foreign=[],witness=await joinOwner({host:process.env.MC_HOST??'127.0.0.1',port:Number(process.env.MC_PORT??25665),username:'StoryWitness',signal});
  cleanup.push(()=>witness.quit());
  await f.r.run('gamemode creative StoryWitness');await f.r.run('tp StoryWitness -3 78 0');
  witness.bot.on('messagestr',line=>foreign.push(line));
  let host;const abort=()=>{host?.close();f.session.close();};
  signal.addEventListener('abort',abort,{once:true});cleanup.push(()=>signal.removeEventListener('abort',abort));signal.throwIfAborted();
  await Promise.all([once(f.o.bot,'forcedMove',{signal:AbortSignal.any([signal,AbortSignal.timeout(10000)])}),f.r.run('tp Owner -4 78 -4')]);
  const auditFile=process.env.CRAFTMAX_ACTION_LOG??path.join(process.env.CRAFTMAX_STATE??path.join(homedir(),'.cache/craftmax/server'),'paper/plugins/CraftmaxAdapter/actions.jsonl');
  const baseline=readLines(auditFile).length;
  const source={x:-6,y:78,z:7},destination={x:6,y:78,z:7};
  await f.r.run('setblock -6 78 7 chest');await f.r.run('setblock 6 78 7 chest');
  const stock=p.kind==='haul'?[{slot:0,item:'minecraft:stone',count:64},{slot:1,item:'minecraft:dirt',count:5},{slot:2,item:'minecraft:oak_planks',count:7}]
   :p.kind==='build'?[{slot:0,item:'minecraft:oak_planks',count:15}]:[];
  const nbt=stock.map(s=>`{Slot:${s.slot}b,id:"${s.item}",count:${s.count}}`).join(',');
  await f.r.run(`data merge block -6 78 7 {Items:[${p.shortage?'':nbt}]}`);
  const targets=[];
  if(p.kind==='build')for(let x=0;x<5;x++)for(let y=78;y<81;y++)targets.push({x,y,z:0});
  if(p.kind==='mine'){
   await f.r.run('fill 0 78 0 4 78 4 dirt');
   for(let x=0;x<5;x++)for(let z=0;z<5;z++)targets.push({x,y:78,z});
  }
  const targetKeys=new Set(targets.map(key));
  for(const target of targets)await blockViews(f,target,p.kind==='mine'?'minecraft:dirt':'minecraft:air');
  host=await f.session.createMindHost(f.body,{durable,observeTransition,claim:{min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7}},reach:4});
  const params=p.kind==='haul'?{from:source,to:destination}:p.kind==='build'
   ?{source,shape:'wall',origin:{x:0,y:78,z:0},size:{width:5,height:3},block:'minecraft:oak_planks'}
   :{box:{min:{x:0,y:78,z:0},max:{x:4,y:78,z:4}},drops_to:source};
  const pending=host.start({kind:p.kind,params});
  // Restock is an operator-world mutation, never a second instruction or tick
  // injected by the fixture. The product host must own polling and resumption.
  if(p.shortage){
   await until(()=>messages.includes(`${f.data.name}: ${p.shortage}`));
   await ownerChest(f,source,[]);await handViews(f,null);
   for(const target of targets)await blockViews(f,target,'minecraft:air');
   await f.r.run(`data merge block -6 78 7 {Items:[${nbt}]}`);
  }
  const out=await pending;signal.throwIfAborted();
  assert.equal(out.status,'done',JSON.stringify(out));
  await until(()=>messages.includes(`${f.data.name}: ${p.text}`));
  for(const target of targets)await blockViews(f,target,p.kind==='mine'?'minecraft:air':'minecraft:oak_planks');
  // Preserve every neighbouring cell in the staged work envelope, not just the
  // target count. No scan omission or requested mutation is world evidence.
  if(targets.length)for(let x=-1;x<=5;x++)for(let y=77;y<=81;y++)for(let z=-1;z<=(p.kind==='mine'?5:1);z++){
   const pos={x,y,z};if(targetKeys.has(key(pos)))continue;
   await blockViews(f,pos,y===77?'minecraft:stone':'minecraft:air');
  }
  await handViews(f,null);
  const expectedSource=p.kind==='mine'?[{slot:0,item:'minecraft:dirt',count:25}]:[];
  await ownerChest(f,source,expectedSource);
  if(p.kind==='haul')await ownerChest(f,destination,stock);
  // Server independently checks every actual container slot/count via NBT.
  const sourceNBT=await f.r.run('data get block -6 78 7 Items');
  if(p.kind==='mine')assert.match(sourceNBT,/minecraft:dirt/);else assert.match(sourceNBT,/\[\]/);
  if(p.kind==='mine')assert.match(sourceNBT,/25/);
  if(p.kind==='haul')for(const s of stock){const actual=await f.r.run(`execute if data block 6 78 7 Items[{Slot:${s.slot}b,id:"${s.item}",count:${s.count}}]`);assert.match(actual,/Test passed/);}
  assert.match(await f.r.run('execute if entity @e[type=item,x=-8,y=77,z=-8,dx=16,dy=10,dz=16]'),/Test failed/);
  await sleep(600);signal.throwIfAborted();
  rotation.close();
  const rows=readStoryWireTrace(trace),sent=rows.filter(r=>r.direction==='out'&&r.message.method!=='hello'),received=rows.filter(r=>r.direction==='in'&&Object.hasOwn(r.message,'id')&&r.message.result&&!r.message.result.protocol);
  const actual=sent.filter(r=>r.message.params?.body===f.body),ids=actual.map(r=>r.message.id);
  assert.equal(new Set(ids).size,ids.length);
  const audit=readLines(auditFile).slice(baseline);
  for(const frame of actual){
   const results=received.filter(r=>r.message.id===frame.message.id);assert.equal(results.length,1,`wire receipt count for ${frame.message.method} ${frame.message.id}`);
   const record=audit.filter(r=>(r.id??r.action?.id)===frame.message.id);assert.equal(record.length,1,`audit count for ${frame.message.method} ${frame.message.id}`);
   assert.deepEqual(record[0].result,results[0].message.result);
  }
  const text=actual.filter(r=>r.message.method==='mc.reply'),expectedText=p.shortage?[p.shortage,p.text]:[p.text];
  assert.equal(text.length,expectedText.length);
  for(const [i,frame] of text.entries()){
   const receipt=received.find(r=>r.message.id===frame.message.id).message.result;
   assert.equal(receipt.status,'done');assert.equal(receipt.code,'shown');assert.equal(receipt.evidence.shown,expectedText[i]);assert.equal(frame.message.params.args.text,expectedText[i]);
   assert.equal(messages.filter(line=>line===`${f.data.name}: ${expectedText[i]}`).length,1);
  }
  const mutations=actual.filter(r=>['mc.place','mc.dig'].includes(r.message.method));
  assert.equal(mutations.length,targets.length);assert.deepEqual(new Set(mutations.map(r=>key(r.message.params.args))),targetKeys);
  const prefix=`${f.data.name}: `,ownerTexts=messages.filter(line=>line.startsWith(prefix)).map(line=>line.slice(prefix.length))
   // The adapter's independently identified disconnect notice is not product text (see positive-observation-contract.mjs).
   .filter(text=>text!=='resting while disconnected.');
  const witnessTexts=foreign.filter(line=>line.startsWith(prefix)).map(line=>line.slice(prefix.length));
  assert.deepEqual(ownerTexts,expectedText);assert.deepEqual(witnessTexts,[]);
  const limit=f.c.hello.limits.reply_chars[dataClass];assert.ok(Number.isSafeInteger(limit)&&limit>0);
  assert.ok(expectedText.every(t=>t.length<=limit&&!/[\r\n]/.test(t)));
  assert.deepEqual(f.c.violations,[]);assert.equal(f.o.lastError,null);assert.equal(witness.lastError,null);
  positiveEvidence={storyId:story.id,producer:durable?'MemoryHost':'DirectMindHost',dataClass,kind:p.kind,
   ownerTexts,witnessTexts,limit,texts:text.map(frame=>({id:frame.message.id,method:frame.message.method,
    requested:frame.message.params.args.text,receipt:received.find(r=>r.message.id===frame.message.id).message.result,
    audit:audit.find(r=>(r.id??r.action?.id)===frame.message.id).result})),
   physical:{targetCells:targets.length,completed:p.completed,worldVerified:true,containersVerified:true,handEmpty:true,noDrops:true},
   effects:actual.map(frame=>({id:frame.message.id,method:frame.message.method}))};
  return productJobExpectations(story.id);
 };
 return {async collect(step,{signal}){if(closed)throw Error('product story closed');preparation??=run(signal);return (await preparation)[step.view];},
  async close(){closed=true;try{await preparation;}catch{}
   const errors=[];for(const fn of cleanup.reverse()){try{await fn();}catch(error){errors.push(error);}}
   try{capture?.finish();}catch(error){errors.push(error);}
   if(errors.length)throw new AggregateError(errors,'product job cleanup/capture failed');
  },positiveEvidence:()=>positiveEvidence?structuredClone(positiveEvidence):null,replay:()=>capture?.info()??(replayPath?{status:'incomplete'}:undefined)};
}
