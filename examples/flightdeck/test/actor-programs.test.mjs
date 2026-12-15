import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { minecraftPrograms, programParams } from '../actor/programs.mjs';
// Use the production upstream interpreter, not a replacement script evaluator.
const source = process.env.COGLET_SOURCE ?? resolve(import.meta.dirname, '../../coglet-companion/.source/coglet');
const { runSkill } = await import(pathToFileURL(resolve(source, 'sdk/factory-runtime/index.mjs')));
const done = { source: 'adapter', result: { status: 'done' } };
const options = act => ({ primitives: { 'mc.clear_area': {}, 'mc.fill_area': {}, 'mc.place': {}, 'mc.follow': {} }, act, tickMs: 100 });

test('one clearing assignment sweeps >4 boxes with no mid-task planner calls', async () => {
  let slowCalls = 0;
  const plan = () => { slowCalls++; return programParams('clear_area', { bounds: {x:0,y:0,z:0,x2:9,y2:3,z2:3}, floor_y:0 }); };
  const params = plan(), cells = new Set(); let parcels = 0;
  const result = await runSkill(minecraftPrograms.clear_area, { ...options(async (op, a) => {
    assert.equal(op, 'mc.clear_area'); assert.ok(a.y > a.floor_y);
    assert.ok((a.x2-a.x+1)*(a.y2-a.y+1)*(a.z2-a.z+1) <= 96);
    for(let x=a.x;x<=a.x2;x++)for(let y=a.y;y<=a.y2;y++)for(let z=a.z;z<=a.z2;z++) {
      const key = `${x},${y},${z}`; assert.ok(!cells.has(key)); cells.add(key);
    }
    parcels++; return done;
  }), params });
  assert.equal(result.status, 'done'); assert.equal(cells.size, 120); assert.equal(parcels, 30); assert.equal(slowCalls, 1);
});

test('one build assignment executes 20 steps without planner pauses', async () => {
  let slowCalls = 1, acts = 0;
  const params = programParams('build_plan', {steps:Array.from({length:20}, (_,x) => ({op:'mc.place',args:{x,y:1,z:0,block:'minecraft:stone'}}))});
  const result = await runSkill(minecraftPrograms.build_plan, {...options(async () => {acts++; return done;}),params});
  assert.equal(result.completed,20); assert.equal(acts,20); assert.equal(slowCalls,1);
});

test('genuine refusal terminates rather than retrying or claiming completion', async () => {
  let acts = 0;
  const result = await runSkill(minecraftPrograms.build_plan, {...options(async () => { acts++; return {source:'adapter',result:{status:'rejected',code:'not_in_claim'}}; }),
    params:programParams('build_plan',{steps:[{op:'mc.place',args:{}},{op:'mc.place',args:{}}]})});
  assert.equal(result.status,'needs_help'); assert.equal(acts,1);
});

test('two body programs have concurrently pending receipts; follow preempts cleanly', async () => {
  const controllers = [new AbortController(),new AbortController()];
  let ready = 0, both; const started = new Promise(r => { both = r; });
  const jobs = controllers.map(controller => runSkill(minecraftPrograms.follow_owner, {
    ...options(async (_op,_args,{signal}) => { if (++ready === 2) both(); return new Promise(resolve => signal.addEventListener('abort',()=>resolve(done),{once:true})); }),
    params:programParams('follow_owner',{}), signal:controller.signal,
  }).then(()=>assert.fail('follow must run until stopped'),e=>assert.equal(e.name,'CancelledError')));
  await started; const start = performance.now(); controllers.forEach(c=>c.abort()); await Promise.all(jobs);
  assert.ok(performance.now()-start < 200); assert.equal(ready,2);
});

