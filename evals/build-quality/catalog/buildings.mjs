// Tier 3 (medium buildings) and Tier 4 (large buildings and venues) reference blueprints.
// Every building has its door on the +z (south) face and is x-symmetric unless noted.
import {union,box,walls,shift,carve,setBlock,disc,ring,house} from './voxel.mjs';
const B=n=>`minecraft:${n}`;
const oak=B('oak_planks'),spruce=B('spruce_planks'),log=B('oak_log'),slog=B('spruce_log'),sb=B('stone_bricks'),cob=B('cobblestone'),glass=B('glass');
// ---- Tier 3
export const starterCottage=()=>house({w:7,d:6,h:3,wall:oak,roof:B('brick_stairs'),door:{x:3,w:1,h:2},windowsFront:[1,5],windowsSide:[2],post:log});
export const furnishedCabin=()=>union(
  house({w:9,d:7,h:4,wall:slog,roof:spruce,door:{x:4,w:1,h:2},windowsFront:[2,6],windowsSide:[3],post:log}),
  box(1,1,1,2,1,3,B('red_wool')),box(1,2,1,1,1,1,B('white_wool')),box(6,1,1,2,1,1,B('crafting_table')),box(7,1,2,1,1,2,B('chest')),
  box(4,1,3,1,1,1,B('oak_fence')),box(3,1,3,1,1,1,B('oak_stairs')),box(5,1,3,1,1,1,B('oak_stairs')),box(4,2,3,1,1,1,B('oak_pressure_plate')),box(4,1,1,1,3,1,B('glowstone')));
export const blacksmithForge=()=>union(
  house({w:7,d:6,h:4,wall:cob,roof:B('stone_bricks'),door:{x:3,w:1,h:2},windowsFront:[1,5],post:B('stone_bricks')}),
  box(0,5,5,1,1,1,B('stone_bricks')),box(5,5,1,1,3,1,B('bricks')),box(5,1,1,1,4,1,B('bricks')),
  box(1,1,2,2,1,1,B('furnace')),box(1,2,2,2,1,1,B('lava')),box(4,1,2,1,1,1,B('anvil')),box(5,1,3,1,1,1,B('cauldron')),box(4,1,3,1,1,1,B('smithing_table')));
export const greenhouse=()=>union(
  house({w:9,d:6,h:3,wall:glass,roof:glass,door:{x:4,w:1,h:2},post:log}),
  box(0,1,0,9,1,1,B('stone_bricks')),box(1,1,2,3,1,2,B('farmland')),box(5,1,2,3,1,2,B('farmland')),box(1,2,2,3,1,2,B('wheat')),box(5,2,2,3,1,2,B('pumpkin_stem')));
