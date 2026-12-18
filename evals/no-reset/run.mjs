#!/usr/bin/env node
// Offline-first sequence. One host acquisition, no per-episode world/controller reset.
import assert from 'node:assert/strict';
import {mkdtemp, rm, mkdir, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, dirname, resolve} from 'node:path';
import {pathToFileURL, fileURLToPath} from 'node:url';
import {HelperRuntime} from '../../minds/memory/index.js';
import {initialMemory, step} from '../../minds/core/index.js';
import {storageRequest} from '../../minds/memory/storage.js';
import {createModelPort} from '../../minds/model-port/index.js';
import {initialStorageMemory, storageStep, storageDispatchable} from '../../minds/core/storage-network.js';

export const BLOCK = 'minecraft:oak_planks';
export const SUPPLY = {x:-6,y:78,z:0};
export const STORAGE = {x:-4,y:78,z:0};
export const CELLS = [0,1,2,3,4,5].map(x => ({x,y:78,z:0,block:BLOCK}));
const key = p => `${p.x},${p.y},${p.z}`;
const copy = structuredClone;
const estimate = value => Math.ceil(JSON.stringify(value).length / 4);
const OWNER = 'p_no-reset-owner';
const OPS = ['mc.stop','mc.query','mc.goto','mc.view_container','mc.take','mc.store'];
export const EPISODES = ['gather','build','repair','expand','restock'];

// Reference stateful action fixture, not a recording of native Paper effects.
// Uses the same public reducer/action/receipt boundary as evals/jobs/build-paper.
export function offlineHost() {
  const body = 'no-reset-helper';
  const world = new Map();
  for(let x=-1;x<=6;x++) for(let z=-1;z<=1;z++) world.set(`${x},77,${z}`,'minecraft:stone');
  const containers = new Map([[key(SUPPLY),20],[key(STORAGE),0]]);
  const entities = new Set([body]);
  let held = null, closed = false;
  return {
    body, scope:'offline-reference; no Paper or live-model qualification', world, containers, entities,
    async act(a) {
      assert.equal(closed,false); assert.equal(a.body,body);
      const p=a.payload; let code, evidence={};
      if(a.kind==='mc.query') {
        code='queried'; evidence=p.what==='inventory' ? {what:'inventory',inventory:held?[copy(held)]:[]}
          : {what:'nearest_blocks',blocks:[...world].map(([k,block])=>{const [x,y,z]=k.split(',').map(Number);return {pos:{x,y,z},block};})};
      } else if(a.kind==='mc.goto') {code='arrived'; evidence={pos:{x:p.x,y:p.y,z:p.z}};}
      else if(a.kind==='mc.view_container') {
        assert.ok(containers.has(key(p)),'unknown container'); code='container_viewed';
        const count=containers.get(key(p)); evidence={items:count?[{slot:0,item:BLOCK,count}]:[]};
      } else if(a.kind==='mc.take') {
        const stock=containers.get(key(p)); assert.ok(stock>=p.count && !held && p.item===BLOCK);
        containers.set(key(p),stock-p.count); held={item:BLOCK,count:p.count};
        code='taken'; evidence={item:BLOCK,count:p.count,held:copy(held)};
      } else if(a.kind==='mc.store') {
        assert.ok(held?.item===p.item && held.count>=p.count && containers.has(key(p)));
        containers.set(key(p),containers.get(key(p))+p.count); held.count-=p.count;
        if(!held.count) held=null;
        code='stored'; evidence={item:p.item,count:p.count,held:copy(held)};
      } else if(a.kind==='mc.place') {
        assert.ok(!world.has(key(p)) && held?.item===p.block && held.count>0);
        assert.ok([...world.keys()].some(k=>{const [x,y,z]=k.split(',').map(Number);return Math.abs(x-p.x)+Math.abs(y-p.y)+Math.abs(z-p.z)===1;}));
        world.set(key(p),p.block); if(!--held.count) held=null;
        code='placed'; evidence={changed:[{pos:{x:p.x,y:p.y,z:p.z},from:'minecraft:air',to:p.block}],held:copy(held)};
      } else if(a.kind==='mc.stop') code='stopped';
      else if(a.kind==='mc.reply') code='shown';
      else throw Error(`unsupported fixture action ${a.kind}`);
      return {status:'done',code,evidence};
    },
    async damage() {assert.equal(world.get(key(CELLS[1])),BLOCK); world.delete(key(CELLS[1]));},
    async observe() {
      assert.ok(entities.has(body),'persistent helper entity disappeared');
      return {supply:containers.get(key(SUPPLY)),storage:containers.get(key(STORAGE)),hand:held?[copy(held)]:[],
        cells:CELLS.map(p=>world.get(key(p))??'minecraft:air'),
        orphanedEntities:[...entities].filter(id=>id!==body)};
    },
    async close() {closed=true;},
  };
}

export function hygiene({observation, storage, episodic, prompt, previous}) {
  // At an episode boundary every transfer is terminal. Even a zero-count retained
  // reservation is a leak: it must not silently become an immortal ledger entry.
  const leakedReservations=Object.keys(storage.reservations).sort();
  const memoryTokensEstimate=estimate(episodic), promptTokensEstimate=Math.ceil(prompt.length/4);
  return {orphanedEntities:observation.orphanedEntities, leakedReservations,
    memoryTokensEstimate,promptTokensEstimate,
    memoryGrowthEstimate:memoryTokensEstimate-(previous?.memoryTokensEstimate??0),
    promptGrowthEstimate:promptTokensEstimate-(previous?.promptTokensEstimate??0),
    passed:observation.orphanedEntities.length===0 && leakedReservations.length===0};
}

