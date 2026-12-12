// Tier 5 reference compositions: reuse the tier 1-4 blueprints as named sub-components
// on a lot, joined by carpet paths and a plaza. Footprints never overlap.
import {box,walls,union,setBlock} from './voxel.mjs';
import {compose} from './compose.mjs';
import {stoneFountain,streetLamp,well,gazeboMini,oakTreeCustom,parkBench} from './small.mjs';
import {clockTower,} from './small.mjs';
import {starterCottage,furnishedCabin,blacksmithForge,greenhouse,boathouseDock} from './buildings.mjs';
import {barnAndSilo} from './buildings.mjs';
const B=n=>`minecraft:${n}`;
const marketStall=(a,b)=>union(...[[0,0],[4,0],[0,2],[4,2]].map(([x,z])=>box(x,1,z,1,3,1,B('oak_fence'))),
  box(0,4,0,5,1,3,B(a)),box(1,5,1,3,1,1,B(b)),box(1,1,0,3,1,1,B('barrel')),box(1,2,0,1,1,1,B('red_wool')),box(3,2,0,1,1,1,B('melon')));
const pond=()=>union(walls(0,1,0,7,1,5,B("cobblestone")),box(1,1,1,5,1,3,B("water")));
const cropField=()=>union(box(0,1,0,12,1,7,B('farmland')),box(0,1,3,12,1,1,B('water')),
  ...Array.from({length:12},(_,x)=>[0,1,2,4,5,6].map(z=>box(x,2,z,1,1,1,x%2?B('wheat'):B('carrots')))).flat());
const mountain=()=>{const out=[];for(let x=0;x<25;x++)for(let z=0;z<6;z++){const h=Math.max(1,9-Math.floor(Math.abs(x-12)*0.7)-(5-z>2?1:0));out.push(...box(x,1,z,1,h,1,h>6?B('snow_block'):h>3?B('stone'):B('grass_block')));}return out;};
const stall=(i)=>marketStall(i%2?'red_wool':'blue_wool','white_wool');
export const townSquare=()=>compose({
  plaza:{x:7,z:6,w:10,d:12},
  paths:[{x:10,z:5,w:3,d:1}],
  components:[{name:'clock-tower',cells:clockTower(),at:{x:9,z:0}},{name:'fountain',cells:stoneFountain(),at:{x:8,z:9}},
    {name:'cottage',cells:starterCottage(),at:{x:0,z:6}},{name:'forge',cells:blacksmithForge(),at:{x:17,z:6}}]});
export const largePark=()=>compose({
  paths:[{x:8,z:0,w:2,d:15},{x:0,z:7,w:24,d:1},{x:0,z:15,w:24,d:2}],
  components:[{name:'oak-west',cells:oakTreeCustom(),at:{x:1,z:0}},{name:'oak-east',cells:oakTreeCustom(),at:{x:10,z:0}},
    {name:'gazebo',cells:gazeboMini(),at:{x:17,z:0}},{name:'bench-west',cells:parkBench(),at:{x:0,z:13}},{name:'bench-east',cells:parkBench(),at:{x:12,z:13}},
    {name:'lamp-west',cells:streetLamp(),at:{x:5,z:17}},{name:'lamp-east',cells:streetLamp(),at:{x:9,z:17}},{name:'pond',cells:pond(),at:{x:14,z:17}}]});
export const mountainRetreatCenter=()=>compose({
  plaza:{x:2,z:15,w:21,d:6},
  paths:[{x:3,z:14,w:1,d:1},{x:20,z:14,w:1,d:1}],
  components:[{name:'mountain-backdrop',scenery:true,cells:mountain(),at:{x:0,z:0}},{name:'cottage',cells:starterCottage(),at:{x:0,z:8}},
    {name:'main-lodge',cells:furnishedCabin(),at:{x:7,z:8}},{name:'sun-room',cells:greenhouse(),at:{x:16,z:8}}]});
export const homesteadFarmstead=()=>compose({
  paths:[{x:7,z:2,w:5,d:1},{x:7,z:2,w:1,d:4},{x:7,z:5,w:3,d:1},{x:9,z:5,w:1,d:8}],
  components:[{name:'farmhouse',cells:starterCottage(),at:{x:0,z:0}},{name:'barn-and-silo',cells:barnAndSilo(),at:{x:12,z:0}},
    {name:'well',cells:well(),at:{x:4,z:6}},{name:'crop-field',cells:cropField(),at:{x:0,z:13}}]});
export const harborMarket=()=>compose({
  plaza:{x:0,z:18,w:24,d:6},
  components:[{name:'harbor-basin',scenery:true,cells:box(0,1,0,19,1,18,B('water')),at:{x:5,z:0}},{name:'boathouse-pier',cells:boathouseDock(),at:{x:0,z:0}},
    {name:'stall-1',cells:stall(0),at:{x:2,z:20}},{name:'stall-2',cells:stall(1),at:{x:9,z:20}},{name:'stall-3',cells:stall(2),at:{x:16,z:20}},
    {name:'lamp',cells:streetLamp(),at:{x:21,z:18}}]});
export const connectedTwinHouses=()=>compose({
  paths:[{x:3,z:6,w:17,d:1}],
  components:[{name:'house-west',cells:starterCottage(),at:{x:0,z:0}},{name:'garden-well',cells:well(),at:{x:9,z:1}},{name:'house-east',cells:starterCottage(),at:{x:16,z:0}}]});
