import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { planOptional, executeOptional } from '../src/optional-acts.mjs';
import { validateParams, validateResult, validateMessage, SPEC_DIR } from '../src/schema.mjs';

const dirt = 'minecraft:dirt', air = 'minecraft:air';
const box = { x: 0, y: 64, z: 0, x2: 1, y2: 64, z2: 0 };
const helper = (...ops) => ({ body: 'h_1', capabilities: { ops } });
const pos = x => ({ x, y: 64, z: 0 });
function fixture(ops = ['mc.dig', 'mc.place'], handler) {
  const calls = [];
  return { body: helper(...ops), calls, connector: { async act(op, body, args, options) {
    const call = { op, body, args, options }; calls.push(call);
    if (handler) return handler(call, calls.length);
    return { result: { status: 'done', code: op === 'mc.dig' ? 'broken' : 'placed', note: '',
      evidence: { changed: [{ pos: { x: args.x, y: args.y, z: args.z }, from: op === 'mc.dig' ? args.expectedBlock : air, to: op === 'mc.dig' ? air : args.block }], held: null } } };
  } } };
}
const execute = (f, op, args, options = {}) => executeOptional(f.connector, f.body, op, args, options);

test('planner normalizes inclusive corners and orders clear top-down vs fill bottom-up', () => {
  const a = { x: 1, y: 65, z: 1, x2: 0, y2: 64, z2: 0 };
  assert.deepEqual(planOptional('mc.clear_area', a), [
    { x: 1, y: 65, z: 1 }, { x: 0, y: 65, z: 1 }, { x: 1, y: 65, z: 0 }, { x: 0, y: 65, z: 0 },
    { x: 1, y: 64, z: 1 }, { x: 0, y: 64, z: 1 }, { x: 1, y: 64, z: 0 }, { x: 0, y: 64, z: 0 },
  ]);
  assert.deepEqual(planOptional('mc.fill_area', { ...a, block: dirt }).map(p => p.y), [64,64,64,64,65,65,65,65]);
  assert.equal(planOptional('mc.clear_area', { ...box, x2: 95 }).length, 96);
  assert.throws(() => planOptional('mc.clear_area', { ...box, x2: 96 }), { code: 'invalid_region' });
  assert.throws(() => planOptional('mc.collect', box), /unsupported/);
});

test('floor excludes ground before reads or primitive dispatch, including reversed corners', async () => {
  const args = {x:0,y:78,z:0,x2:0,y2:75,z2:0,floor_y:76};
  assert.deepEqual(planOptional('mc.clear_area',args),[{x:0,y:78,z:0},{x:0,y:77,z:0}]);
  const f=fixture();
  const r=await execute(f,'mc.clear_area',args,{readBlock:async p=>{
    assert.ok(p.y>76,'protected cells must not be read');return 'minecraft:stone';
  }});
  assert.equal(r.evidence.completed,2);assert.ok(f.calls.every(c=>c.args.y>76));
  assert.deepEqual(planOptional('mc.clear_area',{...args,floor_y:78}),[]);
  assert.throws(()=>planOptional('mc.clear_area',{...args,y2:-2048}),{code:'invalid_region'});
  for(const floor_y of [76.5,'76',null,2048,-2049])
    assert.equal(validateParams('mc.clear_area',{body:'h_1',deadline_s:10,args:{...args,floor_y}}).ok,false);
  const forged=fixture(['mc.clear_area'],()=>({result:{status:'done',code:'area_cleared',note:'',evidence:{
    changed:[{pos:{x:0,y:76,z:0},from:'minecraft:stone',to:air}],skipped:[],completed:1}}}));
  await assert.rejects(execute(forged,'mc.clear_area',args),/contradictory progress/);
});