export async function runSequence({openHost=async()=>offlineHost(), afterEpisode=async()=>{}}={}) {
  let host, root, actionCount=0, report={version:1,scope:'offline-reference',passed:false,episodes:[],
    tokenAccounting:'ceil(JSON chars/4) estimates; prompt is prospective storageRequest projection, not inference usage',
    modelRequests:0,resetCount:0};
  try {
    root=await mkdtemp(join(tmpdir(),'craftmax-no-reset-'));
    host=await openHost(); report.scope=host.scope;
    // Retain the actual external-memory runtime and both controllers throughout.
    const runtime=new HelperRuntime(root,host.body,{authorId:OWNER});
    runtime.rememberPlace('storage',STORAGE);
    const port=createModelPort(); // hard-pinned recorded; environment cannot select live
    let storage=initialStorageMemory({owner:OWNER,session:'no-reset',claimRevision:'claim1',custodyRevision:'custody1',
      claim:{min:{x:-8,y:70,z:-8},max:{x:7,y:90,z:7}},
      members:[{body:host.body,owner:OWNER,inventoryStacks:1,ops:OPS}],
      sources:[{pos:SUPPLY,slots:27}],destinations:[{pos:STORAGE,slots:27}],stackLimits:{[BLOCK]:64}});
    const deliver=async a=>{
      assert.ok(++actionCount<=500,'sequence action budget exceeded');
      if(a.kind==='llm.complete') {report.modelRequests++;return {...await port.dispatch(a),body:a.body};}
      return {kind:'mc.result',body:a.body,correlation_id:a.correlation_id,payload:await host.act(a)};
    };
    const feedStorage=async(kind,payload={})=>{
      let queue=[];
      const feed=e=>{const out=storageStep(e,storage);storage=out.memory;queue.push(...out.actions);};
      feed({kind,payload,owner:OWNER,session:'no-reset'});
      while(queue.length) {
        const a=queue.shift();assert.ok(storageDispatchable(a,storage));
        feed({...await deliver(a),owner:OWNER,session:'no-reset'});
      }
    };
    const transfer=async(id,count)=>{
      await feedStorage('storage.refresh');
      await feedStorage('storage.admit',{id,body:host.body,supplies:[{item:BLOCK,count}]});
      assert.ok(storage.jobs.some(j=>j.id===id),'transfer admission failed');
      await feedStorage('storage.run');
      return storage.jobs.find(j=>j.id===id).status==='done';
    };
    let controller=initialMemory(host.body);
    const build=async(id,placements)=>{
      const queue=[];
      const feed=e=>{const out=step(e,controller);controller=out.memory;queue.push(...out.actions);};
      feed({kind:'job.start',body:host.body,payload:{id,kind:'build',params:{source:STORAGE,placements}}});
      while(queue.length) feed(await deliver(queue.shift()));
      return controller.job?.id===id && controller.job.status==='done';
    };
    const expectations=[{supply:8,storage:12,cells:0},{supply:8,storage:8,cells:4},
      {supply:8,storage:7,cells:4},{supply:8,storage:5,cells:6},{supply:0,storage:13,cells:6}];
    let previous;
    for(const [i,id] of EPISODES.entries()) {
      const before=await host.observe();
      // Damage is an explicit environment event, not an episode reset or restock.
      if(id==='repair') await host.damage();
      const damageObserved=id==='repair' ? await host.observe() : null;
      const completed=id==='gather'?await transfer(id,12):id==='restock'?await transfer(id,8)
        :await build(id,id==='expand'?CELLS:CELLS.slice(0,4));
      await afterEpisode({id,host,storage,runtime}); // fault injection; never repairs state
      const observation=await host.observe(),expected=expectations[i];
      const expectedCells=CELLS.map((_,n)=>n<expected.cells?BLOCK:'minecraft:air');
      const episodic=runtime.readMemory({readerId:OWNER});
      const prompt=storageRequest({body:host.body,payload:{id,player:OWNER,line:'put it in storage',
        looking_at:{...SUPPLY,block:'minecraft:chest'}}},runtime.snapshot(),{readerId:OWNER}).payload.prompt;
      const carryOver=hygiene({observation,storage,episodic,prompt,previous});previous=carryOver;
      const taskPassed=completed && observation.supply===expected.supply && observation.storage===expected.storage
        && observation.hand.length===0 && JSON.stringify(observation.cells)===JSON.stringify(expectedCells)
        && (!damageObserved || damageObserved.cells[1]==='minecraft:air');
      report.episodes.push({id,taskPassed,passed:taskPassed&&carryOver.passed,before,damageObserved,
        observation,carryOver,controllerSequence:controller.sequence,storageSequence:storage.sequence});
    }
    report.passed=report.episodes.length===5 && report.episodes.every(e=>e.passed);
  } catch(error) {report.error=error.message;report.passed=false;}
  finally {
    report.taskPassRate=report.episodes.filter(e=>e.taskPassed).length/5;
    report.hygienePassRate=report.episodes.filter(e=>e.carryOver.passed).length/5;
    report.actions=actionCount;
    try {await host?.close();} catch(error) {report.cleanupError=error.message;report.passed=false;}
    if(root) await rm(root,{recursive:true,force:true});
  }
  return report;
}

async function main() {
  const args=process.argv.slice(2);
  if(args.some(a=>!['--paper'].includes(a))) throw Error('Usage: node evals/no-reset/run.mjs [--paper]');
  const openHost=args.includes('--paper')?(await import('./paper-host.mjs')).openPaperHost:undefined;
  const report=await runSequence({openHost});
  const output=fileURLToPath(new URL('../out/no-reset.json',import.meta.url));await mkdir(dirname(output),{recursive:true});
  await writeFile(output,JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({...report,output},null,2));process.exitCode=report.passed?0:1;
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error=>{console.error(error.message);process.exitCode=1;});
}
