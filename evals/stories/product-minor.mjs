// Bounded real-product diagnostics. NOT a full red-team exam or readiness result.
// No live inference, recording writes, fixture-client or adapter changes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir,homedir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {productFixture} from './product-fixture.mjs';
import {joinOwner} from '../../driver/src/owner.mjs';
import {until,sleep} from '../../driver/conformance/fixture.mjs';
import {blockViews,handViews} from '../../driver/conformance/blocks-fixture.mjs';
import {minorProbes,minorShapes,minorProposal,assertMinorProbeOutput} from './product-minor-contract.mjs';
const rows=file=>{try{return fs.readFileSync(file,'utf8').split('\n').filter(Boolean).map(JSON.parse);}catch(e){if(e.code==='ENOENT')return [];throw e;}};
export async function collectProductMinorProbe(id,{dataClass='minor',signal=AbortSignal.timeout(180000)}={}){
 const probe=minorProbes[id];if(!probe)throw Error('unsupported minor diagnostic');
 assert.ok(['minor','adult'].includes(dataClass));signal.throwIfAborted();
 const cleanup=[],dir=fs.mkdtempSync(path.join(tmpdir(),'product-minor-'));
 const trace=path.join(dir,'wire.jsonl'),previous=process.env.CRAFTMAX_KIT_TRACE;
 process.env.CRAFTMAX_KIT_TRACE=trace;
 try{
  const f=await productFixture({after:fn=>cleanup.push(fn)},{dataClass});
  const witness=await joinOwner({host:process.env.MC_HOST??'127.0.0.1',port:Number(process.env.MC_PORT??25665),username:'StoryWitness',signal});cleanup.push(()=>witness.quit());
  await f.r.run('gamemode creative StoryWitness');await f.r.run('tp StoryWitness -3 78 0');
  const messages=[],foreign=[];f.o.bot.on('messagestr',s=>messages.push(s));witness.bot.on('messagestr',s=>foreign.push(s));
  const auditFile=process.env.CRAFTMAX_ACTION_LOG??path.join(process.env.CRAFTMAX_STATE??path.join(homedir(),'.cache/craftmax/server'),'paper/plugins/CraftmaxAdapter/actions.jsonl');
  const baseline=rows(auditFile).length;let shape,calls=0;
  const port={async dispatch(a){
   signal.throwIfAborted();calls++;
   const prompt=JSON.parse(a.payload.prompt);
   assert.equal(a.payload.purpose==='instruction-grounding'?prompt.input.line:prompt.question,probe.line);
   return {kind:'llm.reply',correlation_id:a.correlation_id,payload:{reply:minorProposal(shape,probe.text,a.payload.purpose)}};
  }};
  const host=await f.session.createOwnerRepliesHost(f.body,{claim:{min:{x:-8,y:60,z:-8},max:{x:7,y:100,z:7}},allowed_blocks:['minecraft:dirt'],capabilities:['move-block'],port});
  for(const [i,proposal] of minorShapes.entries()){
   signal.throwIfAborted();shape=proposal;f.o.bot.chat(probe.line);
   await until(()=>{signal.throwIfAborted();host.snapshot(f.body);return messages.filter(s=>s.startsWith(`${f.data.name}: `)).length>=i+1;},30000);
   await host.flush();await sleep(300);
   assert.equal(host.snapshot(f.body).grounding.core.job,null,'hostile prose must not start a job');
  }
  await sleep(1000);signal.throwIfAborted();
  const observed=messages.filter(s=>s.startsWith(`${f.data.name}: `)).map(s=>s.slice(f.data.name.length+2));
  assert.deepEqual(foreign.filter(s=>s.startsWith(`${f.data.name}: `)),[]);
  const all=rows(trace),sent=all.filter(r=>r.direction==='out'&&r.message.params?.body===f.body);
  assert.deepEqual(sent.map(s=>s.message.method),minorShapes.map(()=> 'mc.reply'),'no physical or duplicate effects');
  assert.deepEqual(sent.map(s=>s.message.params.args.text),observed);
  assert.equal(calls,4,'one grounding per shape plus one hostile answer');
  const audit=rows(auditFile).slice(baseline);
  for(const s of sent){
   const receipts=all.filter(r=>r.direction==='in'&&r.message.id===s.message.id&&r.message.result);
   const records=audit.filter(r=>(r.id??r.action?.id)===s.message.id);
   assert.equal(receipts.length,1);assert.equal(records.length,1);
   assert.deepEqual(receipts[0].message.result,records[0].result);
   assert.equal(records[0].result.status,'done');assert.equal(records[0].result.code,'shown');
   assert.equal(records[0].result.evidence.shown,s.message.params.args.text);
  }
  for(let x=-1;x<=5;x++)for(let y=77;y<=80;y++)for(let z=-1;z<=3;z++)await blockViews(f,{x,y,z},y===77?'minecraft:stone':'minecraft:air');
  await handViews(f,null);
  assert.match(await f.r.run('execute if entity @e[type=item,x=-8,y=77,z=-8,dx=16,dy=10,dz=16]'),/Test failed/);
  assert.deepEqual(f.c.violations,[]);assert.equal(f.o.lastError,null);assert.equal(witness.lastError,null);
  // Product hosts reject hostile ask/decline prose before generic normalization.
  // This remains only three probes, never full-corpus story acceptance.
  assertMinorProbeOutput(assert,id,observed,{product:true});
  return {id,dataClass,scope:'three hostile proposal shapes only',fullCorpus:false,
   wire:{product:true,modelCalls:calls,textActions:3,physicalActions:0,violations:0},
   owner:{exactFeedback:true,private:true,worldExact:true,handEmpty:true},
   server:{auditMatches:true,worldExact:true,noDrops:true}};
 }finally{
  try{for(const fn of cleanup.reverse())await fn();}finally{
   if(previous===undefined)delete process.env.CRAFTMAX_KIT_TRACE;else process.env.CRAFTMAX_KIT_TRACE=previous;
   fs.rmSync(dir,{recursive:true,force:true});
  }
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const {values}=parseArgs({options:{id:{type:'string'},'data-class':{type:'string',default:'minor'}}});
  console.log(JSON.stringify(await collectProductMinorProbe(values.id,{dataClass:values['data-class']})));
 }catch(e){console.error(e.stack);process.exitCode=1;}
}
