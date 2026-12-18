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
  // First placed layer above ground: a solid sealed floor, not water on terrain.
  disc(3,3,3,1,sb),ring(3,3,3,2,sb),
  box(3,2,3,1,2,1,B('chiseled_stone_bricks')),
  ring(3,3,1,4,B('stone_brick_slab')).filter(c=>!(c.x===4&&c.z===3)),
  // Water last; a face-connected spillway joins the spout to the filled basin.
  disc(3,3,2,2,B('water')).filter(c=>!(c.x===3&&c.z===3)),
  box(3,4,3,1,3,1,B('water')),box(4,3,3,1,2,1,B('water')));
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
// Rich object curriculum: accents replace occupied voxels, never duplicate them.
export const unicornSculpture=()=>{
  let c=union(...[1,5].flatMap(x=>[1,3].map(z=>box(x,1,z,1,3,1,B('white_concrete')))),
    box(1,4,1,5,2,3,B('white_concrete')),box(5,5,1,2,3,3,B('white_concrete')),
    box(6,8,2,1,2,1,B('gold_block')),box(0,4,2,1,3,1,B('pink_concrete')));
  c=setBlock(c,p=>p.x===5&&p.y>=6,B('purple_concrete'));
  return setBlock(c,p=>p.x===6&&p.y===7&&(p.z===1||p.z===3),B('cyan_concrete'));
};
export const lanternGazebo=()=>union(gazeboMini(),box(1,4,1,1,1,1,B('lantern')),box(5,4,5,1,1,1,B('lantern')),
  box(1,2,2,1,1,3,B('oak_stairs')),box(5,2,2,1,1,3,B('oak_stairs')));
export const stoneArchBridge=()=>{
  const piers=[0,10].map(x=>box(x,1,0,3,4,5,sb));
  const arch=[3,4,5,6,7,8,9].map(x=>box(x,2+Math.min(x-3,9-x,2),0,1,3-Math.min(x-3,9-x,2),5,B('mossy_stone_bricks')));
  return union(...piers,...arch,box(0,5,0,13,1,5,sb),...[0,4].map(z=>box(0,6,z,13,1,1,B('stone_brick_wall'))));
};
export const medievalWindmill=()=>union(shift(house({w:7,d:7,h:8,wall:cob,roof:spruce,post:log}),2,0,0),
  box(5,6,7,1,7,1,oak),box(2,9,7,7,1,1,oak),
  box(6,10,7,2,3,1,B('white_wool')),box(3,6,7,2,3,1,B('white_wool')),
  box(2,10,7,3,2,1,B('white_wool')),box(6,7,7,3,2,1,B('white_wool')),box(5,9,7,1,1,1,log));
export const stripedMarketStall=()=>union(...[0,6].flatMap(x=>[0,4].map(z=>box(x,1,z,1,4,1,log))),
  ...Array.from({length:7},(_,x)=>box(x,5,0,1,1,5,B(x%2?'white_wool':'red_wool'))),
  box(1,1,1,5,1,1,B('barrel')),box(1,2,1,2,1,1,B('melon')),box(4,2,1,2,1,1,B('pumpkin')));
export const tentCampsite=()=>union(shift(campfireSeating(),8,0,0),
  ...Array.from({length:4},(_,i)=>box(i,1,0,1,1+i,7,B('orange_wool')).filter(p=>p.y===1+i||p.z===0||p.z===6)),
  ...Array.from({length:3},(_,i)=>box(4+i,1,0,1,3-i,7,B('orange_wool')).filter(p=>p.y===3-i||p.z===0||p.z===6)),
  box(1,1,1,5,1,5,oak),box(2,2,1,2,1,3,B('red_wool')),box(3,4,0,1,1,7,log));
export const koiPond=()=>union(ring(5,4,4,1,cob),disc(5,4,3,1,B('water')),
  ...[[3,3],[6,5],[5,2]].map(([x,z])=>box(x,2,z,1,1,1,B('lily_pad'))),
  box(2,1,3,1,1,1,B('orange_concrete')),box(7,1,4,1,1,1,B('white_concrete')));
export const wishingWell=()=>union(well(),box(0,3,2,5,1,1,log),box(2,3,2,1,1,1,B('cauldron')),
  box(0,4,2,1,1,1,B('tripwire_hook')),box(4,4,2,1,1,1,B('tripwire_hook')));
export const pixelCat=()=>{
  let c=union(box(1,1,1,5,4,3,B('orange_concrete')),box(0,5,0,7,3,4,B('orange_concrete')),
    box(0,8,0,2,2,2,B('orange_concrete')),box(5,8,0,2,2,2,B('orange_concrete')),box(6,1,2,3,1,1,B('orange_concrete')),box(8,2,2,1,3,1,B('orange_concrete')));
  c=setBlock(c,p=>p.z===0&&p.y===6&&(p.x===1||p.x===5),B('lime_concrete'));
  return setBlock(c,p=>p.z===0&&p.y===5&&p.x===3,B('pink_concrete'));
};
export const gardenPergola=()=>union(...[0,8].flatMap(x=>[0,6].map(z=>box(x,1,z,1,5,1,log))),
  ...[0,2,4,6].map(z=>box(0,6,z,9,1,1,oak)),box(0,5,0,1,1,7,oak),box(8,5,0,1,1,7,oak),
  box(1,1,0,2,1,1,B('moss_block')),box(1,2,0,2,1,1,B('poppy')),box(6,1,6,2,1,1,B('moss_block')),box(6,2,6,2,1,1,B('dandelion')));
