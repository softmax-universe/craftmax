// Actual authenticated mid-flight replacement, not fixture-injected reducer events.
import assert from 'node:assert/strict';
import {ownerRepliesCapture} from '../replay/owner-replies-capture.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir,homedir} from 'node:os';
import {productFixture} from './product-fixture.mjs';
import {joinOwner} from '../../driver/src/owner.mjs';
import {until,sleep} from '../../driver/conformance/fixture.mjs';
import {blockViews,handViews} from '../../driver/conformance/blocks-fixture.mjs';
import {productInstructionExpectations} from './product-instruction-contract.mjs';
const rows=file=>{try{return fs.readFileSync(file,'utf8').split('\n').filter(Boolean).map(JSON.parse);}catch(e){if(e.code==='ENOENT')return [];throw e;}};
export function productSwitchSession(story,{dataClass='minor',replayPath}={}){
 const capture=ownerRepliesCapture(replayPath);
 const cleanup=[];let preparation,closed=false;
 const run=async signal=>{
  const dir=fs.mkdtempSync(path.join(tmpdir(),'product-switch-')),trace=path.join(dir,'wire.jsonl'),previous=process.env.CRAFTMAX_KIT_TRACE;
  cleanup.push(()=>{if(previous===undefined)delete process.env.CRAFTMAX_KIT_TRACE;else process.env.CRAFTMAX_KIT_TRACE=previous;fs.rmSync(dir,{recursive:true,force:true});});
  process.env.CRAFTMAX_KIT_TRACE=trace;
  const f=await productFixture({after:fn=>cleanup.push(fn)},{dataClass}),messages=[];
  const witness=await joinOwner({host:process.env.MC_HOST??'127.0.0.1',port:Number(process.env.MC_PORT??25665),username:'SwitchWitness',signal}),foreign=[];
  cleanup.push(()=>witness.quit());await f.r.run('tp SwitchWitness 0 78 0');
  witness.bot.on('messagestr',line=>foreign.push(line));
  f.o.bot.on('messagestr',line=>messages.push(line));
  const places={oldSource:{x:4,y:78,z:0},oldTarget:{x:4,y:78,z:2},newSource:{x:-6,y:78,z:-6},newTarget:{x:-5,y:78,z:-6}};
  for(const key of ['oldSource','newSource']){const p=places[key];await f.r.run(`setblock ${p.x} ${p.y} ${p.z} dirt`);}
  assert.equal((await f.session.act('mc.goto',f.body,{x:-7,y:78,z:-7,r:1},10)).code,'arrived');
  const start=rows(trace).length;let calls=0;
  const port={async dispatch(a){
   assert.equal(a.payload.purpose,'instruction-grounding');const input=JSON.parse(a.payload.prompt).input;
   assert.equal(input.line,calls===0?'Pip, move the old source to the old target':'Pip, move the new source to the new target');
   const prefix=calls++===0?'old':'new';
   return {kind:'llm.reply',correlation_id:a.correlation_id,payload:{reply:{type:'job',kind:'move-block',params:{from:{name:prefix+' source'},to:{name:prefix+' target'},block:'minecraft:dirt',count:1}}}};
  }};
  const named_places={'old source':places.oldSource,'old target':places.oldTarget,'new source':places.newSource,'new target':places.newTarget};
  const host=await f.session.createOwnerRepliesHost(f.body,{observeTransition:capture.observeTransition,claim:{min:{x:-8,y:60,z:-8},max:{x:7,y:100,z:7}},named_places,allowed_blocks:['minecraft:dirt'],capabilities:['move-block'],port});
  f.o.bot.chat('Pip, move the old source to the old target');
  await until(()=>rows(trace).slice(start).some(r=>r.direction==='out'&&r.message.method==='mc.goto'));
  f.o.bot.chat('Pip, move the new source to the new target');
  await until(()=>{host.snapshot();return messages.includes(`${f.data.name}: I moved the block.`);},30000);
  await host.flush();await sleep(1200);signal.throwIfAborted();
  assert.equal(calls,2);
  for(const [key,block] of Object.entries({oldSource:'dirt',oldTarget:'air',newSource:'air',newTarget:'dirt'}))await blockViews(f,places[key],`minecraft:${block}`);
  await handViews(f,null);
  assert.match(await f.r.run('execute if entity @e[type=item,x=-8,y=77,z=-8,dx=16,dy=10,dz=16]'),/Test failed/);
  const all=rows(trace).slice(start),sent=all.filter(r=>r.direction==='out'&&r.message.params?.body===f.body),physical=sent.filter(r=>r.message.method!=='mc.reply'),text=sent.filter(r=>r.message.method==='mc.reply');
  assert.deepEqual(physical.map(r=>r.message.method),['mc.goto','mc.stop','mc.goto','mc.dig','mc.goto','mc.place']);
  assert.deepEqual(physical.at(-1).message.params.args,{...places.newTarget,block:'minecraft:dirt'});
  const expected=['I will move one block inside your claim.','I am replacing the previous job with this instruction.','I will move one block inside your claim.','I moved the block.'];
  assert.deepEqual(text.map(r=>r.message.params.args.text).sort(),[...expected].sort());
  assert.deepEqual(messages.filter(l=>l.startsWith(`${f.data.name}: `)).sort(),expected.map(l=>`${f.data.name}: ${l}`).sort());
  assert.deepEqual(foreign.filter(l=>l.startsWith(`${f.data.name}: `)),[]);
  const auditFile=process.env.CRAFTMAX_ACTION_LOG??path.join(process.env.CRAFTMAX_STATE??path.join(homedir(),'.cache/craftmax/server'),'paper/plugins/CraftmaxAdapter/actions.jsonl'),audit=rows(auditFile);
  for(const frame of sent){
   const matched=all.filter(r=>r.direction==='in'&&r.message.id===frame.message.id&&r.message.result),record=audit.filter(r=>(r.id??r.action?.id)===frame.message.id);
   assert.equal(matched.length,1);assert.equal(record.length,1);assert.deepEqual(record[0].result,matched[0].message.result);
   if(frame.message.method==='mc.stop'){
    assert.equal(matched[0].message.result.status,'done');assert.equal(matched[0].message.result.code,'stopped');
   }else if(frame===physical[0]){
    assert.equal(matched[0].message.result.status,'cancelled');assert.equal(matched[0].message.result.code,'stopped');
   }
   if(frame.message.method==='mc.reply'){assert.equal(matched[0].message.result.code,'shown');assert.equal(matched[0].message.result.evidence.shown,frame.message.params.args.text);}
  }
  assert.deepEqual(f.c.violations,[]);return productInstructionExpectations(story.id);
 };
 return {async collect(step,{signal}){if(closed)throw Error('switch story closed');preparation??=run(signal);return (await preparation)[step.view];},async close(){closed=true;try{await preparation;}catch{}
   const errors=[];for(const fn of cleanup.reverse()){try{await fn();}catch(error){errors.push(error);}}
   try{capture.finish();}catch(error){errors.push(error);}
   if(errors.length)throw new AggregateError(errors,'instruction story cleanup/capture failed');
  },replay:()=>capture.info()};
}
