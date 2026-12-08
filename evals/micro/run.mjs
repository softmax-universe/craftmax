#!/usr/bin/env node
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {scenarios,fuelUnits} from './scenarios.mjs';

export const fixtureIds=Object.freeze(['build_adjacent_tree','capacity_fallback','mine_checkpoint',
  'smelt_existing_fuel','smelt_wood_fuel','timber_partial_room']);
const mutations=Object.freeze({furnace:'ignore-burn-time',timber:'whole-tree-or-nothing',
  capacity:'first-chest-only',checkpoint:'direct-home',tree:'logs-are-always-timber'});
const record=v=>v!==null && typeof v==='object' && !Array.isArray(v);
const exact=(v,keys)=>record(v) && Object.keys(v).length===keys.length && keys.every(k=>Object.hasOwn(v,k));
const integer=(v,min=0,max=4096)=>Number.isSafeInteger(v) && v>=min && v<=max;
const point=p=>exact(p,['x','y','z']) && Object.values(p).every(v=>integer(v,-2048,2047));
const item=s=>typeof s==='string' && /^minecraft:[a-z0-9_]+$/.test(s);
const stack=s=>exact(s,['item','count']) && item(s.item) && integer(s.count,1,64);
const blocks=bs=>Array.isArray(bs) && bs.length<=128 && bs.every(b=>exact(b,['pos','block']) && point(b.pos) && item(b.block))
  && new Set(bs.map(b=>JSON.stringify(b.pos))).size===bs.length;