export const boathouseDock=()=>{
  const pillars=[1,4,7,10].flatMap(z=>[0,4].map(x=>box(x,1,z,1,2,1,slog)));
  const deck=box(0,3,0,5,1,18,spruce).map(c=>c);
  const hut=shift(house({w:5,d:7,h:3,wall:oak,roof:spruce,door:{x:2,w:1,h:2},post:slog}),0,3,11);
  const lamp=[[0,17],[4,17]].map(([x,z])=>box(x,4,z,1,2,1,B('oak_fence')));
  const piles=[...[1,4,7,10,13,16].flatMap(z=>[0,4].map(x=>box(x,1,z,1,2,1,slog)))];
  return union(deck,pillars,piles,hut,...lamp,box(2,3,17,1,1,1,B('lantern')));
};
export const watchtower=()=>{
  const body=house({w:5,d:5,h:8,wall:sb,roof:sb,roofMax:1,door:{x:2,w:1,h:2},windowsFront:[2],wy:5,post:B('mossy_stone_bricks')});
  const merlons=[[0,0],[2,0],[4,0],[0,2],[4,2],[0,4],[2,4],[4,4]].map(([x,z])=>box(x,10,z,1,1,1,sb));
  return union(body,...merlons,box(2,10,2,1,5,1,B('oak_fence')),box(3,13,2,2,2,1,B('red_wool')));
};
// ---- Tier 4
export const barnAndSilo=()=>{
  const barn=shift(house({w:9,d:9,h:5,wall:B('red_terracotta'),roof:oak,door:{x:3,w:3,h:3},windowsFront:[1,7],wy:4,post:B('white_concrete')}),0,0,5);
  const silo=union(...Array.from({length:10},(_,i)=>ring(2,2,2,1+i,i%3===0?B('iron_block'):B('stone_bricks'))),disc(2,2,2,11,B('iron_block')),disc(2,2,1,12,B('iron_block')),box(2,13,2,1,1,1,B('lightning_rod')));
  return union(barn,silo.filter(c=>!(c.x===2&&c.z===4&&c.y<=2)));
};
export const libraryHall=()=>{
  let c=house({w:15,d:9,h:6,wall:sb,roof:B('dark_oak_planks'),door:{x:6,w:3,h:3},windowsFront:[2,4,10,12],wy:3,windowsSide:[2,4,6],post:B('chiseled_stone_bricks')});
  const pediment=box(4,7,8,7,1,1,B('quartz_block')).concat(box(5,8,8,5,1,1,B('quartz_block')),box(6,9,8,3,1,1,B('chiseled_stone_bricks')));
  return union(c,pediment,box(2,1,1,11,3,1,B('bookshelf')),box(6,7,0,3,3,9,B('dark_oak_planks')),box(7,10,3,1,1,1,B('lantern')));
};
export const twoStoryVilla=()=>{
  let c=house({w:11,d:9,h:7,wall:B('white_concrete'),roof:B('dark_oak_planks'),door:{x:5,w:1,h:2},windowsFront:[2,8],wy:2,windowsSide:[2,6],post:B('stripped_oak_log')});
  const floor=box(1,4,1,9,1,6,oak).filter(p=>!(p.x>=8&&p.z<=3));
  const balcony=[box(4,4,9,3,1,2,oak),...[4,6].map(x=>box(x,5,10,1,1,1,B('oak_fence'))),box(4,5,10,3,1,1,B('oak_fence'))];
  return union(c,floor,...balcony,box(8,1,1,1,1,1,B('oak_stairs')),box(9,2,1,1,1,1,B('oak_stairs')),box(9,3,1,1,1,1,B('oak_stairs')),
    box(3,1,3,5,1,3,B('red_wool')),box(5,1,6,1,1,1,B('oak_stairs')));
};
export const suspensionBridge=()=>{
  const L=31,W=5,deckY=4,top=14,cableAt=z=>{const t=(z-15)/9;return Math.round(5+(top-5)*Math.min(1,t*t));};
  const deck=box(0,deckY,0,W,1,L,B('spruce_planks'));
  const abut=[0,L-3].flatMap(z=>box(0,1,z,W,3,3,sb));
  const towers=[6,24].flatMap(z=>[-1,5].flatMap(x=>[box(x,1,z,1,top,1,sb),box(x,top+1,z,1,1,1,B('chiseled_stone_bricks'))]));
  const cross=[6,24].map(z=>box(-1,top-2,z,7,1,1,sb));
  const cables=[];
  for(const x of [-1,5])for(let z=0;z<L;z++){
    const y=z<6?top-(6-z)*2:z>24?top-(z-24)*2:cableAt(z);
    const yy=Math.max(deckY+2,y);cables.push(box(x,Math.min(yy,top),z,1,1,1,B('chain')));
    const prev=z<L-1?Math.max(deckY+2,z+1<6?top-(6-z-1)*2:z+1>24?top-(z+1-24)*2:cableAt(z+1)):yy;
    for(let k=Math.min(yy,prev);k<=Math.max(yy,prev);k++)cables.push(box(x,Math.min(k,top),z,1,1,1,B('chain')));
    if(z%3===0&&z>6&&z<24)cables.push(box(x,deckY+1,z,1,Math.max(0,yy-deckY-1),1,B('iron_bars')));
  }
  const rails=[0,4].map(x=>box(x,deckY+1,0,1,1,L,B('oak_fence')));
  return union(deck,abut,...towers,...cross,...cables,...rails.map(r=>r.filter(c=>c.z%2===0||true).filter(c=>true)));
};
export const amphitheater=()=>{
  const cz=3;let cells=[];
  for(let x=0;x<=20;x++)for(let z=cz;z<=cz+10;z++){
    const r=Math.hypot(x-10,z-cz);
    if(r<=3.5)cells.push(...box(x,1,z,1,1,1,B('smooth_quartz')));
    else if(r>=5&&r<=10.5){const h=Math.min(5,1+Math.floor((r-5)/1.2));cells.push(...box(x,1,z,1,h,1,r>9.5?sb:h%2?B('stone_brick_slab'):B('smooth_stone')));}
  }
  cells=cells.filter(c=>!(c.z<cz));
  const backwall=box(2,1,0,17,4,3,sb).filter(c=>Math.abs(c.x-10)>=2||c.y>1);
  const pillars=[3,17].map(x=>box(x,5,1,1,3,1,B('quartz_pillar')));
  return union(cells,backwall,...pillars,box(3,8,1,15,1,1,B('quartz_slab')));
};
export const lighthouse=()=>{
  // Square tapering tower (door on +z), then a glazed lantern room, gallery and cap.
  const stages=[[9,5,1],[7,5,4],[5,5,2]];let cells=[],y=1;
  for(const [w,h,i] of stages){const o=(9-w)/2;cells.push(...walls(o,y,o,w,h,w,y>6?B('red_concrete'):B('white_concrete')),...box(o,y+h,o,w,1,w,B('stone_bricks')));y+=h+1;}
  cells=carve(cells,c=>c.z===8&&c.x===4&&c.y<=2);
  cells=setBlock(cells,c=>c.y===9&&(c.x===2||c.x===6)&&c.z===2,B('red_concrete'));
  cells.push(...box(0,1,0,0,0,0)); 
  const o=2;cells.push(...box(1,y,1,7,1,7,B('stone_bricks')),...walls(1,y+1,1,7,1,7,B('iron_bars')).filter(c=>true));
  cells.push(...walls(2,y,2,5,1,5,B('stone_bricks')));
  const lantern=walls(3,y+1,3,3,2,3,B('glass')),core=box(4,y+1,4,1,2,1,B('glowstone'));
  const cap=[box(2,y+3,2,5,1,5,B('red_concrete')),box(3,y+4,3,3,1,3,B('red_concrete')),box(4,y+5,4,1,1,1,B('lightning_rod'))];
  return union(cells,lantern,core,...cap);
};
export const twoStoryTavern=()=>union(
  house({w:11,d:9,h:8,wall:B('white_terracotta'),roof:spruce,post:slog,windowsFront:[2,8],windowsSide:[2,6]}),
  carve(box(1,4,1,9,1,7,oak),p=>p.x>=7&&p.z>=3),
  ...Array.from({length:4},(_,i)=>box(8,1,2+i,1,1+i,1,B('oak_stairs'))),
  box(1,1,1,1,13,1,B('bricks')),box(2,1,2,4,1,1,B('barrel')),box(4,1,4,1,1,1,B('oak_fence')),box(3,2,4,3,1,1,B('oak_slab')),
  box(2,1,4,1,1,1,B('oak_stairs')),box(6,1,4,1,1,1,B('oak_stairs')),box(2,5,2,2,1,3,B('red_wool')));