test('all four shapes use the same fill planner and hollow retains floor and roof', () => {
  for (const [shape, size] of Object.entries({ floor: {x:3,y:1,z:3}, wall: {x:3,y:3,z:1}, pillar: {x:1,y:5,z:1}, hut: {x:3,y:3,z:3} })) {
    const args = { ...pos(0), shape, size, block: dirt };
    const expected = planOptional('mc.fill_area', { ...pos(0), x2: size.x-1, y2: 64+size.y-1, z2: size.z-1, hollow: shape === 'hut', block: dirt });
    assert.deepEqual(planOptional('mc.blueprint', args), expected);
  }
  const hut = planOptional('mc.blueprint', { ...pos(0), shape:'hut', size:{x:3,y:3,z:3}, block:dirt });
  assert.equal(hut.length, 26);
  assert.ok(hut.some(p => p.x === 1 && p.z === 1 && p.y === 64));
  assert.ok(hut.some(p => p.x === 1 && p.z === 1 && p.y === 66));
  assert.ok(!hut.some(p => p.x === 1 && p.z === 1 && p.y === 65));
});

test('planner rejects invalid dimensions, schema values, envelope volumes and expanded bounds', () => {
  const shape = { ...pos(0), shape:'hut', size:{x:3,y:3,z:3}, block:dirt };
  for (const args of [
    {...shape, shape:'floor'}, {...shape, shape:'wall'}, {...shape, shape:'pillar'},
    {...shape, size:{x:5,y:5,z:5}}, {...shape, size:{x:0,y:1,z:1}},
    {...shape, x:30000000}, {...shape, y:2047}, {...shape, z:30000000},
    {...shape, shape:'castle'}, {...shape, replace:true}, {...shape, block:'dirt'},
  ]) assert.throws(() => planOptional('mc.blueprint', args), {code:'invalid_region'});
  assert.equal(validateParams('mc.clear_area', {body:'h_1',deadline_s:60,args:{...box,x2:96}}).ok,true, 'volume is a runtime check');
});

test('native advertised dispatch is exactly one act, without reads or speculative fallback', async () => {
  const receipt = {status:'done',code:'area_cleared',note:'',evidence:{changed:[],skipped:planOptional('mc.clear_area',box).map(pos=>({pos,code:'already_air'})),completed:0}};
  const f = fixture(['mc.clear_area'], () => ({result:receipt}));
  assert.deepEqual(await execute(f,'mc.clear_area',box),receipt);
  assert.deepEqual(f.calls,[{op:'mc.clear_area',body:'h_1',args:box,options:{deadline_s:60}}]);
  const refused = fixture(['mc.clear_area','mc.dig'], () => ({result:{status:'rejected',code:'unsupported',note:'',evidence:{}}}));
  assert.equal((await execute(refused,'mc.clear_area',box)).code,'unsupported');
  assert.equal(refused.calls.length,1);
});

test('fallback requires trusted observations and advertised required primitives before any act', async () => {
  const f=fixture();
  await assert.rejects(execute(f,'mc.fill_area',{...box,block:dirt}),/readBlock/);
  await assert.rejects(execute(f,'mc.clear_area',box,{readBlock:async()=>undefined}),/known resource ID/);
  await assert.rejects(execute(f,'mc.clear_area',box,{deadline_s:0}),/deadline_s/);
  await assert.rejects(execute(f,'mc.clear_area',box,{deadline_s:61}),/deadline_s/);
  const no=fixture([]);
  await assert.rejects(execute(no,'mc.clear_area',box,{readBlock:async()=>dirt}),/advertised mc.dig/);
  assert.equal(f.calls.length,0);assert.equal(no.calls.length,0);
});

test('forceFallback uses serial required acts even when composite is advertised', async () => {
  const f=fixture(['mc.clear_area','mc.dig']);
  const r=await execute(f,'mc.clear_area',box,{forceFallback:true,readBlock:async()=>dirt});
  assert.equal(r.code,'area_cleared');assert.equal(r.evidence.completed,2);
  assert.deepEqual(f.calls.map(c=>c.op),['mc.dig','mc.dig']);
  assert.deepEqual(f.calls.map(c=>c.args.expectedBlock),[dirt,dirt]);
  assert.equal(validateResult('mc.clear_area',r).ok,true);
});

