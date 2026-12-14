// Synthetic adapter fixtures; exercises real installed policies and wire validation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runCogentSkill, executableSkills, skillPrompt } from '../../../skills/cogent/native-dispatch.mjs';
import { FixtureAide, config } from '../../../skills/cogent/tests/fixture.mjs';
import { Homestead } from '../../../skills/cogent/tests/homestead-fixture.mjs';

const advertised = () => ['mc.query', ...Object.keys(config.operations)];
function options(io = new FixtureAide()) {
  return { io, skill: 'gather-wood', params: { count: 4 }, taskId: 'macro', advertised,
    check() {}, state: () => io.state(), act: async (op, args, deadline_s) => ({ source: 'adapter', result: op === 'mc.query'
      ? await io.pull(config.query, { body: config.body, deadline_s, args })
      : await io.act(config.operations[op], { body: config.body, deadline_s, args }) }) };
}
test('gather-wood runs installed policy and emits bounded real collect arguments for 100 logs', async () => {
  const o = options(); o.params.count = 100;
  o.io.blocks.clear();
  for (let x = 0; x < 100; x++) o.io.blocks.set(`${x},64,0`, 'minecraft:oak_log');
  const result = await runCogentSkill(o);
  assert.equal(result.result.status, 'done');
  assert.equal(o.io.items['minecraft:oak_log'], 102);
  assert.deepEqual(o.io.calls.filter(c => c.method === 'act').map(c => c.payload.args.count), [64, 36]);
});
test('fell-and-replant executes goto/dig/place through the same wire boundary', async () => {
  const world = new Homestead().block(1,63,0,'dirt').block(1,64,0,'oak_log').block(1,65,0,'oak_log').block(1,66,0,'oak_leaves');
  world.items['minecraft:oak_sapling'] = 1;
  const o = options(); o.skill = 'fell-and-replant'; o.params = { at: { x:1,y:64,z:0 } };
  o.state = () => { const s=o.io.state(); s.data.pos = world.pos; s.data.inventory = Object.entries(world.items).filter(([,count])=>count>0).map(([item,count])=>({item,count})); s.data.near = world.obs().near.map(b=>({pos:b.pos,block:b.name})); return s; };
  o.act = async (op,args) => {
    if (op === 'mc.query') { const s=o.state(); return {source:'adapter',result:{status:'done',code:'queried',note:'',evidence:{what:args.what,...(args.what==='inventory'?{inventory:s.data.inventory}:args.what==='nearest_blocks'?{blocks:s.data.near}:{entities:[]})}}}; }
    world.calls.push({kind:op.slice(3),...args});
    return {source:'adapter',result:world.execute({kind:op.slice(3),...args})};
  };
  assert.equal((await runCogentSkill(o)).result.status,'done');
  assert.deepEqual(world.calls.map(c=>c.kind),['goto','dig','goto','dig','place']);
  assert.equal(world.blocks.get('1,64,0'),'minecraft:oak_sapling');
});
for (const kind of ['unknown','disallowed','aside','invalid params']) test(`${kind} fails closed before adapter calls`,async()=>{
  const o=options();
  if(kind==='unknown') o.skill='../arbitrary';
  if(kind==='disallowed') o.advertised=()=>['mc.query','mc.goto'];
  if(kind==='aside') o.aside=()=>[{skill_id:'gather-wood'}];
  if(kind==='invalid params') o.params={count:0};
  await assert.rejects(runCogentSkill(o)); assert.equal(o.io.calls.length,0);
});
for (const kind of ['Stop','steering','capability removal']) test(`${kind} between primitives prevents all subsequent operations`,async()=>{
  const o=options(); let cancelled=false;
  o.check=()=>{if(cancelled && kind!=='capability removal') throw Error(kind);};
  o.advertised=()=>cancelled && kind==='capability removal'?['mc.query']:advertised();
  const act=o.act; o.act=async(...args)=>{ const result=await act(...args); if(args[0]==='mc.collect') cancelled=true; return result; };
  await assert.rejects(runCogentSkill(o));
  assert.equal(o.io.calls.filter(c=>c.method==='act').length,1);
  assert.equal(o.io.calls.length,4);
});
test('adapter rejection terminates without bypass/retry',async()=>{
  const o=options(); o.io.failures.push({status:'rejected',code:'not_in_claim',note:'protected',evidence:{}});
  assert.equal((await runCogentSkill(o)).result.code,'not_in_claim');
  assert.equal(o.io.calls.filter(c=>c.method==='act').length,1);
});
test('mismatched successful query never becomes successful macro completion', async()=>{
  const o=options(); o.act=async()=>({source:'adapter',result:{status:'done',evidence:{what:'wrong'}}});
  await assert.rejects(runCogentSkill(o),/mismatched skill query/);
});
test('Slow receives executable IDs and full parameter bounds, not passive metadata',()=>{
  const product={advertisedOps:advertised(),coworldMemory:{setAside:[]}};
  const p=JSON.parse(skillPrompt(product,JSON.stringify({instruction:'choose',catalog:{skills:[]}})));
  assert.equal(p.executable_skills.find(s=>s.id==='gather-wood').parameters.properties.count.maximum,4096);
  assert.ok(p.executable_skills.find(s=>s.id==='fell-and-replant').parameters.properties.at);
  assert.ok(!executableSkills(['mc.query']).some(s=>s.id==='gather-wood'));
});
