import test from 'node:test';
import assert from 'node:assert/strict';
import {CreativeBuildJob,buildRequest} from '../src/creative-build-job.mjs';
import {world,placements,source,body,contextFor} from '../test-support/creative-build-fixture.mjs';
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
const until=async f=>{for(let i=0;i<1000&&!f();i++)await new Promise(r=>setTimeout(r,2));assert.ok(f());};
test('typed job uses ordinary controller acts and only accepted receipts verify cells',async()=>{
  const w=world(),j=w.job();assert.equal(j.snapshot().done,false);
  const out=await j.run();assert.equal(out.done,true);assert.equal(out.placed,24);assert.equal(out.skipped,0);assert.equal(out.refused,0);
  assert.equal(w.cells.size,24);assert.ok(out.cells.every(c=>c.outcome==='placed'&&c.receipt.op==='mc.place'));
  assert.ok(w.calls.every(a=>a.kind.startsWith('mc.')&&a.kind!=='mc.build'));
  assert.deepEqual(w.stock,{'minecraft:stone':0,'minecraft:oak_planks':0});assert.equal(w.held,null);
  const repeat=w.job();const r=await repeat.run();assert.equal(r.done,true);assert.equal(r.placed,0);assert.equal(r.skipped,24);
  assert.ok(r.cells.every(c=>c.receipt.op==='mc.query'&&c.outcome==='observed-already-correct'));
});
for(const code of ['out_of_reach','not_in_claim','occupied','no_support'])test(`ordinary ${code} refusal terminates parent without retry or false done`,async()=>{
  const w=world();let places=0;
  const j=w.job({deliver:async(a,admit)=>{
    if(a.kind==='mc.place'&&++places===3)return {source:'adapter',id:'refused-cell',result:{status:'rejected',code,note:'',evidence:{}}};
    return w.deliver(a,admit);
  }});
  const out=await j.run();assert.equal(out.done,false);assert.equal(out.placed,2);assert.equal(out.refused,1);assert.equal(out.pending,21);
  assert.equal(places,3);assert.equal(out.cells.find(c=>c.outcome==='failed').receipt.code,code);
  assert.equal(w.calls.filter(a=>a.kind==='mc.stop').length,1);assert.equal(j.active,false);
});
test('conflicting observed cell stops without overwrite and records query-linked reason',async()=>{
  const w=world();w.cells.set('0,78,0','minecraft:glass');const out=await w.job().run();
  assert.equal(out.done,false);assert.equal(out.refused,1);assert.equal(w.calls.filter(a=>a.kind==='mc.place'&&a.payload.x===0&&a.payload.z===0).length,0);assert.equal(w.cells.get('0,78,0'),'minecraft:glass');
  assert.equal(out.cells.find(c=>c.outcome==='failed').receipt.reason,'occupied_destination');
});
test('malformed changed receipt cannot advance a cell',async()=>{
  const w=world();const out=await w.job({deliver:async(a,admit)=>{
    const r=await w.deliver(a,admit);if(a.kind==='mc.place')r.result.evidence.changed=[];return r;
  }}).run();assert.equal(out.placed,0);assert.equal(out.done,false);assert.equal(out.refused,1);
});
test('local/uncertain disposition is not an adapter success and never retries',async()=>{
  const w=world();let calls=0;const out=await w.job({deliver:async(a,admit)=>{
    if(a.kind==='mc.place'){calls++;return {source:'local',id:'lost',result:{status:'done',code:'placed'}};}
    return w.deliver(a,admit);
  }}).run();assert.equal(out.status,'uncertain');assert.equal(out.done,false);assert.equal(out.placed,0);assert.equal(calls,1);
});
test('Stop while a receipt is held fences late continuation and preserves progress',async()=>{
  const w=world(),gate=deferred();let waiting=false;
  const j=w.job({deliver:async(a,admit)=>{
    const r=await w.deliver(a,admit);if(a.kind==='mc.place'){waiting=true;await gate.promise;}return r;
  }});
  const running=j.run();await until(()=>waiting);const stopped=await j.stop();assert.equal(stopped.result.code,'stopped');
  gate.resolve();const out=await running;assert.equal(out.done,false);assert.equal(out.status,'cancelled');assert.equal(out.placed,0);
  assert.equal(w.calls.filter(a=>a.kind==='mc.place').length,1);
});
test('revoked lease stops before another action; bounded budget reserves Stop',async()=>{
  const w=world();let valid=true;
  const out=await w.job({valid:()=>valid,deliver:async(a,admit)=>{const r=await w.deliver(a,admit);valid=false;return r;}}).run();
  assert.equal(out.status,'authority_revoked');assert.deepEqual(w.calls.map(a=>a.kind),['mc.query','mc.stop']);
  const v=world();const limited=v.job({maxActions:1});assert.equal((await limited.run()).status,'capacity');
  assert.deepEqual(v.calls.map(a=>a.kind),['mc.query','mc.stop']);assert.equal(limited.active,false);
});
test('missing materials are actual observed shortage; same job resumes on restock',async()=>{
  const w=world();w.stock['minecraft:oak_planks']=0;const j=w.job(),running=j.run();
  await until(()=>j.snapshot().status==='waiting-material');let p=j.snapshot();assert.equal(p.done,false);
  assert.deepEqual(p.missing_materials,[{block:'minecraft:oak_planks',count:12}]);assert.equal(p.refused,0);
  w.stock['minecraft:oak_planks']=12;p=await running;assert.equal(p.done,true);assert.equal(p.job_id,j.id);assert.equal(p.placed,24);
});
test('deadline during wait stops without replacement instruction',{timeout:5000},async()=>{
  const w=world();w.stock['minecraft:oak_planks']=0;const j=w.job({deadline_s:1});const out=await j.run();assert.equal(out.status,'timeout');assert.equal(out.done,false);
  assert.equal(w.calls.at(-1).kind,'mc.stop');
});
test('bounded pages retain every cell and serialized output bound',()=>{
  const ps=Array.from({length:4096},(_,i)=>({x:i%64,y:78,z:Math.floor(i/64),block:'minecraft:stone'}));
  const request=buildRequest({source:{x:-6,y:78,z:-6},placements:ps,approval:'a'});
  const context=contextFor(ps);context.claim.max={x:64,y:100,z:64};
  const j=new CreativeBuildJob({body,request,context,valid:()=>true,deliver:async()=>{throw Error('not run');}});
  const all=[];let cursor=0;do{const page=j.snapshot(cursor);assert.ok(Buffer.byteLength(JSON.stringify(page))<=32768);all.push(...page.cells);cursor=page.next_cursor;}while(cursor!==null);
  assert.equal(all.length,4096);assert.equal(new Set(all.map(c=>`${c.x},${c.y},${c.z}`)).size,4096);
});
test('design translation/normalization matches placements; invalid and mixed forms fail',()=>{
  const design={revision:'cow1',origin:{x:1,y:78,z:2},cells:[{x:0,y:0,z:0,block:'minecraft:stone'}]};
  const r=buildRequest({source,design,approval:'a'});assert.deepEqual(r.placements,[{x:1,y:78,z:2,block:'minecraft:stone'}]);assert.equal(r.revision,'cow1');
  for(const args of [{source,placements,design,approval:'a'},{source,placements:[placements[0],placements[0]],approval:'a'},
    {source,placements:Array(4097).fill(placements[0]),approval:'a'},{source,placements,approval:'x y'},
    {source,placements:[{...placements[0],block:'minecraft:door'}],approval:'a'}])assert.throws(()=>buildRequest(args),/invalid/);
});
test('consent uses one canonical world origin/extents, independent of local coordinate encoding',()=>{
 const cells=[{x:0,y:0,z:0,block:'minecraft:stone'},{x:2,y:1,z:3,block:'minecraft:oak_planks'}];
 const design={revision:'canonical',origin:{x:1,y:78,z:2},cells};
 const a=buildRequest({source,design,approval:'a'});
 const alias=buildRequest({source,design:{...design,origin:{x:11,y:88,z:12},cells:cells.map(p=>({...p,x:p.x-10,y:p.y-10,z:p.z-10}))},approval:'b'});
 assert.deepEqual(a.origin,{x:1,y:78,z:2});assert.deepEqual(a.dimensions,{x:3,y:2,z:4});assert.equal(a.digest,alias.digest);
 for(const changed of [{...design,origin:{x:2,y:78,z:2}},{...design,revision:'next'},{...design,cells:[...cells,{x:3,y:1,z:3,block:'minecraft:stone'}]}])
  assert.notEqual(buildRequest({source,design:changed,approval:'a'}).digest,a.digest);
});
test('expiry dispatches reserved Stop before a held native movement receipt is released',{timeout:4000},async()=>{
 const w=world(),leg=deferred(),stop=deferred();let entered=false,stopping=false;
 const j=w.job({deadline_s:1,deliver:async(a,admit)=>{
   if(a.kind==='mc.stop'){stopping=true;await stop.promise;return w.deliver(a,admit);}
   const r=await w.deliver(a,admit);if(a.kind==='mc.goto'){entered=true;await leg.promise;}return r;
 }});
 const running=j.run();await until(()=>entered);await until(()=>stopping);
 assert.equal(j.snapshot().status,'timeout');assert.equal(j.snapshot().stop_unconfirmed,true);
 stop.resolve();leg.resolve();const out=await running;assert.equal(out.done,false);assert.equal(out.placed,0);
 assert.equal(w.calls.filter(a=>a.kind==='mc.goto').length,1);assert.equal(w.calls.filter(a=>a.kind==='mc.stop').length,1);
});
test('failed explicit Stop retains slot until a later confirmed Stop',async()=>{
 const w=world();w.stock['minecraft:oak_planks']=0;let reject=true;
 const j=w.job({deliver:async(a,admit)=>a.kind==='mc.stop'&&reject?{source:'local'}:w.deliver(a,admit)});
 const running=j.run();await until(()=>j.snapshot().status==='waiting-material');await j.stop();await running;
 assert.equal(j.active,true);assert.equal(j.snapshot().stop_unconfirmed,true);
 reject=false;await j.stop();assert.equal(j.active,false);
});
test('confirmed Stop retires deadline while old movement receipt is held',{timeout:4000},async()=>{
 const w=world(),leg=deferred();let entered=false,successor=false;
 const j=w.job({deadline_s:1,deliver:async(a,admit)=>{
   if(a.kind==='mc.stop')successor=false;
   const r=await w.deliver(a,admit);if(a.kind==='mc.goto'){entered=true;await leg.promise;}return r;
 }});
 const running=j.run();await until(()=>entered);await j.stop();assert.equal(j.active,false);
 // The facade can now admit another operation; keep the old child held beyond expiry.
 successor=true;await new Promise(r=>setTimeout(r,1100));
 assert.equal(successor,true);assert.equal(w.calls.filter(a=>a.kind==='mc.stop').length,1);
 leg.resolve();const out=await running;assert.equal(out.status,'cancelled');assert.equal(out.done,false);
 assert.equal(w.calls.filter(a=>a.kind==='mc.goto').length,1);
});
test('explicit emergency Stop bypasses a held automatic scoped barrier',async()=>{
 const w=world(),gate=deferred();let held=false;const scopes=[];
 const j=w.job({maxActions:1,deliver:async(a,admit,safety,internal)=>{
  if(a.kind==='mc.stop'){scopes.push(internal);if(internal){held=true;await gate.promise;}}
  return w.deliver(a,admit);
 }});
 const running=j.run();await until(()=>held);const out=await j.stop();
 assert.equal(out.result.code,'stopped');assert.deepEqual(scopes,[true,false]);assert.equal(j.active,false);
 gate.resolve();await running;assert.equal(j.active,false);
});