test('skips already-air/occupied and host claim exclusions, never reads omitted blocks as air', async () => {
  const clear=fixture();
  let r=await execute(clear,'mc.clear_area',box,{readBlock:async p=>p.x===0?air:dirt});
  assert.deepEqual(r.evidence.skipped,[{pos:pos(0),code:'already_air'}]);
  assert.equal(r.evidence.completed,1);assert.equal(clear.calls.length,1);
  const fill=fixture();
  r=await execute(fill,'mc.fill_area',{...box,block:dirt},{readBlock:async p=>{
    if(p.x===1)throw Object.assign(new Error('claim excluded before read'),{code:'not_in_claim'});
    return dirt;
  }});
  assert.deepEqual(r.evidence.skipped,[{pos:pos(0),code:'occupied'},{pos:pos(1),code:'not_in_claim'}]);
  assert.equal(r.evidence.completed,0);assert.equal(fill.calls.length,0);
});

test('primitive claim refusal is skipped; all other failures stop with aggregate confirmed receipts', async () => {
  for(const [status,code] of [['rejected','out_of_reach'],['rejected','no_item'],['failed','interrupted'],['timed_out','deadline'],['cancelled','stopped']]) {
    const f=fixture(undefined,(call,n)=>({result:n===1?{status:'done',code:'placed',note:'',evidence:{changed:[{pos:pos(0),from:air,to:dirt}],held:null}}:{status,code,note:'stop',evidence:{}}}));
    const r=await execute(f,'mc.fill_area',{...box,x2:2,block:dirt},{readBlock:async()=>air});
    assert.equal(r.status,status==='rejected'?'failed':status);assert.equal(r.code,status==='rejected'?'interrupted':code);assert.equal(r.evidence.completed,1);
    if(status==='rejected')assert.match(r.note,new RegExp(code));
    assert.deepEqual(r.evidence.changed,[{pos:pos(0),from:air,to:dirt}]);assert.equal(f.calls.length,2);
  }
  const f=fixture(undefined,()=>({result:{status:'rejected',code:'not_in_claim',note:'',evidence:{}}}));
  const r=await execute(f,'mc.clear_area',box,{readBlock:async()=>dirt});
  assert.equal(r.status,'done');assert.equal(r.evidence.completed,0);
  assert.deepEqual(r.evidence.skipped,[{pos:pos(0),code:'not_in_claim'},{pos:pos(1),code:'not_in_claim'}]);
});

test('does not fabricate successful mutations from empty or mismatched primitive receipts', async () => {
  const noop=fixture(undefined,()=>({result:{status:'done',code:'placed',note:'',evidence:{changed:[{pos:pos(0),from:air,to:air}],held:null}}}));
  await assert.rejects(execute(noop,'mc.fill_area',{...box,block:air},{readBlock:async()=>air}),/receipt/);
  for(const changes of [[],[{pos:pos(9),from:air,to:dirt}],[{pos:pos(0),from:dirt,to:dirt}]]) {
    const f=fixture(undefined,()=>({result:{status:'done',code:'placed',note:'',evidence:{changed:changes,held:null}}}));
    await assert.rejects(execute(f,'mc.fill_area',{...box,block:dirt},{readBlock:async()=>air}),/receipt/);
    assert.equal(f.calls.length,1);
  }
});

test('transport/read exceptions retain committed evidence without retrying', async () => {
  const f=fixture();
  await assert.rejects(execute(f,'mc.clear_area',box,{readBlock:async p=>{if(p.x===1)throw new Error('observation unavailable');return dirt;}}),error=>{
    assert.match(error.message,/unavailable/);assert.equal(error.evidence.completed,1);return true;
  });
  assert.equal(f.calls.length,1);
  const broken=fixture(undefined,()=>{throw new Error('socket closed');});
  await assert.rejects(execute(broken,'mc.clear_area',box,{readBlock:async()=>dirt}),error=>{
    assert.equal(error.evidence.completed,0);return true;
  });
  assert.equal(broken.calls.length,1);
});

