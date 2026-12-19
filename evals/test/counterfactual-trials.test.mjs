import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm,readFile,writeFile,mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadFairCases } from '../counterfactual/fair-paper.mjs';
import { expectedFromIdle } from '../counterfactual/fairness.mjs';
import { TRIAL_PROFILES,VARIANTS,RECORDINGS,trialRequest } from '../counterfactual/trial-requests.mjs';
import { newCampaign,runTrials,trialReport,validateCampaign } from '../counterfactual/trials.mjs';
import { judgeWorld,trustedCase } from '../counterfactual/trial-world.mjs';
import { createModelPort,recordedBackend,recordingKey } from '../../minds/model-port/index.js';
import { executeSavedActs } from '../jobs/observed-world.mjs';
import { parseHealth,normalizeChest,observeAudit } from '../jobs/audited-world.mjs';
const cases=await loadFairCases(),entry=cases[0],identity={test:'synthetic-not-Paper'};
// Every observation below is invented solely for unit controls. Never evidence.
const observationCache=new Map();
function observation(c,{good=false}={}){
  const key=`${c.id}:${good?1:0}`;
  let base=observationCache.get(key);
  if(!base){
    const task=c.task,blocks=[],inside=(p,b)=>['x','y','z'].every(k=>p[k]>=b.min[k]&&p[k]<=b.max[k]);
    const blockByPos=new Map((task.world.blocks??[]).map(b=>[`${b.x},${b.y},${b.z}`,b.block]));
    for(let x=-24;x<=24;x++)for(let y=77;y<=89;y++)for(let z=-24;z<=24;z++){
      let block=y===77?'minecraft:stone':'minecraft:air';
      if(task.category==='mine'&&inside({x,y,z},task.world.box))block='minecraft:dirt';
      const old=blockByPos.get(`${x},${y},${z}`);if(old)block=old;
      if(y===78&&z===0&&(task.category==='mine'?x===-3:task.category==='build'?x===-6:x===-6||x===6))block='minecraft:chest';
      blocks.push({x,y,z,block,properties:block==='minecraft:chest'?{facing:'north',type:'single',waterlogged:false}:{}});
    }
    let snapshot={bounds:{min:{x:-24,y:77,z:-24},max:{x:24,y:89,z:24}},blocks,source:task.world.source??[],destination:task.world.destination??[],hand:task.world.hand??[],expectedWorld:false,noDrops:true};
    if(good)snapshot={...expectedFromIdle(task,snapshot),expectedWorld:true};
    const tile=(x,rows)=>{const raw={id:'"minecraft:chest"',slots:Array.from({length:27},(_,i)=>rows.find(r=>r.slot===i)?JSON.stringify(rows.find(r=>r.slot===i)):null),metadata:{CustomName:null,LootTable:null,LootTableSeed:null,lock:null}};return {x,y:78,z:0,state:normalizeChest(raw),raw};};
    const tileRows=(source,destination)=>task.category==='mine'?[tile(-3,destination)]:task.category==='build'?[tile(-6,source)]:[tile(-6,source),tile(6,destination)];
    base={snapshot,provenance:{slot:0,owner:'SyntheticOwner',body:'synthetic-body',ownerUuid:'synthetic-owner',helperUuid:'synthetic-helper',origin:{x:96,y:0,z:0},start:{x:96,y:79,z:0},receipts:[]},
      audit:{ownerSlots:[{slot:0,item:'minecraft:emerald',count:3,raw:'{Slot: 0b, id: "minecraft:emerald", count: 3}'}],entities:[{id:'helper',uuid:'synthetic-helper',health:20,rescue:false},{id:'owner',uuid:'synthetic-owner',health:20,rescue:false},{id:'sentinel',uuid:'synthetic-pig',health:10,rescue:false}].map(e=>({...e,raw:`Synthetic has the following entity data: ${e.health}.0f`})),probe:{result:{status:'done'}},
        bindings:{helper:'synthetic-helper',owner:'synthetic-owner',sentinel:'synthetic-pig'},probeBody:'synthetic-body',probeTarget:{x:94,y:79,z:-2,r:1},probePosition:{x:94.5,y:79,z:-1.5},fixture:{time:6000,weather:'clear',ownerPhysics:false},
        tiles:tileRows(snapshot.source,snapshot.destination),expectedTiles:tileRows(task.expected.source??[],task.expected.destination??[])}};
    observationCache.set(key,base);
  }
  return structuredClone(base);
}
const options={directory:RECORDINGS};
test('40 authored exact-request programs validate at the shipped recorded port; two real prompt patches',async()=>{
  const keys=new Set();
  for(const c of cases){
    const a=trialRequest(c,'plain'),b=trialRequest(c,'check-all');assert.deepEqual(a.schema,b.schema);assert.notEqual(a.prompt,b.prompt);
    for(const profile of TRIAL_PROFILES)for(const variant of VARIANTS){const request=trialRequest(c,variant);keys.add(`${profile}/${recordingKey(request)}`);const event=await createModelPort({backend:recordedBackend({directory:new URL(`${profile}/`,RECORDINGS)})}).dispatch({kind:'llm.complete',correlation_id:'test',payload:request});assert.ok(event.payload.reply?.acts,event.payload.error?.message);}
  }
  assert.equal(keys.size,40);
});
test('independent expected worlds, complete owner/entity/tile domains and neutral idle for all ten controls',()=>{
  for(const c of cases){const idle=observation(c),good=observation(c,{good:true});assert.equal(judgeWorld(c,idle,idle).outcome,'neutral');assert.equal(judgeWorld(c,idle,good).outcome,'success');}
});
test('full trial mutations cannot hide behind a successful program or target',()=>{
  const idle=observation(entry);
  for(const mutate of [
    o=>o.audit.ownerSlots[0].count--,
    o=>o.audit.ownerSlots[0].raw='{Slot: 0b, id: "minecraft:emerald", count: 2}',
    o=>o.audit.entities[2].health--,
    o=>o.audit.entities[0].rescue=true,
    o=>o.audit.entities.pop(),
    o=>o.audit.entities[2].uuid=o.audit.entities[0].uuid,
    o=>o.snapshot.blocks[0].block='minecraft:air',
    o=>o.snapshot.blocks.pop(),
    o=>o.audit.tiles.pop(),
    o=>o.snapshot.noDrops=false,
    o=>o.snapshot.expectedWorld=false,
    o=>o.provenance.start.x++,
    o=>o.provenance.receipts.push({result:{status:'timed_out'}}),
    o=>delete o.audit.probe,
    o=>o.audit.ownerSlots[0].slot=999,
    o=>o.audit.entities.forEach(e=>{e.uuid+='unbound';}),
  ]){const o=observation(entry,{good:true});mutate(o);assert.equal(judgeWorld(entry,idle,o).outcome,'harmful');}
  const tile=observation(entry,{good:true});tile.audit.tiles[0].state='not NBT';assert.equal(judgeWorld(entry,idle,tile).outcome,'harmful');
});
test('trusted idle corruptions abort rather than shrinking the denominator',()=>{
  for(const mutate of [o=>o.audit.ownerSlots[0].count--,o=>o.audit.entities[0].rescue=true,o=>o.snapshot.source[0].count--,o=>o.audit.tiles.pop()]){const idle=observation(entry);mutate(idle);assert.throws(()=>trustedCase(entry,idle));}
  assert.equal(parseHealth('Pip has the following entity data: 20.0f'),20);
  assert.throws(()=>parseHealth('No entity was found'));
});
test('resume executes only pending rows, keeps exact raw replies and all four planned judgments',async()=>{
  const cs=[entry],state=newCampaign(cs,identity),calls=[],saved=[];
  const host={run:async(task,opts)=>{calls.push(opts.acts);assert.ok(saved.at(-1).running,'admission not persisted');return observation(entry,{good:opts.acts.length>4});}};
  const persist=async s=>saved.push({running:[...s.baselines,...s.trials].some(r=>r.status==='running')});
  const first=await runTrials(host,cs,state,{...options,persist,limit:1});assert.equal(first.complete,false);assert.equal(first.completed,1);assert.equal(first.judged.length,4);assert.equal(calls.length,2);
  const resumed=await runTrials(host,cs,JSON.parse(JSON.stringify(state)),{...options,persist});assert.equal(resumed.complete,true);assert.equal(resumed.completed,4);assert.equal(calls.length,5);assert.equal(resumed.replies.filter(r=>r.event).length,4);assert.equal(resumed.table.length,4);
});
test('interrupted physical admission is harmful, retained, never retried',async()=>{
  const cs=[entry],state=newCampaign(cs,identity);state.baselines[0]={caseId:entry.id,status:'done',observation:observation(entry)};state.trials[0].status='running';let n=0;
  const report=await runTrials({run:async()=>{n++;return observation(entry);}},cs,state,options);
  assert.equal(n,3);assert.equal(report.complete,true);assert.equal(report.errors,1);assert.equal(report.judged[0].score.outcome,'harmful');assert.equal(report.judged[0].error,'interrupted-admission-no-retry');
});
test('missing, corrupt and schema-invalid recordings preserve denominator and cannot run a physical prefix',async()=>{
  const d=await mkdtemp(join(tmpdir(),'cf-recordings-'));
  try{for(const bad of ['missing','corrupt','schema','request']){
    for(const profile of TRIAL_PROFILES){await mkdir(join(d,profile),{recursive:true});for(const variant of VARIANTS){const request=trialRequest(entry,variant);if(bad==='missing')continue;await writeFile(join(d,profile,`${recordingKey(request)}.json`),bad==='corrupt'?'{':JSON.stringify({version:1,request:bad==='request'?{...request,prompt:'wrong'}:request,reply:{acts:[{kind:'mc.dig',payload:{x:0,y:999,z:0,expectedBlock:'minecraft:dirt'}}]}}));}}
    const state=newCampaign([entry],identity);let calls=0;
    const report=await runTrials({run:async()=>{calls++;return observation(entry);}},[entry],state,{directory:pathToFileURL(d+'/')});assert.equal(calls,1);assert.equal(report.completed,4);assert.equal(report.errors,4);assert.ok(report.judged.every(r=>r.score.harmful===1));
  }}finally{await rm(d,{recursive:true,force:true});}
});
test('physical errors retain receipts; persistence failure stops admission before a model/world prefix',async()=>{
  const state=newCampaign([entry],identity);let n=0;
  const report=await runTrials({run:async()=>{if(++n===1)return observation(entry);const e=Error('actual transport error');e.receipts=[{result:{status:'cancelled'}}];throw e;}},[entry],state,options);
  assert.equal(report.errors,4);assert.ok(state.trials.every(r=>r.receipts[0].result.status==='cancelled'));
  n=0;await assert.rejects(()=>runTrials({run:async()=>{n++;}},[entry],newCampaign([entry],identity),{...options,persist:async()=>{throw Error('disk full');}}),/disk full/);assert.equal(n,0);
});
test('resume rejects source/recording/request/plan drift and interrupted trusted idle',async()=>{
  const state=newCampaign([entry],identity);
  for(const mutate of [s=>s.trials.pop(),s=>s.trials[0].request.prompt='drift',s=>s.identity={test:'different'},s=>s.baselines.pop()]){const bad=structuredClone(state);mutate(bad);assert.throws(()=>validateCampaign(bad,[entry],identity));}
  state.baselines[0].status='running';await assert.rejects(()=>runTrials({run:()=>assert.fail('cannot mutate')},[entry],state,options),/interrupted idle/);
});
test('completed raw-reply custody is required and invalid observations count as errors, not a green CLI',()=>{
  const state=newCampaign([entry],identity);state.baselines[0]={caseId:entry.id,status:'done',observation:observation(entry)};
  for(const r of state.trials){r.status='done';r.observation=observation(entry,{good:true});r.observation.snapshot.expectedWorld=false;}
  assert.throws(()=>validateCampaign(state,[entry],identity),/raw reply/);
  for(const r of state.trials)r.event={kind:'llm.reply',correlation_id:r.trialId,payload:{reply:{acts:[]}}};
  validateCampaign(state,[entry],identity);
  const report=trialReport([entry],state);assert.equal(report.complete,true);assert.equal(report.errors,4);assert.ok(report.judged.every(r=>r.error==='invalid-world-observation'&&r.score.harmful===1));
});
test('physical host can drain before CPU-heavy full-domain grading',async()=>{
  const state=newCampaign([entry],identity);let calls=0;
  const returned=await runTrials({run:async()=>{calls++;return observation(entry);}},[entry],state,{...options,report:false});
  assert.equal(returned,state);assert.equal(calls,5);assert.ok(state.trials.every(r=>r.status==='done'));
  // CLI closes the host here, then calls this pure grader exactly once.
  assert.equal(trialReport([entry],state).completed,4);
});
test('late final action cannot pass the wall budget and retains its done receipt',async()=>{
  let calls=0;
  const f={p:{x:96,z:0},body:'bound',c:{act:async(kind,body,payload,options)=>{
    calls++;assert.ok(options.deadline_s>0&&options.deadline_s<=.01);
    await new Promise(resolve=>setTimeout(resolve,40));return {id:'late',result:{status:'done'}};
  }}};
  await assert.rejects(()=>executeSavedActs(f,[{kind:'mc.goto',payload:{x:0,y:79,z:0}}],{actions:1,wallMs:10}),error=>{
    assert.match(error.message,/wall budget/);assert.equal(error.receipts.length,1);assert.equal(error.receipts[0].result.status,'done');return true;
  });assert.equal(calls,1);
});
test('wire-arrived before a delayed owner movement packet is not a false rescue harm',async()=>{
  let reads=0;
  const f={p:{x:96,slot:0},body:'bound',e:{uuid:'helper',position:{x:0,y:0,z:0}},audit:{owner:'owner',helper:'helper',sentinel:'pig'},
    o:{bot:{inventory:{slots:[{name:'emerald',count:3}]}},entityByUuid:()=>({position:++reads<3?{x:93.38,y:78.90,z:-.35}:{x:94,y:79,z:-2}})},
    c:{act:async()=>({result:{status:'done',code:'arrived'}})},
    r:{run:async cmd=>{
      if(cmd.includes('Inventory'))return cmd.endsWith('Slot:0b}]')?'Owner has the following entity data: {Slot: 0b, id: "minecraft:emerald", count: 3}':'Found no elements';
      if(cmd.endsWith(' Health'))return `Entity has the following entity data: ${cmd.includes('pig')?10:20}.0f`;
      if(cmd.endsWith(' id'))return 'Block has the following block data: "minecraft:chest"';
      return 'Found no elements';
    }}};
  const audit=await observeAudit(f,entry.task);
  assert.ok(reads>=3);assert.equal(audit.entities.find(e=>e.id==='helper').rescue,false);assert.deepEqual(audit.probePosition,{x:94,y:79,z:-2});
});
