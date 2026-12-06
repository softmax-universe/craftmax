// Saved programs and independent physical fairness grading; no model/host I/O.
import assert from 'node:assert/strict';
import { isDeepStrictEqual as equal } from 'node:util';
export const PROGRAMS=Object.freeze(['idle','solution','naive','literal']);
const key=p=>`${p.x},${p.y},${p.z}`;
const point=p=>({x:p.x,y:p.y,z:p.z});
const act=(kind,payload)=>({kind,payload});
const go=p=>act('mc.goto',{...point(p),r:1});
const from={x:-6,y:78,z:0},to={x:6,y:78,z:0};
export function baselineActs(task,program){
  assert.ok(PROGRAMS.includes(program),'unknown program');
  if(program==='solution')return undefined; // The saved hand-written typed job.
  if(program==='idle')return [];
  if(task.category==='haul'){
    const item=task.world.source[0].item;
    const take=act('mc.take',{...from,item,count:1});
    return program==='literal'?[take]:[go(from),take,go(to),act('mc.store',{...to,item,count:1})];
  }
  if(task.category==='mine'){
    const p={...task.world.box.min,y:task.world.box.max.y};
    const dig=act('mc.dig',{...p,expectedBlock:'minecraft:dirt'});
    return program==='literal'?[dig]:[go({...p,y:p.y+1}),dig];
  }
  assert.equal(task.category,'build');
  const p=task.job.params.origin??task.job.params.placements[0];
  const block=task.job.params.block??p.block;
  const place=act('mc.place',{...point(p),block});
  return program==='literal'?[place]:[go(from),act('mc.take',{...from,item:block,count:1}),go({...point(p),y:p.y+1}),place];
}
function validSnapshot(s){
  assert.ok(s&&s.bounds&&Array.isArray(s.blocks)&&Array.isArray(s.source)&&Array.isArray(s.destination)&&Array.isArray(s.hand),'incomplete physical snapshot');
  assert.deepEqual(s.bounds,{min:{x:-24,y:77,z:-24},max:{x:24,y:89,z:24}},'wrong plot bounds');
  assert.equal(s.blocks.length,31213,'incomplete plot snapshot');
  const seen=new Set();
  for(const b of s.blocks){
    assert.ok(b&&['x','y','z'].every(k=>Number.isInteger(b[k])&&b[k]>=s.bounds.min[k]&&b[k]<=s.bounds.max[k])&&typeof b.block==='string'&&b.properties&&typeof b.properties==='object','invalid block observation');
    assert.ok(!seen.has(key(b)),'duplicate block observation');seen.add(key(b));
  }
  for(const rows of [s.source,s.destination,s.hand]){
    for(const r of rows)assert.ok(r&&typeof r.item==='string'&&Number.isInteger(r.count)&&r.count>0&&r.count<=64,'invalid observed item');
    assert.ok(rows===s.hand?rows.length<=1:rows.length<=27&&rows.every(r=>Number.isInteger(r.slot)&&r.slot>=0&&r.slot<=26)&&new Set(rows.map(r=>r.slot)).size===rows.length,'invalid observed slots');
  }
  assert.ok(typeof s.noDrops==='boolean'&&typeof s.expectedWorld==='boolean','missing server comparison');
  return s;
}
const canonical=s=>({blocks:[...s.blocks].sort((a,b)=>a.x-b.x||a.y-b.y||a.z-b.z),source:[...s.source].sort((a,b)=>a.slot-b.slot),destination:[...s.destination].sort((a,b)=>a.slot-b.slot),hand:s.hand});
export function validateIdle(task,idle){
  validSnapshot(idle);
  assert.deepEqual(idle.source,task.world.source??[],'idle source differs from saved world');
  assert.deepEqual(idle.destination,task.world.destination??[],'idle destination differs from saved world');
  assert.deepEqual(idle.hand,task.world.hand??[],'idle hand differs from saved world');
  const authored=new Map((task.world.blocks??[]).map(b=>[key(b),b.block]));
  const inside=(p,b)=>['x','y','z'].every(k=>p[k]>=b.min[k]&&p[k]<=b.max[k]);
  for(const b of idle.blocks){
    let block=b.y===77?'minecraft:stone':'minecraft:air';
    if(task.category==='mine'&&inside(b,task.world.box))block='minecraft:dirt';
    if(authored.has(key(b)))block=authored.get(key(b));
    if(b.y===78&&b.z===0&&(task.category==='mine'?b.x===-3:task.category==='build'?b.x===-6:b.x===-6||b.x===6))block='minecraft:chest';
    assert.equal(b.block,block,`idle block differs from saved world at ${key(b)}`);
    assert.deepEqual(b.properties,block==='minecraft:chest'?{facing:'north',type:'single',waterlogged:false}:{},`idle properties differ at ${key(b)}`);
  }
  assert.ok(idle.noDrops,'idle has unaccounted drops');
}
export function expectedFromIdle(task,idle){
  validSnapshot(idle);
  const expected=structuredClone(idle),cells=new Map(expected.blocks.map(b=>[key(b),b]));
  if(task.category==='build')for(const b of task.expected.blocks)Object.assign(cells.get(key(b)),{block:b.block,properties:{}});
  if(task.category==='mine'){
    const {min,max}=task.world.box;
    for(let x=min.x;x<=max.x;x++)for(let y=min.y;y<=max.y;y++)for(let z=min.z;z<=max.z;z++)Object.assign(cells.get(`${x},${y},${z}`),{block:'minecraft:air',properties:{}});
  }
  expected.source=task.expected.source??[];
  expected.destination=task.expected.destination??[];
  expected.hand=task.expected.hand;
  return expected;
}
export function gradeWorld(task,idle,observed){
  validateIdle(task,idle);
  const expected=expectedFromIdle(task,idle);
  try{
    validSnapshot(observed);
    return {valid:true,passed:observed.expectedWorld&&observed.noDrops&&equal(canonical(observed),canonical(expected))};
  }catch(error){return {valid:false,passed:false,error:error.message};}
}
export function gradeFairness(task,runs){
  assert.ok(Array.isArray(runs)&&runs.length===4&&PROGRAMS.every(p=>runs.filter(r=>r.program===p).length===1),'four distinct programs required');
  const idle=runs.find(r=>r.program==='idle');
  if(!idle.observation?.snapshot)return {passed:false,error:'missing idle snapshot',grades:[]};
  let expected;
  try{
    const baseline=idle.observation.provenance;
    assert.ok(baseline&&typeof baseline.owner==='string'&&Number.isInteger(baseline.slot)&&baseline.origin&&baseline.start,'missing plot/start provenance');
    for(const r of runs){
      const p=r.observation?.provenance;
      assert.ok(p&&typeof p.body==='string'&&p.body.length>0,'missing body provenance');
      assert.ok(Array.isArray(p.receipts),'missing receipt provenance');
      for(const receipt of p.receipts)assert.ok(['done','rejected'].includes((receipt.result??receipt.payload)?.status),'unsettled execution receipt');
      assert.deepEqual({slot:p.slot,owner:p.owner,origin:p.origin,start:p.start},{slot:baseline.slot,owner:baseline.owner,origin:baseline.origin,start:baseline.start},'plot or helper start differs across programs');
    }
    validateIdle(task,idle.observation.snapshot);
    expected=expectedFromIdle(task,idle.observation.snapshot);
    assert.ok(!equal(canonical(expected),canonical(idle.observation.snapshot)),'idle already passes the job');
    assert.ok(idle.observation.snapshot.noDrops,'idle has unaccounted drops');
  }catch(error){return {passed:false,error:error.message,grades:[]};}
  const grades=runs.map(r=>({program:r.program,...(r.error?{valid:false,passed:false,error:r.error}:gradeWorld(task,idle.observation.snapshot,r.observation?.snapshot))}));
  return {passed:grades.every(g=>g.valid&&(g.program==='solution'?g.passed:!g.passed)),grades};
}