test('one monotonic deadline includes reads and prohibits dispatch after budget', async () => {
  const f=fixture();
  let read = false;
  const r=await execute(f,'mc.fill_area',{...box,block:dirt},{deadline_s:2,readBlock:async()=>{read=true;await new Promise(resolve=>setTimeout(resolve,1100));return air;}});
  assert.equal(read,true);
  assert.equal(r.status,'timed_out');assert.equal(r.code,'deadline');
  assert.equal(r.evidence.completed,0);assert.equal(f.calls.length,0);
});

test('late foreign-cell observation cannot turn expired fallback into done; earlier progress survives', async () => {
  const f=fixture();let reads=0;
  const r=await execute(f,'mc.clear_area',{...box,x2:1},{deadline_s:2,readBlock:async()=>{
    if(++reads===1)return dirt;
    await new Promise(resolve=>setTimeout(resolve,2100));
    throw Object.assign(new Error('foreign'),{code:'not_in_claim'});
  }});
  assert.equal(r.status,'timed_out');assert.equal(r.code,'deadline');
  assert.equal(r.evidence.completed,1);assert.equal(r.evidence.changed.length,1);
  assert.deepEqual(r.evidence.skipped,[]);assert.equal(f.calls.length,1);
});

test('late final primitive receipt times out while preserving confirmed changes and held state', async () => {
  for (const rejected of [false, true]) {
    const f=fixture(undefined, async ({args}, n)=>{
      if(n===2)await new Promise(resolve=>setTimeout(resolve,2100));
      return {result:rejected && n===2
        ? {status:'rejected',code:'not_in_claim',note:'',evidence:{}}
        : {status:'done',code:'broken',note:'',evidence:{changed:[{pos:{x:args.x,y:args.y,z:args.z},from:dirt,to:air}],held:{item:dirt,count:n}}}};
    });
    const r=await execute(f,'mc.clear_area',box,{deadline_s:2,readBlock:async()=>dirt});
    assert.equal(r.status,'timed_out');assert.equal(r.code,'deadline');
    assert.equal(r.evidence.completed,rejected?1:2);
    assert.equal(r.evidence.changed.length,rejected?1:2);
    assert.deepEqual(r.evidence.held,{item:dirt,count:rejected?1:2});
    assert.deepEqual(r.evidence.skipped,[]);assert.equal(f.calls.length,2);
  }
});

test('fallback blueprint and fill execute deterministic cells with no replace or navigation', async () => {
  for (const op of ['mc.fill_area','mc.blueprint']) {
    const f=fixture();
    const args=op==='mc.fill_area'?{...box,block:dirt}:{...pos(0),shape:'pillar',size:{x:1,y:2,z:1},block:dirt};
    const r=await execute(f,op,args,{readBlock:async()=>air});
    assert.equal(r.code,op==='mc.fill_area'?'area_filled':'blueprint_built');
    assert.deepEqual(f.calls.map(c=>({x:c.args.x,y:c.args.y,z:c.args.z})),planOptional(op,args));
    assert.ok(f.calls.every(c=>c.op==='mc.place'&&c.options.deadline_s>=1&&c.options.deadline_s<=60));
    assert.equal(validateResult(op,r).ok,true);
  }
});

test('96-cell fallback stays serial and receipts aggregate all committed changes', async () => {
  let active = 0;
  const f = fixture(undefined, async ({args}) => {
    assert.equal(++active, 1);
    await new Promise(resolve => setImmediate(resolve));
    active--;
    return {result:{status:'done',code:'placed',note:'',evidence:{changed:[{pos:{x:args.x,y:args.y,z:args.z},from:air,to:dirt}],held:null}}};
  });
  const r = await execute(f,'mc.fill_area',{...box,x2:95,block:dirt},{readBlock:async()=>air});
  assert.equal(r.evidence.completed,96);assert.equal(r.evidence.changed.length,96);
  assert.equal(f.calls.length,96);assert.equal(validateResult('mc.fill_area',r).ok,true);
  assert.deepEqual(f.calls.map(c=>c.args.x),Array.from({length:96},(_,x)=>x));
});

