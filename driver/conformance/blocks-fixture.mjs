// Slice 4 helpers: each assertion polls the independent client and server views.
import assert from 'node:assert/strict';
import { until, agree } from './fixture.mjs';
import { readStorage, writeStorage, stackList } from './inventory-fixture.mjs';
export const xyz = p => `${p.x} ${p.y} ${p.z}`;
export const samePos = (a,b) => a.x===b.x && a.y===b.y && a.z===b.z;
export const hasBlock = (blocks,p,block) => blocks.some(b=>samePos(b.pos,p) && (!block || b.block===block));
export function drainStates(f) {
  f.c.inbox=f.c.inbox.filter(m=>!(m.method==='mc.state' && m.params.body===f.body));
}
export async function state(f, predicate=()=>true) {
  const m=await f.c.next(m=>m.method==='mc.state' && m.params.body===f.body && predicate(m.params.data));
  assert.deepEqual(f.c.violations,[]);
  return m.params.data;
}
export async function blockViews(f,p,block) {
  // Poll each independently: server success does not imply that the client got the packet.
  await until(async()=>/Test passed/.test(await f.r.run(`execute if block ${xyz(p)} ${block}`)));
  await until(()=>f.o.blockAt(p.x,p.y,p.z)===block.replace(/^minecraft:/,''));
  if(f.actor) {
    const V=f.actor.bot.entity.position.constructor;
    await until(()=>f.actor.bot.blockAt(new V(p.x,p.y,p.z))?.name===block.replace(/^minecraft:/,''));
  }
}
export async function setBlock(f,p,block) {
  await f.r.run(`setblock ${xyz(p)} ${block}`);
  await blockViews(f,p,block);
}
export async function handViews(f,held) {
  const path=f.data.kind==='player' ? 'SelectedItem' : 'equipment.mainhand';
  const condition=held
    ? `if data entity ${f.e.uuid} ${path}{id:"${held.item}",count:${held.count}}`
    : `unless data entity ${f.e.uuid} ${path}.id`;
  await until(async()=>/Test passed/.test(await f.r.run(`execute ${condition}`)));
  await until(()=>{
    const item=f.o.entityByUuid(f.e.uuid)?.equipment?.[0];
    return held ? item?.name===held.item.replace(/^minecraft:/,'') && item.count===held.count : !item;
  });
}
export async function setHand(f,item='minecraft:dirt',count=1) {
  await f.r.run(`item replace entity ${f.e.uuid} weapon.mainhand with ${item} ${count}`);
  await handViews(f,{item,count});
}
export async function setInventory(f,layout) {
  await writeStorage(f.r,f.e.uuid,f.data,layout);
  if(f.actor) await until(()=>layout.every((wanted,i)=>{
    const actual=f.actor.bot.inventory.slots[i+9];
    return wanted ? actual?.name===wanted.item.replace(/^minecraft:/,'') && actual.count===wanted.count : !actual;
  }));
  return inventory(f,layout.filter(Boolean));
}
export async function inventory(f,expected) {
  drainStates(f);
  const response=await f.c.act('mc.query',f.body,{what:'inventory'});
  assert.equal(response.result?.status,'done');
  assert.equal(response.result.code,'queried');
  // Wire inventory is a stack list, not a selected-hand or slot-order promise.
  if(f.data.kind==='player') {
    assert.equal(response.result.evidence.what,'inventory');
    assert.deepEqual(stackList(response.result.evidence.inventory),stackList(expected));
  } else assert.deepEqual(response.result.evidence,{what:'inventory',inventory:expected});
  const s=await state(f,s=>f.data.kind==='player'
    ? JSON.stringify(stackList(s.inventory))===JSON.stringify(stackList(expected))
    : s.inventory.length===expected.length && s.inventory.every((h,i)=>h.item===expected[i].item && h.count===expected[i].count));
  if(f.data.kind==='player') {
    assert.deepEqual(await readStorage(f.r,f.e.uuid,f.data),stackList(expected));
    // Only the selected hand is observable by another vanilla player.
    await selectedHand(f);
  } else await handViews(f,expected[0]??null);
  return s;
}
// Independent selected-hand readback, never inventory[0] or wire evidence.
export async function selectedHand(f) {
    if(f.data.kind!=='player') {
      const items=await readStorage(f.r,f.e.uuid,f.data);
      const held=items[0]??null; await handViews(f,held); return held;
    }
    const text=await f.r.run(`data get entity ${f.e.uuid} SelectedItemSlot`);
    const selected=Number(text.match(/has the following entity data: ([0-8])$/)?.[1]);
    assert.ok(Number.isInteger(selected),text);
    const item=await f.r.run(`data get entity ${f.e.uuid} Inventory[{Slot:${selected}b}].id`);
    let held=null;
    if(!/Found no elements matching/.test(item)) {
      const id=item.match(/has the following entity data: "([a-z0-9_.-]+:[a-z0-9_./-]+)"$/)?.[1];
      const countText=await f.r.run(`data get entity ${f.e.uuid} Inventory[{Slot:${selected}b}].count`);
      const count=Number(countText.match(/has the following entity data: (\d+)$/)?.[1]);
      assert.ok(id && Number.isInteger(count) && count>0 && count<=64,`${item}; ${countText}`);
      held={item:id,count};
    }
    await handViews(f,held);
    return held;
}
export async function query(f,what,predicate=()=>true) {
  drainStates(f);
  const r=await f.c.act('mc.query',f.body,{what});
  assert.equal(r.result?.status,'done'); assert.equal(r.result.code,'queried');
  assert.equal(r.result.evidence.what,what);
  return {evidence:r.result.evidence,state:await state(f,predicate)};
}
export async function running(f,id) {
  // An idle snapshot can arrive after drainStates while the query is pending.
  // Fault injection requires witnessing this exact task, not the first snapshot.
  const observation=await query(f,'inventory',s=>s.task===id);
  assert.equal(observation.state.task,id,'task must really be running before injecting a fault');
}
export async function unchanged(f,p,block,held,at,expected=held ? [held] : []) {
  await blockViews(f,p,block);
  await inventory(f,expected);
  await agree(f,at,0.15);
}
export function result(response,status,code) {
  assert.equal(response.result?.status,status,JSON.stringify(response));
  assert.equal(response.result.code,code);
  return response.result.evidence;
}
// Adapters that advertise auto_approach_block walk a single out-of-reach mc.place/mc.dig into
// reach themselves, so the first call returns placed instead of out_of_reach (reach/LOS guards intact).
export const autoApproach = f => f.data?.capabilities?.auto_approach_block === true;
export function assertOnlyChange(result, p, block) {
  assert.equal(result.code, 'placed', JSON.stringify(result));
  assert.deepEqual(result.evidence?.changed?.map(c => ({ pos: c.pos, to: c.to })), [{ pos: { x: p.x, y: p.y, z: p.z }, to: block }], JSON.stringify(result));
}
