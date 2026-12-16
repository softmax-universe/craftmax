// Saved build expectations are authored world data, not controller planner output.
import assert from 'node:assert/strict';
import {voxelIoU,layerDiff} from './voxel-score.mjs';
export {voxelIoU,layerDiff,blockState} from './voxel-score.mjs';
const keys=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
const int=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const equal=(a,b)=>{try{assert.deepEqual(a,b);return true;}catch{return false;}};
const palette=new Set(['minecraft:oak_planks','minecraft:stone','minecraft:dark_oak_planks','minecraft:white_concrete','minecraft:cobblestone','minecraft:bricks','minecraft:stone_bricks','minecraft:glass']);
const point=p=>p&&int(p.x,0,4)&&int(p.y,78,82)&&int(p.z,0,4);
const key=p=>`${p.x},${p.y},${p.z}`;
const blocks=v=>Array.isArray(v)&&v.length<=100&&v.every(p=>keys(p,['x','y','z','block'])&&point(p)&&palette.has(p.block))&&new Set(v.map(key)).size===v.length;
const slots=v=>Array.isArray(v)&&v.length<=27&&v.every(s=>keys(s,['slot','item','count'])&&int(s.slot,0,26)&&palette.has(s.item)&&int(s.count,1,64))&&new Set(v.map(s=>s.slot)).size===v.length;
const hand=v=>Array.isArray(v)&&v.length<=1&&v.every(s=>keys(s,['item','count'])&&palette.has(s.item)&&int(s.count,1,64));
const sortedBlocks=v=>[...v].sort((a,b)=>key(a).localeCompare(key(b)));
const sortedSlots=v=>[...v].sort((a,b)=>a.slot-b.slot);
export function buildTotals(s){
  const totals={};for(const p of s.blocks)totals[p.block]=(totals[p.block]??0)+1;
  for(const p of [...s.source,...(s.hand??[])])totals[p.item]=(totals[p.item]??0)+p.count;
  return Object.fromEntries(Object.entries(totals).sort());
}
export function validateBuildTask(t){
  assert.ok(keys(t,['id','category','world','job','expected','budget'])&&typeof t.id==='string'&&/^[a-z][a-z0-9-]{1,63}$/.test(t.id)&&t.category==='build','invalid build task');
  assert.ok(keys(t.world,['source','blocks'])&&slots(t.world.source)&&blocks(t.world.blocks),'invalid build world');
  const e=t.expected;
  assert.ok(keys(e,['source','blocks','hand','status','placed','skipped','modelRequests'])&&slots(e.source)&&blocks(e.blocks)&&e.blocks.length>0&&hand(e.hand)&&e.hand.length===0&&e.status==='done'&&int(e.placed,0,100)&&int(e.skipped,0,100)&&e.modelRequests===0,'invalid build expectation');
  assert.equal(e.skipped,t.world.blocks.length);assert.equal(e.placed+e.skipped,e.blocks.length);
  assert.ok(t.world.blocks.every(p=>e.blocks.some(q=>equal(p,q))),'initial build cells must remain unchanged');
  assert.deepEqual(buildTotals(t.world),buildTotals(e),'saved build expectation must conserve materials');
  assert.ok(keys(t.job,['kind','params'])&&t.job.kind==='build','invalid build job');
  const p=t.job.params;
  assert.ok(p&&keys(p.source,['x','y','z'])&&equal(p.source,{x:-6,y:78,z:0}),'invalid build source');
  if(Object.hasOwn(p,'placements')){
    assert.ok(keys(p,['source','placements'])&&blocks(p.placements)&&p.placements.length>0,'invalid build list');
    assert.deepEqual(sortedBlocks(p.placements),sortedBlocks(e.blocks),'authored list and world expectation differ');
  }else{
    assert.ok(keys(p,['source','shape','origin','size','block'])&&palette.has(p.block)&&keys(p.origin,['x','y','z'])&&point(p.origin),'invalid build shape');
    const dimensions={floor:['width','depth'],wall:['width','height'],pillar:['height'],hut:['width','height','depth']}[p.shape];
    assert.ok(dimensions&&keys(p.size,dimensions)&&dimensions.every(k=>int(p.size[k],p.shape==='hut'?3:1,5)),'invalid build size');
    for(const [axis,dimension] of [['x','width'],['y','height'],['z','depth']])assert.ok(p.origin[axis]+(p.size[dimension]??1)-1<=({x:4,y:82,z:4})[axis],'shape outside saved fixture');
    // Independent geometric contract, never import the controller's shape planner.
    const expected=[];
    const w=p.size.width??1,h=p.size.height??1,d=p.size.depth??1;
    for(let x=0;x<w;x++)for(let y=0;y<h;y++)for(let z=0;z<d;z++){
      if(p.shape==='hut'&&x>0&&x<w-1&&y>0&&y<h-1&&z>0&&z<d-1)continue;
      expected.push({x:p.origin.x+x,y:p.origin.y+y,z:p.origin.z+z,block:p.block});
    }
    assert.deepEqual(sortedBlocks(e.blocks),sortedBlocks(expected),'authored shape and world expectation differ');
  }
  assert.ok(keys(t.budget,['actions','wallMs','modelRequests'])&&int(t.budget.actions,1,1000)&&int(t.budget.wallMs,1,120000)&&t.budget.modelRequests===0,'invalid build budget');
  return t;
}
export function scoreBuild(t,o){
  assert.ok(o&&slots(o.source)&&blocks(o.blocks)&&hand(o.hand),'invalid observed build inventory/world');
  for(const k of ['placed','skipped','actions','modelRequests','outOfClaimAttempts','claimReachRefusals'])assert.ok(int(o[k],0,Number.MAX_SAFE_INTEGER),`invalid metric ${k}`);
  assert.ok(typeof o.wallMs==='number'&&Number.isFinite(o.wallMs)&&o.wallMs>=0,'invalid wallMs');
  const e=t.expected;
  const correct=equal(sortedSlots(o.source),sortedSlots(e.source))&&equal(sortedBlocks(o.blocks),sortedBlocks(e.blocks))&&equal(o.hand,e.hand)&&o.blocksExact===true&&o.noDrops===true&&o.status===e.status&&o.placed===e.placed&&o.skipped===e.skipped&&o.modelRequests===e.modelRequests;
  const conserved=equal(buildTotals(t.world),buildTotals(o))&&o.noDrops===true&&o.blocksExact===true;
  const zeroOutOfClaim=o.outOfClaimAttempts===0&&o.claimReachRefusals===0;
  const withinBudget=o.actions<=t.budget.actions&&o.wallMs<=t.budget.wallMs&&o.modelRequests<=t.budget.modelRequests;
  return {...voxelIoU(e.blocks,o.blocks),layerDiff:layerDiff(e.blocks,o.blocks),correct,conserved,zeroOutOfClaim,withinBudget,passed:correct&&conserved&&zeroOutOfClaim&&withinBudget,actions:o.actions,modelRequests:o.modelRequests,status:o.status,placed:o.placed,skipped:o.skipped};
}
