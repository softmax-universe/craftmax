import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initialMemory,step,planRoad} from '../core/index.js';
const block='minecraft:cobblestone',source={x:-2,y:1,z:0},body='pip';
const clone=structuredClone,key=p=>`${p.x},${p.y},${p.z}`;
function rig(params,{obstacle=false,announce='exact'}={}) {
  let memory=initialMemory(body),held=null,stock=64,queue=[],trace=[],world=new Map();
  const claim={min:{x:-3,y:0,z:-1},max:{x:8,y:12,z:8}};
  for(let x=0;x<7;x++)for(let z=0;z<7;z++) {
    const floor=params.shape==='road'?1+Math.min(x,6-x):1;
    for(let y=floor-1;y<=floor+5;y++)world.set(`${x},${y},${z}`,y===floor-1?'minecraft:stone':'minecraft:air');
  }
  world.set('-2,1,0','minecraft:chest');
  world.set('6,1,6','minecraft:wheat'); // Unrelated adjacent cells never change.
  const initial=clone(world);
  const feed=e=>{
    memory.history=[];
    const before=clone(memory), out=step(clone(e),memory);
    assert.deepEqual(out,step(clone(e),clone(before)));assert.deepEqual(memory,before);
    memory=out.memory;queue.push(...out.actions);
  };
  feed({kind:'build.survey',body,payload:{jobId:'j',claim,blocks:[...world].map(([k,block])=>{
    const [x,y,z]=k.split(',').map(Number);return {pos:{x,y,z},block};
  }),protected:[]}});
  feed({kind:'job.start',body,payload:{id:'j',kind:'build',params}});
  let shown=false;
  while(queue.length) {
    assert.ok(trace.length<1000);const a=queue.shift();trace.push(a);
    const p=a.payload;let code,evidence={};
    if(a.kind==='mc.reply') {
      if(!p.text.startsWith('Build defaults:'))continue;
      code='shown';evidence=announce==='exact'?{shown:p.text}:announce==='missing'?{}:{shown:'I heard you.'};
      shown=announce==='exact';
    } else if(a.kind==='mc.query') {
      code='queried';
      if(p.what==='inventory')evidence={what:p.what,inventory:held?[clone(held)]:[]};
      else {
        if(obstacle)world.set(key(memory.job.target),'minecraft:chest');
        const t=memory.job.target;
        evidence={what:p.what,blocks:[...world].filter(([k,b])=>{
          const [x,y,z]=k.split(',').map(Number);
          return b!=='minecraft:air' && Math.abs(x-t.x)+Math.abs(y-t.y)+Math.abs(z-t.z)<=4;
        }).map(([k,block])=>{const [x,y,z]=k.split(',').map(Number);return {pos:{x,y,z},block};})};
      }
    } else if(a.kind==='mc.goto') {code='arrived';evidence={pos:{x:p.x,y:p.y,z:p.z}};}
    else if(a.kind==='mc.view_container') {code='container_viewed';evidence={items:[{slot:0,item:block,count:stock}]};}
    else if(a.kind==='mc.take') {
      if(!Object.hasOwn(params,'size')&&params.shape!=='road')assert.ok(shown,'no take before dimensions shown');
      code='taken';held={item:block,count:p.count};stock-=p.count;evidence={item:block,count:p.count,held:clone(held)};
    } else if(a.kind==='mc.place') {
      if(!Object.hasOwn(params,'size')&&params.shape!=='road')assert.ok(shown,'no placement before dimensions shown');
      assert.equal(world.get(key(p)),'minecraft:air');
      assert.ok(['x','y','z'].every(k=>p[k]>=claim.min[k]&&p[k]<=claim.max[k]));
      const at={x:p.x,y:p.y,z:p.z};world.set(key(p),block);
      --held.count;if(!held.count)held=null;
      code='placed';evidence={changed:[{pos:at,from:'minecraft:air',to:block}],held:clone(held)};
    } else if(a.kind==='mc.store') {code='stored';stock+=held.count;evidence={item:block,count:held.count,held:null};held=null;}
    else if(a.kind==='mc.stop')code='stopped';else assert.fail(a.kind);
    feed({kind:'mc.result',body,correlation_id:a.correlation_id,payload:{status:'done',code,evidence}});
  }
  const placed=[...world].filter(([k,b])=>b===block&&initial.get(k)!==block);
  assert.equal(stock+(held?.count??0)+placed.length,64,'source + hand + placed stock conserved');
  for(const [k,b] of initial)if(b!=='minecraft:air')assert.equal(world.get(k),b,'existing blocks are never changed');
  assert.ok(!trace.some(a=>a.kind==='mc.dig'));
  return {memory,trace,placed};
}
test('public reducer executes surveyed pyramid after exact shown receipt, preserves world and stock',()=>{
  const r=rig({source,shape:'pyramid',origin:{x:0,y:1,z:0},block});
  assert.equal(r.memory.job.status,'done');assert.equal(r.placed.length,35);
  assert.equal(r.trace[0].kind,'mc.reply');assert.equal(r.trace.filter(a=>a.kind==='mc.place').length,35);
});
for(const announce of ['missing','rewritten'])test(`${announce} dimension evidence prevents all construction and stock movement`,()=>{
  const r=rig({source,shape:'wall',origin:{x:0,y:1,z:0},block},{announce});
  assert.equal(r.memory.job.status,'needs-help');assert.equal(r.placed.length,0);
  assert.ok(r.trace.every(a=>['mc.reply','mc.stop'].includes(a.kind)));
});
test('new obstruction after survey stops before fetching/placing without replacing it',()=>{
  const r=rig({source,shape:'wall',origin:{x:0,y:1,z:0},block},{obstacle:true});
  assert.equal(r.memory.job.status,'needs-help');assert.equal(r.placed.length,0);
  assert.ok(!r.trace.some(a=>a.kind==='mc.take'||a.kind==='mc.place'));
});
test('public reducer constructs complete <=1-step road without terraforming or collateral mutation',()=>{
  const r=rig({source,shape:'road',start:{x:0,y:1,z:0},end:{x:6,y:1,z:0},block});
  assert.equal(r.memory.job.status,'done');assert.equal(r.placed.length,7);
  const path=r.memory.job.placements;
  for(let i=1;i<path.length;i++)assert.ok(Math.abs(path[i].y-path[i-1].y)<=1);
});
test('deterministic terrain census: every selected road is cardinal, supported and <=1-step',()=>{
  let connected=0,refused=0;
  for(let seed=0;seed<100;seed++) {
    const blocks=[];
    for(let x=0;x<5;x++)for(let z=0;z<5;z++) {
      const y=1+((x*x+z*3+seed*(x+z+1))%3);
      for(let dy=-1;dy<4;dy++)blocks.push({pos:{x,y:y+dy,z},block:dy===-1?'minecraft:stone':'minecraft:air'});
    }
    const s={jobId:'j',claim:{min:{x:-3,y:0,z:0},max:{x:5,y:9,z:5}},blocks,protected:[]};
    const start={x:0,y:1+seed%3,z:0},end={x:4,y:1+((16+12+seed*9)%3),z:4};
    const p={source,start,end,block},road=planRoad(p,s);assert.deepEqual(road,planRoad(p,s));
    if(!road){refused++;continue;}connected++;
    assert.deepEqual(road.path[0],start);assert.deepEqual(road.path.at(-1),end);
    for(let i=1;i<road.path.length;i++) {
      const a=road.path[i-1],b=road.path[i];
      assert.equal(Math.abs(a.x-b.x)+Math.abs(a.z-b.z),1);assert.ok(Math.abs(a.y-b.y)<=1);
    }
  }
  assert.ok(connected>0);assert.ok(refused>0);
});
