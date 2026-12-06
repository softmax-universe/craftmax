// Offline adapter over saved voxel data, not a simulated pathfinder or live bot.
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import minecraftData from 'minecraft-data';
import makeBlock from 'prismarine-block';
import { Vec3 } from 'vec3';
import pathfinder from 'mineflayer-pathfinder';
const require = createRequire(import.meta.url);
const Move = require('mineflayer-pathfinder/lib/move.js');
export const worldsDir = new URL('./worlds/', import.meta.url);
export const version = '1.21.8';
export const engine = {name:'mineflayer-pathfinder',version:require('mineflayer-pathfinder/package.json').version,minecraft:version,minecraftData:require('minecraft-data/package.json').version,prismarineBlock:require('prismarine-block/package.json').version};
export const worldIds=['bridge-gap','claim-edge','door','flat','ladder','lava-edge','pit','stairs','wall','water'];
const registry = minecraftData(version), Block = makeBlock(registry);
export function loadWorlds() {
  const worlds=readdirSync(worldsDir).filter(n=>n.endsWith('.json')).sort().map(n=>JSON.parse(readFileSync(new URL(n, worldsDir),'utf8')));
  if(JSON.stringify(worlds.map(w=>w.id))!==JSON.stringify(worldIds)) throw new Error('saved world catalog must contain exactly the ten named cases');
  for(const w of worlds) validateWorld(w);
  return worlds;
}
export const digest = world => createHash('sha256').update(JSON.stringify(world)).digest('hex');
export function inside(p, box) { return ['x','y','z'].every((k,i)=>p[k]>=box.min[i] && p[k]<=box.max[i]); }
export function stateId(name) {
  const match=/^([a-z_]+)(?:\[(.*)\])?$/.exec(name);
  if (!match || !registry.blocksByName[match[1]]) throw new Error(`unknown block ${name}`);
  const props=Object.fromEntries((match[2]??'').split(',').filter(Boolean).map(s=>s.split('=')));
  const type=registry.blocksByName[match[1]];
  const defaults=Block.fromStateId(type.defaultState,0).getProperties();
  for(const key of Object.keys(props)) if(!(key in defaults)) throw new Error(`unknown block property ${key}`);
  const desired={...Object.fromEntries(Object.entries(defaults).map(([k,v])=>[k,String(v)])),...props};
  for(let id=type.minStateId;id<=type.maxStateId;id++) {
    const block=Block.fromStateId(id,0), actual=block.getProperties();
    if(Object.entries(desired).every(([k,v])=>String(actual[k])===v)) return id;
  }
  throw new Error(`unknown block properties ${name}`);
}
export function validateWorld(w) {
  const triple=a=>Array.isArray(a) && a.length===3 && a.every(Number.isSafeInteger);
  const pos=a=>({x:a[0],y:a[1],z:a[2]});
  const box=b=>b && triple(b.min) && triple(b.max) && b.min.every((v,i)=>v<=b.max[i]);
  if(w.format!==1 || !worldIds.includes(w.id) || !box(w.bounds) || !triple(w.start) || !triple(w.goal) || !inside(pos(w.start),w.bounds) || !inside(pos(w.goal),w.bounds)) throw new Error('invalid saved world bounds/start/goal');
  const volume=w.bounds.min.reduce((v,n,i)=>v*(w.bounds.max[i]-n+1),1);
  if(volume>10000 || !w.policy || typeof w.policy.dig!=='boolean' || !Number.isSafeInteger(w.policy.scaffolding) || w.policy.scaffolding<0 || w.policy.scaffolding>64) throw new Error('invalid world volume/policy');
  if(w.claim && (!box(w.claim) || !inside(pos(w.start),w.claim) || !inside(pos(w.goal),w.claim))) throw new Error('invalid claim');
  if(!Array.isArray(w.fills) || w.fills.length>100 || !w.golem || typeof w.golem.expectedReach!=='boolean' || !Array.isArray(w.golem.prelude)) throw new Error('invalid saved fills/golem policy');
  for(const f of w.fills) {
    if(!triple(f.from) || !triple(f.to) || !f.from.every((v,i)=>v<=f.to[i]) || !inside(pos(f.from),w.bounds) || !inside(pos(f.to),w.bounds)) throw new Error('fill outside saved volume');
    stateId(f.block);
  }
}
export function voxelWorld(world) {
  const blocks=new Map();
  for(const {from,to,block} of world.fills) {
    const state=stateId(block);
    for(let x=from[0];x<=to[0];x++) for(let y=from[1];y<=to[1];y++) for(let z=from[2];z<=to[2];z++) blocks.set(`${x},${y},${z}`,state);
  }
  return p=>{
    p=p.floored();
    const id=inside(p,world.bounds) ? blocks.get(`${p.x},${p.y},${p.z}`)??registry.blocksByName.air.defaultState : registry.blocksByName.bedrock.defaultState;
    const block=Block.fromStateId(id,0); block.position=p; return block;
  };
}
export function planner(world) {
  const bot=new EventEmitter();
  bot.registry=registry; bot.game={minY:world.bounds.min[1]};
  bot.entity={position:new Vec3(...world.start),effects:{},onGround:true};
  bot.entities={}; bot.blockAt=voxelWorld(world); bot.clearControlStates=()=>{};
  bot.inventory={items:()=>world.policy.scaffolding ? [{type:registry.itemsByName.cobblestone.id,count:world.policy.scaffolding}] : []};
  pathfinder.pathfinder(bot);
  const movements=new pathfinder.Movements(bot);
  Object.assign(movements,{canDig:world.policy.dig,allow1by1towers:false,allowParkour:false,allowSprinting:false,allowEntityDetection:false,canOpenDoors:false,digCost:1,placeCost:1,liquidCost:1});
  // Outside the saved volume/claim is forbidden, not an unknown chunk or a cheap detour.
  const allowed=p=>inside(p,world.bounds) && (!world.claim || inside(p,world.claim));
  movements.exclusionAreasStep.push(b=>allowed(b.position)?0:100);
  movements.exclusionAreasBreak.push(b=>allowed(b.position)?0:100);
  movements.exclusionAreasPlace.push(b=>allowed(b.position)?0:100);
  bot.pathfinder.setMovements(movements);
  return {bot,movements,goal:new pathfinder.goals.GoalBlock(...world.goal)};
}
export function stepData(n) {
  return {x:n.x,y:n.y,z:n.z,toBreak:n.toBreak.map(p=>({x:p.x,y:p.y,z:p.z})),toPlace:n.toPlace.map(p=>JSON.parse(JSON.stringify(p)))};
}
export function generate(world) {
  const {bot,movements,goal}=planner(world);
  let result;
  for(const value of bot.pathfinder.getPathFromTo(movements,bot.entity.position,goal,{optimizePath:false,timeout:10000,tickTimeout:10000,searchRadius:64})) result=value.result;
  if(result.status!=='success') throw new Error(`${world.id}: reference search ${result.status}`);
  const path=result.path.map(stepData);
  return {format:1,world:world.id,worldSha256:digest(world),engine,policy:world.policy,start:world.start,goal:world.goal,status:result.status,cost:result.cost,needsDigging:path.some(n=>n.toBreak.length>0),needsPlacing:path.some(n=>n.toPlace.some(p=>!p.useOne)),path};
}
export function compare(world,candidate) {
  if(candidate.world!==world.id || JSON.stringify(candidate.start)!==JSON.stringify(world.start) || !Array.isArray(candidate.path) || candidate.path.length>4096) throw new Error('candidate must name the world, exact start and at most 4096 path steps');
  const {movements,goal}=planner(world);
  let previous=new Move(...world.start,movements.countScaffoldingItems(),0),cost=0;
  for(const [i,step] of candidate.path.entries()) {
    if(!step || !['x','y','z'].every(k=>Number.isSafeInteger(step[k]))) throw new Error(`invalid coordinate at step ${i}`);
    const matches=movements.getNeighbors(previous).filter(n=>n.x===step.x && n.y===step.y && n.z===step.z);
    // Coordinates alone are accepted; choose the cheapest permitted edge and
    // account for its required edits. Supplied costs/edits can never lower the cost.
    const next=matches.sort((a,b)=>a.cost-b.cost)[0];
    if(!next) throw new Error(`illegal transition at step ${i}`);
    cost+=next.cost;previous=next;
  }
  if(!goal.isEnd(previous)) throw new Error('candidate does not reach the goal');
  const reference=generate(world);
  return {world:world.id,candidateCost:cost,referenceCost:reference.cost,costRatio:cost/reference.cost,steps:candidate.path.length,costModel:'pinned Mineflayer movement graph; not seconds, money, or a golem optimum'};
}
export function referenceFile(world) {return new URL(`./references/${world.id}.json`,import.meta.url);}
export const modulePath=fileURLToPath(import.meta.url);