test('confirmed floor and input budgets fail closed', () => {
  assert.throws(()=>programParams('clear_area',{x:0,y:1,z:0,x2:2,y2:2,z2:2}),/floor_y/);
  assert.throws(()=>programParams('follow_owner',{dist:-1}),/distance/);
  assert.throws(()=>programParams('build_plan',{steps:[{op:'factory.request',args:{}}]}),/build step/);
});
// Authored voxel port implementing the adapter air-only fill / filtered clear
// contract. This proves program geometry, not Paper fluid physics or live LLMs.
test('level_area makes a flat hillside pad without occluded probes or filling covered caves', async () => {
  const world = new Map(), key = (x,y,z) => `${x},${y},${z}`;
  for(let x=0;x<5;x++)for(let z=0;z<3;z++)for(let y=1;y<=5;y++)
    world.set(key(x,y,z), x<2 ? (y===1?'minecraft:air':y===5?'minecraft:oak_leaves':'minecraft:stone') : x===2&&y<=2 ? 'minecraft:water' : x===3&&y===2 ? 'minecraft:stone' : 'minecraft:air');
  let acts=0, hiddenProbes=0;
  const probes=new Set(), lastFill=new Map();
  const result=await runSkill(minecraftPrograms.level_area, {...options(async (op,a) => {
    acts++; assert.ok((a.x2-a.x+1)*(a.z2-a.z+1)<=4);
    const skipped=[];
    for(let x=a.x;x<=a.x2;x++)for(let z=a.z;z<=a.z2;z++) {
      const k=key(x,a.y,z), block=world.get(k);
      if(op==='mc.clear_area') {
        assert.ok(a.y>a.floor_y);
        if(a.y<=3) {
          assert.deepEqual(a.blocks,['minecraft:water']);
          assert.equal(a.x2,x); assert.equal(a.z2,z);
          probes.add(k);
          for(let above=a.y+1;above<=5;above++) {
            const cover=world.get(key(x,above,z));
            if(cover!=='minecraft:air'&&cover!=='minecraft:water') {
              hiddenProbes++;
              return {source:'adapter',result:{status:'failed',code:'out_of_reach'}};
            }
          }
        }
        if(block==='minecraft:air') skipped.push({code:'already_air',pos:{x,y:a.y,z}});
        else if(a.blocks&&!a.blocks.includes(block)) skipped.push({code:'filtered',pos:{x,y:a.y,z}});
        else world.set(k,'minecraft:air');
      } else {
        assert.equal(op,'mc.fill_area'); assert.ok(a.y<=3);
        assert.ok(probes.has(k),'fill only observed gaps');
        const column=key(x,0,z);
        assert.ok(a.y>(lastFill.get(column)??0),'fill each column bottom-up');
        lastFill.set(column,a.y);
        if(block!=='minecraft:air') skipped.push({code:'occupied',pos:{x,y:a.y,z}});
        else world.set(k,a.block);
      }
    }
    return {source:'adapter',result:{status:'done',evidence:{skipped}}};
  }),params:programParams('level_area',{bounds:{x:4,y:5,z:2,x2:0,y2:1,z2:0},floor_y:3})});
  assert.equal(result.status,'done'); assert.ok(acts>10); assert.equal(hiddenProbes,0);
  for(let x=0;x<5;x++)for(let z=0;z<3;z++)for(let y=1;y<=5;y++)
    assert.equal(world.get(key(x,y,z)),y>3?'minecraft:air':x<2?(y===1?'minecraft:air':'minecraft:stone'):x===3&&y<=2?(y===1?'minecraft:air':'minecraft:stone'):'minecraft:dirt');
  for(let x=0;x<5;x++)for(let z=0;z<3;z++) {
    assert.notEqual(world.get(key(x,3,z)),'minecraft:air','full flat surface');
    if(x<2) assert.ok(!probes.has(key(x,2,z)),'stop at intact floor');
    if(x===3) assert.ok(!probes.has(key(x,1,z)),'stop above covered cave');
  }
});
for(const code of ['not_in_claim','out_of_reach','unbreakable']) test(`level refuses ${code} without further effects`,async()=>{
  let acts=0;
  const result=await runSkill(minecraftPrograms.level_area,{...options(async()=>{acts++;return {source:'adapter',result:{status:'done',evidence:{skipped:[{code}]}}};}),params:programParams('level_area',{x:0,y:1,z:0,x2:0,y2:2,z2:0,floor_y:1})});
  assert.equal(result.status,'needs_help');assert.equal(acts,1);
});
test('level bounds include floor, lower fill depth is bounded, fill is solid',()=>{
  for(const extra of [{floor_y:4},{y:-2048},{fill_block:'minecraft:water'},{fill_block:'minecraft:air'},{blocks:['minecraft:stone']}])
    assert.throws(()=>programParams('level_area',{x:0,y:1,z:0,x2:1,y2:3,z2:1,floor_y:2,...extra}));
});
test('level admission counts drain and fill before any world effect',()=>{
  const box={x:0,y:1,z:0,x2:0,y2:2,z2:50000,floor_y:2};
  assert.throws(()=>programParams('level_area',box),/action budget/);
  assert.throws(()=>programParams('level_area',{...box,z2:25000}),/action budget/);
  assert.doesNotThrow(()=>programParams('level_area',{...box,z2:24999}));
  const mixed={x:0,y:1,z:0,x2:1,y2:5,z2:9999,floor_y:2};
  assert.doesNotThrow(()=>programParams('level_area',mixed));
  assert.throws(()=>programParams('level_area',{...mixed,y2:7}),/action budget/);
  assert.doesNotThrow(()=>programParams('level_area',{...mixed,y2:6}));
});
test('live schema advertises level only with both required area operations',async()=>{
  const {decisionSchema}=await import('../actor/schema.mjs');
  for(const ops of [[],['mc.clear_area'],['mc.fill_area'],['mc.clear_area','mc.fill_area']]) {
    const schema=decisionSchema(ops), allowed=schema.properties.action.anyOf[1].properties.skill.enum;
    assert.equal(allowed.includes('level_area'),ops.length===2);
    assert.equal(schema.properties.actions.anyOf[1].items.properties.skill.enum.includes('level_area'),ops.length===2);
  }
});
test('level never accepts water refilling an air gap as occupied terrain',async()=>{
  let acts=0;
  const result=await runSkill(minecraftPrograms.level_area,{...options(async(op)=>{
    acts++;
    return {source:'adapter',result:{status:'done',evidence:{skipped:[{code:op==='mc.fill_area'?'occupied':'already_air',pos:{x:0,y:1,z:0}}]}}};
  }),params:programParams('level_area',{x:0,y:1,z:0,x2:0,y2:1,z2:0,floor_y:1})});
  assert.equal(result.status,'needs_help');assert.equal(acts,2);
});