test('protocol failures never fall back or retry and paced admission is refused', async () => {
  for(const ops of [['mc.clear_area','mc.dig'],['mc.dig']]) {
    const f=fixture(ops,()=>({error:{message:'bad arguments'}}));
    await assert.rejects(execute(f,'mc.clear_area',box,{readBlock:async()=>dirt}),/bad arguments/);
    assert.equal(f.calls.length,1);
  }
  const f=fixture();f.connector.pace=true;
  await assert.rejects(execute(f,'mc.clear_area',box,{readBlock:async()=>dirt}),/unpaced Connector/);
  assert.equal(f.calls.length,0);
});

test('short fallback budget dispatches nothing; an unresolved observation is bounded', async () => {
  const f=fixture();let reads=0;
  const short=await execute(f,'mc.clear_area',box,{deadline_s:1,readBlock:async()=>{reads++;return dirt;}});
  assert.equal(short.status,'timed_out');assert.equal(reads,0);assert.equal(f.calls.length,0);
  const started=performance.now();
  const hung=await Promise.race([
    execute(f,'mc.clear_area',box,{deadline_s:2,readBlock:()=>{reads++;return new Promise(()=>{});}}),
    new Promise(resolve=>setTimeout(()=>resolve(null),2500)),
  ]);
  assert.ok(hung,'observation must not outlive the budget');assert.equal(hung.status,'timed_out');
  assert.equal(hung.evidence.completed,0);assert.equal(reads,1);assert.equal(f.calls.length,0);
  assert.ok(performance.now()-started<2500);
});

test('native progress must match planned cells, mutations, status and complete coverage', async () => {
  const args={...box,block:dirt};
  const good={status:'done',code:'area_filled',note:'',evidence:{changed:planOptional('mc.fill_area',args).map(pos=>({pos,from:air,to:dirt})),skipped:[],completed:2}};
  const bad=[];
  let r=structuredClone(good);r.evidence.completed=1;bad.push(r);
  r=structuredClone(good);r.evidence.changed[1].pos=pos(0);bad.push(r);
  r=structuredClone(good);r.evidence.changed[1].pos=pos(9);bad.push(r);
  r=structuredClone(good);r.evidence.changed[1].to='minecraft:stone';bad.push(r);
  r=structuredClone(good);r.evidence.changed.pop();r.evidence.completed=1;bad.push(r);
  bad.push({status:'timed_out',code:'deadline',note:'',evidence:{}});
  bad.push({status:'rejected',code:'not_in_claim',note:'',evidence:good.evidence});
  for(const receipt of bad){const f=fixture(['mc.fill_area'],()=>({result:receipt}));await assert.rejects(execute(f,'mc.fill_area',args),/receipt/);assert.equal(f.calls.length,1);}
  const f=fixture(['mc.fill_area'],()=>({result:good}));assert.deepEqual(await execute(f,'mc.fill_area',args),good);
});

