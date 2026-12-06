import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateMessage} from '../src/schema.mjs';
import {roofPatches,pitPatches,cells,runJob,metrics,compareReports,assertDisposable,scene} from '../bench/jobs.mjs';

const key=p=>`${p.x},${p.y},${p.z}`;
test('T-JOB-throughput: exact bounded scene geometry',()=>{
  for(const [patches,n] of [[roofPatches(),200],[pitPatches(),75]]) {
    const ps=patches.flatMap(cells);assert.equal(ps.length,n);assert.equal(new Set(ps.map(key)).size,n);
    for(const p of ps)assert.ok(p.x>=-8&&p.x<=7&&p.z>=-8&&p.z<=7);
    for(const p of patches)assert.ok(cells(p).length<=96);
  }
});
for(const job of ['roof','pit','haul'])test(`T-JOB-throughput: ${job} paths match cells, stock and wire schema`,async()=>{
  const runs=[];
  for(const mode of ['required','optional']) {
    let held=0,stock=job==='roof'?200:job==='haul'?640:0,dest=0;const world=new Map(),calls=[];
    const out=await runJob(job,mode,async(op,args)=>{
      const message={jsonrpc:'2.0',id:`bench-${calls.length}`,method:op,params:{body:'h_bench',args,deadline_s:60}};
      const v=validateMessage('to_adapter',message);assert.ok(v.ok,JSON.stringify(v.errors));calls.push({op,args});
      if(op==='mc.take'){assert.ok(stock>=args.count);stock-=args.count;held+=args.count;}
      if(op==='mc.store'){assert.ok(held>=args.count);held-=args.count;dest+=args.count;}
      if(op==='mc.place'||op==='mc.dig'){held+=op==='mc.place'?-1:1;world.set(key(args),job==='roof'?'dirt':'air');}
      if(op==='mc.fill_area'||op==='mc.clear_area')for(const p of cells(args)){held+=job==='roof'?-1:1;world.set(key(p),job==='roof'?'dirt':'air');}
      assert.ok(held>=0&&held<=64,'one-stack bound');
      return {evidence:{completed:op==='mc.fill_area'||op==='mc.clear_area'?cells(args).length:1,skipped:[]}};
    });
    assert.equal(held,0);assert.equal(stock,0);assert.equal(dest,job==='pit'?75:job==='haul'?640:0);
    assert.equal(world.size,job==='roof'?200:job==='pit'?75:0);
    assert.equal(out.trips,job==='roof'?4:job==='pit'?2:10);
    assert.equal(calls.length,job==='roof'?(mode==='required'?258:108):job==='pit'?(mode==='required'?96:36):40);
    runs.push({world:[...world],stock,dest});
  }
  assert.deepEqual(runs[0],runs[1]);
});
test('T-JOB-throughput: partial composite does not become a success',async()=>{
  await assert.rejects(()=>runJob('roof','optional',async()=>({evidence:{completed:2,skipped:[]}})),/incomplete composite/);
});
test('T-JOB-throughput: real unit rates, no invalid time',()=>{
  assert.equal(metrics({job:'roof',mode:'required',latencyMs:50,wallMs:120000,actions:258,trips:4,units:200}).unitsPerMinute,100);
  assert.throws(()=>metrics({wallMs:0,actions:1}),/invalid measurement/);
  assert.throws(()=>metrics({wallMs:NaN,actions:1}),/invalid measurement/);
});
test('T-JOB-throughput: custom remote fixture override fails before destructive acquisition',()=>{
  assertDisposable({CRAFTMAX_THROUGHPUT_DISPOSABLE:'yes'});
  assert.throws(()=>assertDisposable({}),/disposable fixture/);
  assert.throws(()=>assertDisposable({CRAFTMAX_THROUGHPUT_DISPOSABLE:'yes',MC_HOST:'example.com'}),/loopback/);
  assert.throws(()=>assertDisposable({CRAFTMAX_THROUGHPUT_DISPOSABLE:'yes',CRAFTMAX_CONFIG:'remote.json'}),/custom CRAFTMAX_CONFIG/);
});
test('T-JOB-throughput: padded scenes retain all neighbours and support',()=>{
  for(const job of ['roof','pit','haul']) {
    const before=scene(job),after=scene(job,true);
    const changed=before.filter((v,i)=>v.block!==after[i].block);
    assert.equal(changed.length,job==='roof'?200:job==='pit'?75:0);
    assert.equal(before.length,job==='roof'?816:job==='pit'?245:135);
    assert.ok(after.some(v=>v.block==='minecraft:stone'),'independent support/floor checks');
    assert.ok(after.some(v=>v.block==='minecraft:air'),'independent air-shell checks');
  }
});
test('T-JOB-throughput: 10% guard rejects drift, duplicate/partial baselines and false accounting',()=>{
  // Synthetic numbers test arithmetic only; never benchmark evidence.
  const rows=['roof','pit','haul'].flatMap(job=>['required','optional'].flatMap(mode=>[0,50,150].map(addedRttMs=>
    ({job,mode,addedRttMs,wallMs:1000,units:200,actions:10,trips:4,verified:true}))));
  const baseline={status:'complete',rows};
  assert.equal(compareReports(rows,baseline).length,18);
  assert.equal(compareReports([{...rows[0],wallMs:1100}],baseline).length,1);
  assert.throws(()=>compareReports([{...rows[0],wallMs:1101}],baseline),/drift/);
  assert.throws(()=>compareReports(rows,{...baseline,status:'failed'}),/18 unique/);
  assert.throws(()=>compareReports(rows,{...baseline,rows:rows.slice(1)}),/18 unique/);
  assert.throws(()=>compareReports(rows,{...baseline,rows:rows.map(()=>rows[0])}),/18 unique/);
  assert.throws(()=>compareReports([rows[0],rows[0]],baseline),/duplicate measured/);
  assert.throws(()=>compareReports([],baseline),/empty/);
  assert.throws(()=>compareReports([{...rows[0],actions:9}],baseline),/accounting/);
  assert.throws(()=>compareReports([{...rows[0],verified:false}],baseline),/accounting/);
});