export const glassConservatory=()=>union(
  house({w:13,d:9,h:5,wall:B('glass_pane'),roof:glass,roofMax:3,post:log,door:{x:6,w:1,h:2}}),
  carve(walls(0,1,0,13,1,9,sb),p=>p.x===6&&p.z===8),
  ...[2,8].flatMap(x=>[box(x,1,2,3,1,5,B('dirt')),box(x,2,2,3,1,2,B('poppy')),box(x,2,5,3,1,2,B('dandelion'))]),
  box(6,1,1,1,1,7,B('mossy_stone_bricks')));
export const spiralWatchtower=()=>{
  const stair=[[2,1],[3,1],[4,1],[5,1],[5,2],[5,3],[5,4],[5,5],[4,5],[3,5],[2,5],[1,5],[1,4],[1,3],[1,2],[1,1]];
  return union(carve(walls(0,1,0,7,11,7,sb),p=>p.x===3&&p.z===6&&p.y<=2),
    box(3,1,3,1,11,1,B('chiseled_stone_bricks')),
    ...stair.map(([x,z],i)=>box(x,1+Math.floor(i*11/16),z,1,1,1,B('stone_brick_stairs'))),
    // Leave two-block headroom above the upper steps, then step onto the rooftop.
    carve(box(0,12,0,7,1,7,sb),p=>p.x===1&&p.z<=3&&p.z>=1),
    box(2,12,1,1,1,1,B('stone_brick_stairs')),...Array.from({length:4},(_,i)=>[box(i*2,13,0,1,1,1,sb),box(i*2,13,6,1,1,1,sb),box(0,13,i*2,1,1,1,sb),box(6,13,i*2,1,1,1,sb)]));
};
export const redBarnPen=()=>union(house({w:9,d:9,h:5,wall:B('red_terracotta'),roof:spruce,post:B('white_concrete'),door:{x:3,w:3,h:3}}),
  carve(walls(9,1,1,8,2,8,B('oak_fence')),p=>p.x===9&&p.z===4),box(10,1,2,2,2,2,B('hay_block')),box(14,1,6,2,1,1,B('water')));