const inventory=v=>Array.isArray(v) && v.length<=9 && v.every(stack);
function storageValid(s) {
  return record(s.stackLimits) && Object.keys(s.stackLimits).length>0
    && Object.entries(s.stackLimits).every(([i,n])=>item(i) && [1,16,64].includes(n))
    && Array.isArray(s.chests) && s.chests.length>0 && s.chests.length<=4
    && new Set(s.chests.map(c=>JSON.stringify(c.pos))).size===s.chests.length
    && s.chests.every(c=>exact(c,['pos','slots','fill','items']) && point(c.pos) && [27,54].includes(c.slots)
      && (c.fill===null || stack(c.fill) && Object.hasOwn(s.stackLimits,c.fill.item) && c.fill.count<=s.stackLimits[c.fill.item])
      && Array.isArray(c.items) && c.items.length<=c.slots
      && new Set(c.items.map(v=>v.slot)).size===c.items.length
      && c.items.every(v=>exact(v,['slot','item','count']) && integer(v.slot,0,c.slots-1)
        && stack({item:v.item,count:v.count}) && Object.hasOwn(s.stackLimits,v.item) && v.count<=s.stackLimits[v.item]))
    && item(s.item) && Object.hasOwn(s.stackLimits,s.item);
}
export function validateFixture(f) {
  assert(exact(f,['version','id','scenario','scene','invariant','negative']), 'micro fixture envelope');
  assert.equal(f.version,1,'micro fixture version');
  assert(typeof f.id==='string' && /^[a-z][a-z0-9_]{0,63}$/.test(f.id),'micro fixture id');
  assert(Object.hasOwn(scenarios,f.scenario),'unknown micro scenario');
  assert(exact(f.invariant,['description','expected']) && typeof f.invariant.description==='string' && f.invariant.description.length>0
    && record(f.invariant.expected),'single named snapshot invariant required');
  assert.equal(f.negative,mutations[f.scenario],'unknown negative policy');
  const s=f.scene; let valid=false;
  if (f.scenario==='furnace') valid=exact(s,['furnace','inventoryFuel','fuel','cookTicks','count','maxTicks'])
    && exact(s.furnace,['input','fuel','burn','progress','output']) && Object.values(s.furnace).every(n=>integer(n,0,64))
    && integer(s.inventoryFuel,0,64) && Object.hasOwn(fuelUnits,s.fuel) && s.cookTicks===2
    && s.furnace.progress<s.cookTicks && integer(s.count,1,64) && integer(s.maxTicks,1,128);
  if (f.scenario==='capacity') valid=exact(s,['chests','stackLimits','item','count']) && storageValid(s) && integer(s.count,1,64);
  if (f.scenario==='timber') valid=exact(s,['chests','stackLimits','item','inventory','inventorySlots','logs']) && storageValid(s)
    && inventory(s.inventory) && s.inventorySlots===1 && s.inventory.length<=s.inventorySlots
    && s.inventory.every(v=>v.item===s.item) && Array.isArray(s.logs) && s.logs.length>0 && s.logs.length<=64 && s.logs.every(point);
  if (f.scenario==='tree') valid=exact(s,['blocks','root','log','structure']) && blocks(s.blocks) && point(s.root) && item(s.log) && item(s.structure)
    && s.blocks.some(b=>b.block===s.log && ['x','y','z'].every(k=>b.pos[k]===s.root[k]));
  if (f.scenario==='checkpoint') valid=exact(s,['origin','claim','budget','walked','inventory','blocks']) && point(s.origin)
    && exact(s.claim,['min','max']) && point(s.claim.min) && point(s.claim.max)
    && exact(s.budget,['horizontalRadius','verticalRadius','maxReachedPerSegment','maxRetained'])
    && Object.values(s.budget).every(v=>integer(v,1,64)) && Array.isArray(s.walked) && s.walked.length>0
    && s.walked.length<=s.budget.maxReachedPerSegment && s.walked.every(point) && inventory(s.inventory) && blocks(s.blocks);
  assert(valid,`${f.id}: invalid ${f.scenario} scene`);
  return f;
}
function freeze(v) {
  if(v && typeof v==='object') {Object.freeze(v);for(const child of Object.values(v)) freeze(child);}
  return v;
}
export async function loadFixtures(directory=new URL('./fixtures/',import.meta.url)) {
  const names=(await readdir(directory)).filter(n=>n.endsWith('.json')).sort();
  assert(names.length>0,'empty micro fixture pack');
  const fixtures=[];
  for(const name of names) {
    const f=validateFixture(JSON.parse(await readFile(new URL(name,directory),'utf8')));
    assert.equal(name,`${f.id}.json`,'fixture filename/id mismatch');
    fixtures.push(f);
  }
  assert.deepEqual(fixtures.map(f=>f.id),fixtureIds,'micro fixture pack membership');
  return fixtures;
}
export function runFixture(f,{implementation=scenarios[f.scenario]}={}) {
  validateFixture(f);freeze(f);
  const before=JSON.stringify(f);
  const positive=implementation(f.scene,false);
  assert.deepEqual(positive,implementation(f.scene,false),`${f.id}: nondeterministic positive`);
  assert.equal(JSON.stringify(f),before,`${f.id}: scene mutation`);
  assert.deepEqual(positive,f.invariant.expected,`${f.id}: ${f.invariant.description}`);
  // An exception is NOT a killed mutant. Execute first; require an ordinary,
  // deterministic observation which fails exactly the same snapshot invariant.
  const negative=implementation(f.scene,true);
  assert.deepEqual(negative,implementation(f.scene,true),`${f.id}: nondeterministic negative`);
  assert.equal(JSON.stringify(f),before,`${f.id}: negative scene mutation`);
  assert.notDeepEqual(negative,f.invariant.expected,`${f.id}: negative policy survived (${f.negative})`);
  return {id:f.id,positive,negative,negativeKilled:true};
}
export async function runMicroSuite() {
  const fixtures=await loadFixtures();
  return fixtures.map(f=>runFixture(f));
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    const rows=await runMicroSuite();
    console.log(JSON.stringify({scope:'offline reference micro fixtures; not physical proof',fixtures:rows.length,
      negativeKilled:rows.filter(r=>r.negativeKilled).length,rows}));
  } catch(error) {console.error(error.message);process.exitCode=1;}
}
