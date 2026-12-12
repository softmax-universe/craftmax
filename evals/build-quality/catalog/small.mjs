// Tier 1 (small objects) and Tier 2 (sculptures and landmarks) reference blueprints.
import {union,box,walls,shift,carve,setBlock,disc,ring,house} from './voxel.mjs';
const B=n=>`minecraft:${n}`;
const oak=B('oak_planks'),spruce=B('spruce_planks'),log=B('oak_log'),slog=B('spruce_log'),sb=B('stone_bricks'),cob=B('cobblestone');
// ---- Tier 1
export const parkBench=()=>union(
  ...[[0,0],[4,0],[0,1],[4,1]].map(([x,z])=>box(x,1,z,1,1,1,slog)),
  box(0,2,0,5,1,2,oak),box(0,3,0,5,2,1,spruce));
export const streetLamp=()=>union(box(0,1,0,3,1,3,sb),box(1,2,1,1,4,1,B('cobblestone_wall')),
  box(0,6,1,3,1,1,B('glowstone')),box(1,6,0,1,1,3,B('glowstone')),box(1,7,1,1,1,1,B('stone_brick_slab')));
export const well=()=>union(
  walls(0,1,0,5,2,5,cob),box(1,1,1,3,1,3,B('water')),
  ...[[0,0],[4,0],[0,4],[4,4]].map(([x,z])=>box(x,3,z,1,3,1,slog)),
  box(0,6,0,5,1,5,spruce),box(1,7,1,3,1,3,spruce),box(2,8,2,1,1,1,B('spruce_slab')),box(2,3,2,1,3,1,B('chain')));
export const campfireSeating=()=>union(
  ring(3,3,1,1,cob),box(3,1,3,1,1,1,B('campfire')),box(3,2,3,1,1,1,B('fire')),
  box(0,1,2,1,1,3,log),box(6,1,2,1,1,3,log),box(2,1,0,3,1,1,log),box(2,1,6,3,1,1,log));
export const gazeboMini=()=>{
  const posts=[[0,0],[6,0],[0,6],[6,6]].flatMap(([x,z])=>box(x,2,z,1,3,1,slog));
  const rails=walls(0,2,0,7,1,7,B('oak_fence')).filter(c=>!(c.z===6&&c.x===3));
  return union(box(0,1,0,7,1,7,oak),posts,rails,box(0,5,0,7,1,7,spruce),box(1,6,1,5,1,5,spruce),box(2,7,2,3,1,3,spruce),box(3,8,3,1,1,1,B('lantern')));
};
export const oakTreeCustom=()=>{
  const leaves=B('oak_leaves'),trunk=box(4,1,4,1,5,1,log);
  return union(disc(4,4,3,5,leaves),disc(4,4,3,6,leaves),disc(4,4,2,7,leaves),disc(4,4,1,8,leaves),
    trunk,...[[3,4],[5,4],[4,3],[4,5]].map(([x,z])=>box(x,1,z,1,1,1,log)));
};
// ---- Tier 2
export const stoneFountain=()=>union(
  ring(3,3,3,1,sb,2),disc(3,3,2,1,B('water')),box(3,1,3,1,3,1,B('chiseled_stone_bricks')),
  ring(3,3,1,4,B('stone_brick_slab')),box(3,4,3,1,2,1,B('water')));
export const christmasTree=()=>{
  const g=B('spruce_leaves'),radii=[4,3,3,2,2,1];
  let cells=union(box(4,1,4,1,2,1,slog),...radii.map((r,i)=>disc(4,4,r,i+2,g)));
  cells=setBlock(cells,c=>(c.y===3&&Math.abs(c.x-4)===3&&c.z===4)||(c.y===5&&Math.abs(c.x-4)===2&&c.z===4),B('red_wool'));
  cells=setBlock(cells,c=>c.y===4&&c.x===4&&Math.abs(c.z-4)===3,B('yellow_wool'));
  return union(cells,box(4,8,4,1,1,1,B('glowstone')),...[[1,1],[7,1],[1,7],[7,7]].map(([x,z])=>box(x,1,z,1,1,1,B(x<4?'red_wool':'blue_wool'))));
};
export const stoneArchway=()=>union(
  box(0,1,0,2,5,3,sb),box(7,1,0,2,5,3,sb),box(2,5,0,1,1,3,B('stone_brick_stairs')),box(6,5,0,1,1,3,B('stone_brick_stairs')),
  box(0,6,0,9,1,3,sb),box(2,7,0,5,1,3,B('mossy_stone_bricks')),box(4,7,0,1,1,3,B('chiseled_stone_bricks')));
export const windmillTower=()=>{
  const body=house({w:5,d:5,h:6,wall:cob,roof:oak,roofMax:3,door:{x:2,w:1,h:2}});
  const hub=box(2,5,5,1,1,1,log),blades=[...box(2,3,5,1,5,1,oak),...box(0,5,5,5,1,1,oak)];
  return union(body,blades.map(c=>({...c,block:(c.x+c.y)%2?B('white_wool'):oak})),hub);
};
export const clockTower=()=>{
  let cells=house({w:5,d:5,h:9,wall:B('bricks'),roof:sb,roofMax:3,door:{x:2,w:1,h:2},post:sb});
  for(const z of [0,4])cells=union(cells,box(1,6,z,3,3,1,B('quartz_block')),box(2,7,z,1,1,1,B('black_concrete')));
  return union(cells,box(2,13,2,1,2,1,B('iron_bars')));
};
export const pixelStatueCreeper=()=>{
  const g=B('green_concrete'),dark=B('black_concrete');
  let cells=union(...[[0,0],[4,0],[0,3],[4,3]].map(([x,z])=>box(x,1,z,2,2,2,g)),box(0,3,1,6,3,3,g),box(0,6,0,6,4,4,g));
  cells=setBlock(cells,c=>c.z===0&&c.y>=6&&((c.x===1||c.x===4)&&c.y>=8||(c.x===2||c.x===3)&&c.y>=7&&c.y<=8||(c.x===1||c.x===4)&&c.y===6||(c.x===1||c.x===4)&&c.y===7),dark);
  return setBlock(cells,c=>c.z>0&&(c.x*7+c.y*3+c.z)%11===0,B('lime_concrete'));
};