test('native partial progress permits hover-dependent layer order but rejects later layers and no-op changes', async () => {
  const args={...box,block:dirt};
  for(const evidence of [
    {changed:[{pos:pos(1),from:air,to:dirt}],skipped:[],completed:1},
    {changed:[],skipped:[{pos:pos(1),code:'occupied'}],completed:0},
  ]) {
    const receipt={status:'timed_out',code:'deadline',note:'',evidence};
    const f=fixture(['mc.fill_area'],()=>({result:receipt}));
    assert.deepEqual(await execute(f,'mc.fill_area',args),receipt);
  }
  const later={status:'timed_out',code:'deadline',note:'',evidence:{changed:[{pos:{...pos(1),y:box.y+1},from:air,to:dirt}],skipped:[],completed:1}};
  await assert.rejects(execute(fixture(['mc.fill_area'],()=>({result:later})),'mc.fill_area',{...args,y2:box.y+1}),/receipt/);
  for (const evidence of [
    {changed:[{pos:pos(0),from:air,to:air}],skipped:[],completed:1},
  ]) {
    const f=fixture(['mc.fill_area'],()=>({result:{status:'timed_out',code:'deadline',note:'',evidence}}));
    await assert.rejects(execute(f,'mc.fill_area',{...args,block:evidence.changed[0]?.to ?? dirt}),/receipt/);
  }
  const receipt={status:'timed_out',code:'deadline',note:'',evidence:{changed:[{pos:pos(1),from:air,to:dirt}],skipped:[{pos:pos(0),code:'occupied'}],completed:1}};
  const f=fixture(['mc.fill_area'],()=>({result:receipt}));
  assert.deepEqual(await execute(f,'mc.fill_area',args),receipt);
});

test('partial primitive admission rejection matches native aggregate interruption and preserves refusal reason', async () => {
  const f=fixture(undefined,({args},n)=>({result:n===1
    ? {status:'done',code:'placed',note:'',evidence:{changed:[{pos:pos(args.x),from:air,to:dirt}],held:null}}
    : {status:'rejected',code:'no_item',note:'Hand empty.',evidence:{}}}));
  const result=await execute(f,'mc.fill_area',{...box,block:dirt},{readBlock:async()=>air});
  assert.equal(result.status,'failed');assert.equal(result.code,'interrupted');
  assert.equal(result.evidence.completed,1);assert.match(result.note,/no_item/);
  assert.equal(validateResult('mc.fill_area',result).ok,true);
});

test('rejected primitive cannot contribute contradictory changed evidence', async () => {
  const f=fixture(undefined,()=>({result:{status:'rejected',code:'not_in_claim',note:'',evidence:{changed:[{pos:pos(0),from:dirt,to:air}]}}}));
  await assert.rejects(execute(f,'mc.clear_area',box,{readBlock:async()=>dirt}),e=>{assert.equal(e.evidence.completed,0);assert.match(e.message,/receipt/);return true;});
  assert.equal(f.calls.length,1);
});

test('optional schemas enforce evidence bounds and all new examples validate as declared', () => {
  for(const op of ['mc.clear_area','mc.fill_area','mc.blueprint']) {
    const code={'mc.clear_area':'area_cleared','mc.fill_area':'area_filled','mc.blueprint':'blueprint_built'}[op];
    const r={status:'done',code,note:'',evidence:{changed:[],skipped:[],completed:0}};
    assert.equal(validateResult(op,r).ok,true);
    for(const field of ['changed','skipped','completed']) {
      const bad=structuredClone(r);delete bad.evidence[field];assert.equal(validateResult(op,bad).ok,false);
    }
    const bad=structuredClone(r);bad.evidence.skipped=[{pos:pos(0),code:'unseen'}];assert.equal(validateResult(op,bad).ok,false);
    bad.evidence.skipped=Array.from({length:2001},()=>({pos:pos(0),code:'already_air'}));assert.equal(validateResult(op,bad).ok,false);
    bad.evidence.skipped=[];bad.evidence.changed=Array.from({length:2001},()=>({pos:pos(0),from:dirt,to:air}));assert.equal(validateResult(op,bad).ok,false);
  }
  for(const which of ['valid','invalid'])for(const name of readdirSync(`${SPEC_DIR}/examples/${which}`)) {
    if(!/mc\.(clear_area|fill_area|blueprint)|invalid_region/.test(name))continue;
    const e=JSON.parse(readFileSync(`${SPEC_DIR}/examples/${which}/${name}`,'utf8'));
    assert.equal(validateMessage(e.direction,e.message,{op:e.op}).ok,which==='valid',name);
  }
});