export const readingLibrary=()=>union(house({w:11,d:9,h:5,wall:sb,roof:spruce,post:log,windowsFront:[2,8],windowsSide:[4]}),
  box(1,1,1,9,3,1,B('bookshelf')),box(1,1,2,1,3,4,B('bookshelf')),box(9,1,2,1,3,4,B('bookshelf')),
  box(3,1,4,1,1,2,B('oak_stairs')),box(7,1,4,1,1,2,B('oak_stairs')),box(5,1,4,1,1,1,B('oak_fence')),box(4,2,4,3,1,2,B('oak_slab')),box(5,3,4,1,1,1,B('lantern')));
export const stationPlatform=()=>union(box(0,1,0,21,1,9,sb),
  ...[2,10,18].flatMap(x=>[0,8].map(z=>box(x,2,z,1,5,1,log))),box(1,7,0,19,1,9,spruce),
  box(0,2,3,21,1,1,B('rail')),box(0,2,5,21,1,1,B('rail')),box(4,2,7,4,1,1,B('oak_stairs')),box(15,2,7,2,1,1,B('barrel')),
  box(10,6,4,1,1,1,B('lantern')));
export const beaconLighthouse=()=>union(lighthouse(),box(4,20,4,1,1,1,B('sea_lantern')));
export const oakTreehouse=()=>union(box(6,1,6,3,10,3,log),
  disc(7,7,6,11,B('oak_leaves')),disc(7,7,5,12,B('oak_leaves')),disc(7,7,4,13,B('oak_leaves')),
  box(2,8,2,11,1,11,oak),shift(house({w:7,d:7,h:4,wall:oak,roof:spruce,post:log,windowsFront:[1,5]}),4,8,4),
  ...Array.from({length:7},(_,i)=>box(7,1,i,1,1+i,1,B('oak_stairs'))),box(7,8,7,1,1,1,B('lantern')));
