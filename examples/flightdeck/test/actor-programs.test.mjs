import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { minecraftPrograms, programParams } from '../actor/programs.mjs';
// Use the production upstream interpreter, not a replacement script evaluator.
const source = process.env.COGLET_SOURCE ?? resolve(import.meta.dirname, '../../coglet-companion/.source/coglet');
const { runSkill } = await import(pathToFileURL(resolve(source, 'sdk/factory-runtime/index.mjs')));
const done = { source: 'adapter', result: { status: 'done' } };
const options = act => ({ primitives: { 'mc.clear_area': {}, 'mc.place': {}, 'mc.follow': {} }, act, tickMs: 100 });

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
