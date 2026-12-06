// Mine-only real-world host. RCON arranges/asserts; only public step drives work.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { step, initialMemory } from '../../minds/core/index.js';
import { fixture, until, command } from './fixture.mjs';
import { xyz, blockViews, handViews } from './blocks-fixture.mjs';
import { ownerChest } from './haul-owner-fixture.mjs';
const clone = v => JSON.parse(JSON.stringify(v));
export const dirt = 'minecraft:dirt';
export const dropsTo = {x:-3,y:78,z:0};
export const key = p => `${p.x},${p.y},${p.z}`;
export const inside = (p,b) => ['x','y','z'].every(k=>p[k]>=b.min[k] && p[k]<=b.max[k]);
export function cells(b) {
  const out=[];
  for(let x=b.min.x;x<=b.max.x;x++) for(let y=b.min.y;y<=b.max.y;y++) for(let z=b.min.z;z<=b.max.z;z++) out.push({x,y,z});
  return out;
}
export const expanded = b => ({min:Object.fromEntries(['x','y','z'].map(k=>[k,b.min[k]-1])),max:Object.fromEntries(['x','y','z'].map(k=>[k,b.max[k]+1]))});
function ownerBlock(f,p) {
  const V=f.o.bot.entity.position.constructor, b=f.o.bot.blockAt(new V(p.x,p.y,p.z));
  // Mineflayer returns null until this position's chunk arrives; that is not air.
  return b ? {name:b.name,properties:b.getProperties()} : null;
}
export async function mineSetup(t,box,{lava}={}) {
  const f=await fixture(t);
  for(const op of ['mc.query','mc.goto','mc.dig','mc.store','mc.stop','mc.reply']) assert.ok(f.data.capabilities.ops.includes(op));
  // fixture() claims at (0,78,0). Pin the real reference adapter's claim geometry,
  // not an invented host claim that merely makes clipping appear to work.
  const source=await readFile(new URL('../../adapter/src/main/java/com/softmax/craftmax/adapter/paper/HelperBodies.java',import.meta.url),'utf8');
  assert.match(source,/new RegionSelection.Point\(x-8, w.getMinHeight\(\), z-8\)/);
  assert.match(source,/new RegionSelection.Point\(x\+7, w.getMaxHeight\(\)-1, z\+7\)/);
  assert.match(source,/l.getBlockX\(\)>=x-8 && l.getBlockX\(\)<x\+8 && l.getBlockZ\(\)>=z-8 && l.getBlockZ\(\)<z\+8/);
  f.claim={min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7}};
  await f.r.run('gamerule doMobSpawning false');
  await f.r.run('kill @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]');
  await f.r.run(`setblock ${xyz(dropsTo)} chest`);
  await f.r.run(`fill ${xyz(box.min)} ${xyz(box.max)} dirt`);
  if(lava) {
    // Cage every horizontal outlet except the adjacent dirt. Top stays visible;
    // fluid cannot escape unless the very block the safety gate protects is dug.
    for(const d of [{x:1,y:0,z:0},{x:0,y:0,z:1},{x:0,y:0,z:-1},{x:0,y:-1,z:0}])
      await f.r.run(`setblock ${xyz({x:lava.x+d.x,y:lava.y+d.y,z:lava.z+d.z})} glass`);
    await f.r.run(`setblock ${xyz(lava)} lava[level=0]`);
    await blockViews(f,lava,'minecraft:lava');
  }
  const center={x:Math.floor((box.min.x+Math.min(box.max.x,7))/2),y:box.max.y+1,z:Math.floor((box.min.z+box.max.z)/2)};
  // The adapter restores idle helpers to their spawn anchor. Respawn at the
  // intended observation position rather than forging a state or fighting it
  // with RCON entity teleports. The real claim remains the plot claimed at 0,0.
  await command(f.o,'/helper dismiss','dismissed');
  await f.r.run(`tp Owner ${center.x-1.5} ${center.y-1+.1} ${center.z+.5}`);
  await command(f.o,'/helper spawn Pip','spawned');
  const appeared=await f.c.next(m=>m.method==='body.appeared');
  f.body=appeared.params.body;f.data=appeared.params.data;
  f.e=await until(()=>f.o.entities('allay').find(e=>f.o.customName(e)===f.data.name));
  f.startState=(await f.c.next(m=>m.method==='mc.state' && m.params.body===f.body && m.params.data.pos.y===center.y)).params.data;
  await blockViews(f,box.min,dirt);await blockViews(f,dropsTo,'minecraft:chest');
  await handViews(f,null);
  return f;
}
export async function chestSlots(f) {
  const out=[];
  for(let i=0;i<27;i++) {
    const s=await f.r.run(`data get block ${xyz(dropsTo)} Items[{Slot:${i}b}]`);
    if(/Found no elements|No elements/.test(s)) continue;
    const item=s.match(/id: "([^"]+)"/)?.[1], count=Number(s.match(/count: (\d+)/)?.[1]);
    assert.ok(item&&count,s);out.push({slot:i,item,count});
  }
  await ownerChest(f,dropsTo,out);
  return out;
}
export async function noDrops(f) {
  assert.match(await f.r.run('execute if entity @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]'),/Test failed/);
  await until(()=>f.o.entities('item').length===0);
}
export async function shellSnapshot(f,box) {
  const bounds=expanded(box), points=cells(bounds).filter(p=>!inside(p,box));
  // Setup observes box.min and the chest, not all four neighboring chunks.
  // Capture one complete client baseline before cloning or driving any work.
  const owner=await until(()=>{
    const observed=points.map(p=>({pos:p,block:ownerBlock(f,p)}));
    return observed.every(({block})=>block!==null) && observed;
  });
  // Clone a complete block-state reference, then compare all six full faces.
  // Minecraft's `all` mode compares air as well as solids (not masked).
  const dest={x:-22,y:78,z:-22};
  assert.match(await f.r.run(`clone ${xyz(bounds.min)} ${xyz(bounds.max)} ${xyz(dest)} replace force`),/cloned/);
  const planes=[];
  for(const axis of ['x','y','z']) for(const side of ['min','max']) {
    const min={...bounds.min,[axis]:bounds[side][axis]},max={...bounds.max,[axis]:bounds[side][axis]};
    const target=Object.fromEntries(['x','y','z'].map(k=>[k,dest[k]+min[k]-bounds.min[k]]));
    planes.push({min,max,target});
  }
  return {owner,planes};
}
export async function assertShell(f,snapshot) {
  for(const {min,max,target} of snapshot.planes)
    assert.match(await f.r.run(`execute if blocks ${xyz(min)} ${xyz(max)} ${xyz(target)} all`),/Test passed/,`entire shell plane ${xyz(min)}..${xyz(max)} changed`);
  await until(()=>snapshot.owner.every(({pos,block})=>JSON.stringify(ownerBlock(f,pos))===JSON.stringify(block)));
  assert.deepEqual(snapshot.owner.map(({pos})=>({pos,block:ownerBlock(f,pos)})),snapshot.owner);
}
export async function assertCells(f,points,block) {
  for(const p of points) await blockViews(f,p,block);
}
export function pruneMineQueue(queue,memory) {
  if(memory.job?.status!=='running') queue.splice(0,queue.length,...queue.filter(a=>a.kind==='mc.stop'||a.kind==='mc.reply'));
}
// Keep state ingestion live while an ordinary request awaits its receipt. Stop is
// out-of-band: awaiting it behind the dig would defeat physical cancellation.
export async function awaitMineAction(connector, action, {states, queue, onStop}) {
  const stops=[];
  let pumpError;
  const pump=()=>{
    try {
      states();
      for(let i=0;i<queue.length;) {
        if(queue[i].kind!=='mc.stop') {i++;continue;}
        const stop=queue.splice(i,1)[0];
        stops.push(Promise.resolve(connector.act(stop.kind,stop.body,stop.payload,{id:stop.correlation_id}))
          .then(response=>onStop(stop,response)).catch(error=>{pumpError=error;}));
      }
    } catch(error) {pumpError=error;}
  };
  const timer=setInterval(pump,5);
  try {
    const response=await connector.act(action.kind,action.body,action.payload,{id:action.correlation_id});
    pump();
    await Promise.all(stops);
    if(pumpError) throw pumpError;
    return response;
  } finally {clearInterval(timer);await Promise.all(stops);}
}
export async function driveMine(f,{box,id='mine',capabilities,before=async()=>{}}) {
  let memory=initialMemory(f.body);
  const initial=clone(memory),tape=[],actions=[],results=[],queue=[];
  const feed=event=>{
    const saved=clone(memory), output=step(clone(event),memory);
    assert.deepEqual(memory,saved,'public reducer mutated its input');
    assert.deepEqual(output,step(clone(event),clone(saved)),'public reducer is not deterministic');
    tape.push({event:clone(event),output:clone(output)});memory=output.memory;
    queue.push(...output.actions);
    pruneMineQueue(queue,memory);
  };
  const states=()=>{
    const pending=f.c.inbox.filter(m=>m.method==='mc.state' && m.params.body===f.body);
    f.c.inbox=f.c.inbox.filter(m=>!pending.includes(m));
    for(const s of pending) feed({kind:'mc.state',body:f.body,payload:s.params.data});
  };
  feed({kind:'mine.context',body:f.body,payload:{claim:f.claim,pos:f.startState.pos,...(capabilities?{capabilities}: {})}});
  feed({kind:'mc.state',body:f.body,payload:f.startState});
  feed({kind:'job.start',body:f.body,payload:{id,kind:'mine',params:{box,drops_to:dropsTo}}});
  assert.ok(queue.length,'mine job emitted no actions');
  let held=0,lastScan=null,lastScanAction=-1,lastPhysical=-1,plannedTarget=null;
  const remaining=new Set(cells(box).filter(p=>inside(p,f.claim)).map(key));
  for(let n=0;queue.length;n++) {
    assert.ok(n<700,'bounded mine job');states();
    if(!queue.length) break;
    const a=queue.shift();
    assert.ok(['mc.query','mc.goto','mc.dig','mc.store','mc.stop','mc.reply'].includes(a.kind),`unexpected action/model ${a.kind}`);
    await before(a,{actions,results,memory});
    if(a.kind==='mc.dig') {
      assert.ok(inside(a.payload,box)&&inside(a.payload,f.claim),'dig escaped effective box');
      assert.equal(a.payload.expectedBlock,dirt);
      assert.ok(lastScanAction>lastPhysical,'every dig requires a new nearest_blocks query after previous movement/dig');
      assert.ok(lastScan.some(b=>key(b.pos)===key(a.payload)&&b.block===dirt),'dig target absent from real fresh scan');
      const maxY=Math.max(...[...remaining].map(k=>Number(k.split(',')[1])));
      assert.equal(a.payload.y,maxY,'mine is not top-down');
      assert.equal(key(a.payload),key(plannedTarget),'dig differs from nearest-first selection before approach');
    }
    if(a.kind==='mc.goto'&&memory.job.phase==='approach') {
      plannedTarget=memory.job.approachTarget.pos;
      const pos=memory.job.pos, y=Math.max(...[...remaining].map(k=>Number(k.split(',')[1])));
      const distance=p=>['x','y','z'].reduce((s,k)=>s+(p[k]-pos[k])**2,0);
      const visible=lastScan.filter(b=>b.pos.y===y&&remaining.has(key(b.pos)));
      assert.ok(distance(plannedTarget)<=Math.min(...visible.map(b=>distance(b.pos))),'selection before approach must be nearest in top layer');
    }
    if(a.kind==='mc.store') {
      assert.ok(held>0,'store without real held drops');
      assert.deepEqual({x:a.payload.x,y:a.payload.y,z:a.payload.z},dropsTo,'store escaped the nominated destination');
    }
    actions.push(clone(a));
    const response=await awaitMineAction(f.c,a,{states,queue,onStop:(stop,response)=>{
      assert.ok(response.result,JSON.stringify(response));
      assert.equal(response.result.status,'done');assert.equal(response.result.code,'stopped');
      actions.push(clone(stop));results.push({action:clone(stop),...clone(response.result)});
      feed({kind:'mc.result',body:f.body,correlation_id:stop.correlation_id,payload:response.result});
    }});
    assert.ok(response.result,JSON.stringify(response));const r=response.result;
    results.push({action:clone(a),...clone(r)});
    // A late ordinary receipt cannot authorize more work after the stop fence.
    // Its physical progress is unconfirmed; the owner must reconcile it.
    if(memory.job.status!=='running'&&a.kind!=='mc.stop'&&a.kind!=='mc.reply') {
      feed({kind:'mc.result',body:f.body,correlation_id:a.correlation_id,payload:r});
      continue;
    }
    assert.equal(r.status,'done',JSON.stringify(results.at(-1)));
    if(a.kind==='mc.query'&&a.payload.what==='nearest_blocks') {lastScan=r.evidence.blocks;lastScanAction=n;}
    if(a.kind==='mc.goto'||a.kind==='mc.dig') lastPhysical=n;
    if(a.kind==='mc.dig') {
      assert.deepEqual(r.evidence.changed,[{pos:{x:a.payload.x,y:a.payload.y,z:a.payload.z},from:dirt,to:'minecraft:air'}]);
      assert.deepEqual(r.evidence.held,{item:dirt,count:++held});
      assert.ok(remaining.delete(key(a.payload)),'duplicate dig');
      await handViews(f,r.evidence.held);
    }
    if(a.kind==='mc.store') {
      assert.equal(r.evidence.item,dirt);assert.equal(r.evidence.count,held);assert.equal(r.evidence.held,null);
      held=0;await handViews(f,null);
    }
    states();
    feed({kind:'mc.result',body:f.body,correlation_id:a.correlation_id,payload:r});
  }
  let replay=initial;
  for(const row of tape) {const out=step(row.event,replay);assert.deepEqual(out,row.output,'real receipt replay differs');replay=out.memory;}
  assert.deepEqual(f.c.violations,[]);
  return {memory,actions,results,tape,remaining,held};
}
