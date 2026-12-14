import test from 'node:test';
import assert from 'node:assert/strict';
import { actWithApproach } from '../native-approach.mjs';
import { clearBox, clearChunks } from '../native-approach.mjs';
const args = { x: 0, y: 64, z: 0, x2: 11, y2: 71, z2: 11, floor_y: 64 };
const done = evidence => ({ source: 'adapter', result: { status: 'done', code: 'area_cleared', evidence } });
const volume = a => (a.x2-a.x+1)*(a.y2-a.y+1)*(a.z2-a.z+1);

test('one executor invocation clears 12x8x12 top-down with bounded calls and automatic approach', async () => {
  const seen = new Set(), calls = []; let approached = false;
  const act = async (op, a) => {
    calls.push({ op, a });
    if (op === 'mc.goto') { approached = true; return done({}); }
    assert.ok(volume(a) <= 96);
    assert.ok(a.y > args.floor_y);
    assert.equal(a.blocks, undefined, 'site clear has no material filter');
    if (!approached) return { source: 'adapter', result: { status: 'rejected', code: 'out_of_reach' } };
    approached = false;
    const changed = [];
    for (let x=a.x;x<=a.x2;x++) for (let y=a.y;y<=a.y2;y++) for (let z=a.z;z<=a.z2;z++) {
      const key = `${x},${y},${z}`; assert.ok(!seen.has(key)); seen.add(key); changed.push({x,y,z});
    }
    return done({ completed: changed.length, changed, skipped: [] });
  };
  const out = await actWithApproach({ act, op: 'mc.clear_area', args, playProfile: 'creative-sandbox' });
  assert.equal(out.result.status, 'done');
  assert.equal(out.result.evidence.completed, 12*7*12);
  assert.equal(seen.size, 1008);
  assert.ok(calls.some(c=>c.op==='mc.goto'));
  assert.ok(JSON.stringify(out).length < 1000);
  assert.deepEqual(out.result.evidence.bounds,args);
});

test('preemption after a pending chunk sends no further chunk or approach', async () => {
  let current=true, finish; const calls=[];
  const pending = actWithApproach({ op:'mc.clear_area', args, playProfile:'creative-sandbox', shouldContinue:()=>current,
    act:async op=>{calls.push(op); return new Promise(resolve=>{finish=resolve;});} });
  await Promise.resolve(); current=false; finish(done({ completed:3 }));
  const out=await pending;
  assert.deepEqual(calls,['mc.clear_area']);
  assert.equal(out.result.status,'cancelled'); assert.equal(out.result.evidence.completed,3);
});

test('bulk limits, floor-only no-op, filtered args and failed receipts', async () => {
  assert.equal(clearBox({...args,x2:100}),undefined);
  assert.equal(clearBox({...args,floor_y:undefined}),undefined);
  assert.equal(clearChunks({...args,floor_y:100}).length,0);
  const blocks=['minecraft:oak_log'];
  let n=0;
  const out=await actWithApproach({op:'mc.clear_area',args:{...args,blocks},playProfile:'creative-sandbox',act:async(op,a)=>{
    n++; assert.deepEqual(a.blocks,blocks);
    return {source:'adapter',result:{status:'failed',code:'interrupted',evidence:{completed:2,skipped:[{code:'protected'}]}}};
  }});
  assert.equal(n,1); assert.equal(out.result.status,'failed');
  assert.equal(out.result.evidence.completed,2); assert.deepEqual(out.result.evidence.skipped_summary,{protected:1});
});

test('parallel helpers keep one committed bulk operation and bounded wire calls', async () => {
  const { NativeParcels } = await import('../native-parcels.mjs');
  const calls=[], remembered=[];
  let active=0, peak=0;
  const parcels=new NativeParcels({workers:()=>[helper],changed(){}});
  function worker(body) {
    const route={};
    return { body, route, epoch:0, activeGoal:'clear', playProfile:'creative-sandbox',
      bodyObservation:{moves:'fly'},advertisedOps:['mc.clear_area'],current:()=>true,
      connector:{routes:new Map([[body,route]])},bodyBinding:{acquire:()=>({}),act:async(_,op,a)=>{
        assert.equal(op,'mc.clear_area'); assert.ok(volume(a)<=96); assert.ok(a.y>64);
        calls.push({body,a}); active++; peak=Math.max(peak,active);
        await new Promise(resolve=>setTimeout(resolve,1)); active--;
        return done({completed:volume(a),changed:[],skipped:[]});
      }},observeAction(){},onAction(){},tel(){},observeBuild(){},
      rememberReceipt:async(op,a,r)=>remembered.push(r),deckOpen:()=>true };
  }
  const leader=worker('Pip'),helper=worker('Dot');
  const out=await parcels.run(leader,{id:'clear',correlation_id:'turn'},'mc.clear_area',args,[],0);
  assert.equal(out.result.status,'done'); assert.equal(out.result.evidence.completed,1008);
  assert.ok(peak>1); assert.deepEqual(new Set(calls.map(c=>c.body)),new Set(['Pip','Dot']));
  assert.equal(remembered.length,calls.length,'keep original adapter receipts in world memory');
});

