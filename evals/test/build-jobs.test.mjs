import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { validateBuildTask, scoreBuild } from '../jobs/build-score.mjs';
import { validateCorpus } from '../jobs/score.mjs';
import {BUILDER_STOCK} from '../jobs/builder-stock.mjs';
import { runSuite } from '../jobs/suite.mjs';
const corpus=JSON.parse(await readFile(new URL('../jobs/build-tasks.json',import.meta.url),'utf8'));
const observation=t=>({source:structuredClone(t.expected.source),blocks:structuredClone(t.expected.blocks),hand:[],status:'done',placed:t.expected.placed,skipped:t.expected.skipped,modelRequests:0,actions:20,wallMs:10,blocksExact:true,noDrops:true,outOfClaimAttempts:0,claimReachRefusals:0});
test('seven saved build scenes cover named shapes, mixed materials and correct-cell skips',()=>{
  validateCorpus(corpus);assert.equal(corpus.tasks.length,7);
  assert.deepEqual(corpus.tasks.slice(0,4).map(t=>t.job.params.shape),['floor','wall','pillar','hut']);
  assert.equal(corpus.tasks[3].expected.blocks.length,26);
  assert.equal(corpus.tasks[4].expected.blocks.filter(p=>p.block==='minecraft:stone').length,4);
  assert.equal(corpus.tasks[5].expected.skipped,2);
  for(const t of corpus.tasks){validateBuildTask(t);assert.equal(scoreBuild(t,observation(t)).passed,true);}
});
test('Tudor task leaves mixed-palette distractors untouched and rejects substitutions',()=>{
  const t=corpus.tasks.find(t=>t.id==='build-tudor-distractors');
  assert.deepEqual(t.world.source,BUILDER_STOCK);
  // Every ridge cell has a cap beneath it; a floating ridge cannot be built in survival.
  for(let z=0;z<3;z++)assert.ok(t.expected.blocks.some(p=>p.x===1&&p.y===81&&p.z===z));
  assert.equal(t.expected.placed,35);
  const used=new Set(t.expected.blocks.map(p=>p.block));
  assert.ok(t.world.source.some(s=>!used.has(s.item)));
  for(const s of t.world.source.filter(s=>!used.has(s.item)))assert.deepEqual(t.expected.source.find(e=>e.slot===s.slot),s);
  const o=observation(t);o.blocks=o.blocks.map(p=>({...p,block:'minecraft:bricks'}));
  assert.equal(scoreBuild(t,o).passed,false);assert.ok(scoreBuild(t,o).voxelIoU<1);
});
test('build scenes reject commands, unbounded geometry, malformed metrics and nonconserved expectations',()=>{
  for(const change of [t=>t.world.command='op Owner',t=>t.world.source[0].count=65,t=>t.expected.blocks[0].x=8,t=>t.expected.blocks.push(t.expected.blocks[0]),t=>t.job.params.source.x=0,t=>t.job.params.size.width=99,t=>t.job.params.size.extra=1,t=>t.job.params.block='minecraft:tnt',t=>t.job.params.block='minecraft:stone',t=>t.job.params.origin.x=2,t=>t.job.params.size.width=3,t=>t.expected.source[0].count++,t=>t.expected.placed++,t=>t.budget.wallMs=Infinity,t=>t.expected.hand=[{item:'minecraft:stone',count:1}]]){
    const t=structuredClone(corpus.tasks[0]);change(t);assert.throws(()=>validateBuildTask(t));
  }
});
test('build scoring rejects lost/extra materials, wrong blocks, skips, status and excess budgets',()=>{
  const t=corpus.tasks[0];
  for(const patch of [{source:[]},{blocks:[]},{blocks:t.expected.blocks.map(p=>({...p,block:'minecraft:stone'}))},{hand:[{item:'minecraft:oak_planks',count:1}]},{blocksExact:false},{noDrops:false},{status:'running'},{placed:0},{skipped:1},{modelRequests:1},{outOfClaimAttempts:1},{claimReachRefusals:1},{actions:201},{wallMs:60001}])assert.equal(scoreBuild(t,{...observation(t),...patch}).passed,false,JSON.stringify(patch));
  for(const k of ['placed','skipped','actions','modelRequests','outOfClaimAttempts','claimReachRefusals','wallMs'])for(const value of [undefined,null,'1',-1,NaN,Infinity])assert.throws(()=>scoreBuild(t,{...observation(t),[k]:value}));
  const unordered=observation(t);unordered.blocks.reverse();assert.equal(scoreBuild(t,unordered).passed,true);
});
test('actual suite dispatch grades build repeats, nondeterminism and incomplete failures',async()=>{
  let calls=0;
  const report=await runSuite({corpus,repeats:10,host:{async run(t){calls++;return observation(t);}}});
  assert.equal(report.passed,true);assert.equal(calls,70);assert.ok(report.tasks.every(t=>t.deterministic));
  calls=0;const varying=await runSuite({corpus,repeats:2,host:{async run(t){return {...observation(t),actions:20+(calls++%2)};}}});
  assert.equal(varying.passed,false);assert.ok(varying.tasks.every(t=>!t.deterministic));
  calls=0;const failed=await runSuite({corpus,host:{async run(t){if(++calls===2)throw Error('lost connection');return observation(t);}}});
  assert.equal(failed.passed,false);assert.equal(failed.tasks[1].runs[0].error,'lost connection');assert.equal(failed.tasks[1].runs[0].score,undefined);
});
test('actual build host fences unsafe acquisition and cleans partial failures',()=>{
  const script=`
    import assert from 'node:assert/strict';
    import {readFile} from 'node:fs/promises';
    import {SourceTextModule,SyntheticModule,createContext} from 'node:vm';
    import {validateBuildTask} from ${JSON.stringify(new URL('../jobs/build-score.mjs',import.meta.url).href)};
    import {requireDisposable} from ${JSON.stringify(new URL('../jobs/safety.mjs',import.meta.url).href)};
    const context=createContext({process:{env:{}},console}), env=context.process.env;
    let acquired=0,cleaned=0;
    const stubs={
      'node:assert/strict':{default:assert},'node:perf_hooks':{performance},
      'node:fs/promises':{readFile},'node:path':{join:()=>''},yaml:{default:{}},
      '../../minds/core/index.js':{initialMemory:()=>{},step:()=>{}},
      '../../driver/conformance/fixture.mjs':{fixture:async t=>{acquired++;t.after(()=>{cleaned++;});throw Error('partial acquisition');},until:()=>{}},
      '../../driver/conformance/blocks-fixture.mjs':{xyz:()=>'',blockViews:()=>{},handViews:()=>{}},
      '../../driver/conformance/haul-owner-fixture.mjs':{ownerChest:()=>{}},
      './safety.mjs':{requireDisposable},'./build-score.mjs':{validateBuildTask}
    };
    const source=await readFile(${JSON.stringify(new URL('../jobs/build-paper.mjs',import.meta.url).pathname)},'utf8');
    const m=new SourceTextModule(source,{context,initializeImportMeta(meta){meta.url='file:///not-acquired/build-paper.mjs';}});
    await m.link(spec=>{const values=stubs[spec];assert.ok(values,spec);return new SyntheticModule(Object.keys(values),function(){for(const [k,v] of Object.entries(values))this.setExport(k,v);},{context});});
    await m.evaluate();
    const task=${JSON.stringify(corpus.tasks[0])};
    await assert.rejects(m.namespace.runBuild(task),/requires/);assert.equal(acquired,0);
    Object.assign(env,{CRAFTMAX_JOBS_DISPOSABLE:'yes',CRAFTMAX_STATE:'/owned',MC_HOST:'127.0.0.1',MC_PORT:'42665',RCON_PORT:'42675',ADAPTER_PORT:'42680'});
    for(const key of ['CRAFTMAX_PROXY_URL','CRAFTMAX_CONFIG']){env[key]='override';await assert.rejects(m.namespace.runBuild(task),/without endpoint/);delete env[key];assert.equal(acquired,0);}
    await assert.rejects(m.namespace.runBuild({...task,world:{command:'op Owner'}}));assert.equal(acquired,0);
    await assert.rejects(m.namespace.runBuild(task),/partial acquisition/);assert.equal(acquired,1);assert.equal(cleaned,1);
    console.log('host controls passed');`;
  const result=spawnSync(process.execPath,['--experimental-vm-modules','--input-type=module','-e',script],{encoding:'utf8',timeout:10000});
  assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/host controls passed/);
});
