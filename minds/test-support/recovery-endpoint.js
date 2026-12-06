// Deterministic endpoint fixture, not Paper and deliberately NO receipt cache.
import assert from 'node:assert/strict';
export const body = 'h_durable';
export const block = 'minecraft:dirt', air = 'minecraft:air';
export const from = {x:0,y:78,z:0}, to = {x:6,y:78,z:0}, chest = {x:14,y:78,z:0};
export const xyz = p => `${p.x},${p.y},${p.z}`;
const copy = v => JSON.parse(JSON.stringify(v));
const binding = {createdAtMs:100,claimRevision:'fixture-claim-1',custodyRevision:'fixture-exclusive-1'};
export function configuration(kind) {
  const params = {build:{source:chest,shape:'floor',origin:from,size:{width:4,depth:2},block},
    haul:{from,to,item:block,count:65},mine:{box:{min:from,max:{x:3,y:78,z:0}},drops_to:chest},
    'move-block':{from,to,block},collect:{block,count:4},come:{},follow:{},wait:{},give:{item:block,count:1}};
  const context = kind === 'build' ? {kind:'build.context',payload:{createdAtMs:100,claimRevision:binding.claimRevision}}
    : kind === 'haul' ? {kind:'haul.context',payload:{...binding,session:'host-replaced'}}
    : {kind:'resume.context',payload:{...binding,session:'host-replaced',owner:'p_owner',
      claim:[{min:{x:-24,y:70,z:-24},max:{x:24,y:90,z:24}}],
      ops:['mc.query','mc.goto','mc.view_container','mc.dig','mc.place','mc.store','mc.stop','mc.reply','mc.follow']}};
  return {body,context,event:{kind:'job.start',payload:{id:`durable-${kind}`,kind,params:params[kind]}},
    admission:{nowMs:200,maxAgeMs:1000,claimRevision:binding.claimRevision,...(kind==='build'?{}:{custodyRevision:binding.custodyRevision})}};
}
export function endpoint(kind) {
  const world = {blocks:{},source:{[block]:kind==='build'?12:66},destination:{'minecraft:glass':3},held:null,
    pos:{x:-1,y:79,z:0},owner:{online:true,pos:{x:20,y:79,z:0}}};
  if (['mine','collect','move-block'].includes(kind)) for(let x=0;x<(kind==='move-block'?1:4);x++) world.blocks[`${x},78,0`]=block;
  const sent = [], mutations = [];
  let follows = 0;
  const slots = o => Object.entries(o).flatMap(([item,count])=>Array.from({length:Math.ceil(count/64)},(_,i)=>({item,count:Math.min(64,count-i*64)}))).map((s,slot)=>({...s,slot}));
  function apply(a) {
    assert.ok(!sent.some(b=>b.correlation_id===a.correlation_id),'never replay uncertain ID');sent.push(copy(a));
    const p=a.payload;let evidence={};
    if(a.kind==='mc.query') {
      evidence=p.what==='inventory'?{what:'inventory',inventory:world.held?[copy(world.held)]:[]}:
        {what:'nearest_blocks',blocks:[...Object.entries(world.blocks).filter(([,b])=>b!==air).map(([key,block])=>{const [x,y,z]=key.split(',').map(Number);return {pos:{x,y,z},block};}),
          ...(kind==='build'?Array.from({length:8},(_,i)=>({pos:{x:i%4,y:77,z:Math.floor(i/4)},block:'minecraft:stone'})):[])]};
    } else if(a.kind==='mc.goto'||a.kind==='mc.follow') {
      world.pos=p.player?copy(world.owner.pos):{x:p.x,y:p.y,z:p.z};evidence={pos:copy(world.pos)};
      if(a.kind==='mc.follow')follows++;
    } else if(a.kind==='mc.view_container') evidence={items:slots(kind==='haul'&&p.x===to.x?world.destination:kind==='mine'?world.destination:world.source)};
    else if(a.kind==='mc.take') {
      assert.equal(world.held,null);const n=Math.min(p.count,world.source[p.item]??0);assert.ok(n>0);
      world.source[p.item]-=n;world.held={item:p.item,count:n};evidence={item:p.item,count:n,held:copy(world.held)};mutations.push({kind:a.kind,count:n});
    } else if(a.kind==='mc.store') {
      assert.equal(world.held?.item,p.item);const n=Math.min(p.count,world.held.count);
      const dest=kind==='build'?world.source:world.destination;dest[p.item]=(dest[p.item]??0)+n;
      world.held.count-=n;if(!world.held.count)world.held=null;evidence={item:p.item,count:n,held:copy(world.held)};mutations.push({kind:a.kind,count:n});
    } else if(a.kind==='mc.dig') {
      assert.equal(world.blocks[xyz(p)],p.expectedBlock,'no repeated dig');world.blocks[xyz(p)]=air;
      assert.ok(!world.held||world.held.item===p.expectedBlock);world.held={item:p.expectedBlock,count:(world.held?.count??0)+1};
      evidence={changed:[{pos:{x:p.x,y:p.y,z:p.z},from:p.expectedBlock,to:air}],held:copy(world.held)};mutations.push({kind:a.kind,pos:xyz(p)});
    } else if(a.kind==='mc.place') {
      assert.ok(!world.blocks[xyz(p)]||world.blocks[xyz(p)]===air,'no repeated placement');assert.equal(world.held?.item,p.block);
      world.blocks[xyz(p)]=p.block;if(!--world.held.count)world.held=null;
      evidence={changed:[{pos:{x:p.x,y:p.y,z:p.z},from:air,to:p.block}],held:copy(world.held)};mutations.push({kind:a.kind,pos:xyz(p)});
    } else assert.ok(['mc.stop','mc.reply'].includes(a.kind),a.kind);
    return {kind:'mc.result',body:a.body,correlation_id:a.correlation_id,payload:{status:'done',code:({'mc.query':'queried','mc.goto':'arrived','mc.follow':'deadline_reached','mc.view_container':'container_viewed','mc.take':'taken','mc.store':'stored','mc.dig':'broken','mc.place':'placed','mc.stop':'stopped','mc.reply':'shown'})[a.kind],evidence}};
  }
  return {world,sent,mutations,apply,state:()=>({pos:copy(world.pos),owner:{...copy(world.owner),online:follows<4}}),
    result:()=>({blocks:Object.fromEntries(Object.entries(world.blocks).sort()),source:world.source,destination:world.destination,held:world.held})};
}
