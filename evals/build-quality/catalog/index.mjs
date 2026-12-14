// Expanded Build & Composition Benchmark Library. Each entry carries structured metadata
// plus a deterministic reference blueprint (`build()`), so the deterministic hard checks in
// ../checks.mjs can be exercised offline (no world, no network). See ../README.md.
import {axes,components,key} from '../scan.mjs';
import {checkCapture} from '../checks.mjs';
import {PATH,PLAZA} from './compose.mjs';
import {dimsOf,extent,rectOf,normalize} from './voxel.mjs';
import * as S from './small.mjs';
import * as BD from './buildings.mjs';
import * as C from './compositions.mjs';
import {SPECS} from './specs.mjs';

const BUILDERS={
  'park-bench':S.parkBench,'street-lamp':S.streetLamp,'well':S.well,'campfire-seating':S.campfireSeating,'gazebo-mini':S.gazeboMini,'oak-tree-custom':S.oakTreeCustom,
  'stone-fountain':S.stoneFountain,'christmas-tree':S.christmasTree,'stone-archway':S.stoneArchway,'windmill-tower':S.windmillTower,'clock-tower':S.clockTower,'pixel-statue-creeper':S.pixelStatueCreeper,
  'starter-cottage':BD.starterCottage,'furnished-cabin':BD.furnishedCabin,'blacksmith-forge':BD.blacksmithForge,'greenhouse':BD.greenhouse,'boathouse-dock':BD.boathouseDock,'watchtower':BD.watchtower,
  'barn-and-silo':BD.barnAndSilo,'library-hall':BD.libraryHall,'two-story-villa':BD.twoStoryVilla,'suspension-bridge':BD.suspensionBridge,'amphitheater':BD.amphitheater,'lighthouse':BD.lighthouse,
  'town-square':C.townSquare,'large-park':C.largePark,'mountain-retreat-center':C.mountainRetreatCenter,'homestead-farmstead':C.homesteadFarmstead,'harbor-market':C.harborMarket,'connected-twin-houses':C.connectedTwinHouses,
  'unicorn-sculpture':S.unicornSculpture,
  'lantern-gazebo':S.lanternGazebo,
  'stone-arch-bridge':S.stoneArchBridge,
  'medieval-windmill':S.medievalWindmill,
  'striped-market-stall':S.stripedMarketStall,
  'tent-campsite':S.tentCampsite,
  'koi-pond':S.koiPond,
  'wishing-well':S.wishingWell,
  'pixel-cat':S.pixelCat,
  'garden-pergola':S.gardenPergola,
  'two-story-tavern':BD.twoStoryTavern,
  'glass-conservatory':BD.glassConservatory,
  'spiral-watchtower':BD.spiralWatchtower,
  'red-barn-pen':BD.redBarnPen,
  'reading-library':BD.readingLibrary,
  'station-platform':BD.stationPlatform,
  'beacon-lighthouse':BD.beaconLighthouse,
  'oak-treehouse':BD.oakTreehouse,
  'lakeside-village':C.lakesideVillage,
  'cliffside-lookout':C.cliffsideLookout,
  'castle-keep':C.castleKeep};
export const TIERS=Object.freeze({1:'Small individual objects',2:'Sculptures & landmarks',3:'Medium buildings',4:'Large buildings & venues',5:'Multi-object compositions'});
export const SIZE_CLASS_BY_TIER=Object.freeze({1:'small',2:'small',3:'medium',4:'large',5:'composition'});

const cache=new Map();
function realise(id) {
  if(!cache.has(id)){
    const r=BUILDERS[id]();
    const cells=normalize(Array.isArray(r)?r:r.cells);
    cache.set(id,{cells:cells.slice().sort((a,b)=>a.y-b.y||a.z-b.z||a.x-b.x),placed:Array.isArray(r)?null:r.placed,plaza:Array.isArray(r)?null:r.plaza,paths:Array.isArray(r)?null:r.paths});
  }
  return cache.get(id);
}
function deepFreeze(value) {
  if(value&&typeof value==='object'&&!Object.isFrozen(value)){
    for(const child of Object.values(value))deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}
export const gradedLots=entry=>entry.components.filter(p=>!p.scenery).slice(0,3);
function makeEntry(spec) {
  const entry={...spec,sizeClass:SIZE_CLASS_BY_TIER[spec.tier]};
  Object.defineProperty(entry,'build',{enumerable:false,value:()=>realise(spec.id).cells.map(c=>({...c}))});
  if(spec.tier===5){
    const r=realise(spec.id);
    entry.components=r.placed.map(p=>({name:p.name,scenery:p.scenery===true,footprint:p.footprint}));
    entry.connectors={paths:r.paths,plaza:r.plaza};
  }
  return deepFreeze(entry);
}
export const CATALOG=Object.freeze(SPECS.map(makeEntry));
export const getEntry=id=>{const e=CATALOG.find(c=>c.id===id);if(!e)throw new RangeError(`unknown build-quality catalog id: ${id}`);return e;};
export const selectEntries=({case:id,tier}={})=>{
  if(id!==undefined&&tier!==undefined)throw new RangeError('choose case or tier, not both');
  if(id!==undefined)return [getEntry(id)];
  if(tier!==undefined){const t=Number(tier);if(!Number.isInteger(t)||t<1||t>5)throw new RangeError(`tier must be 1..5, got ${tier}`);return CATALOG.filter(e=>e.tier===t);}
  return [...CATALOG];
};
// Prompt-set case for validateCase()/checkCapture(): budget = expectedBounds.max, rules from hardChecks.
export function caseSpec(entry) {
  const h=entry.hardChecks,rules=[];
  if(h.entrance)rules.push({type:'entrance'});
  if(h.symmetric)rules.push({type:`symmetric:${h.symmetric.axis}`,threshold:h.symmetric.threshold});
  // A single mc.heard message is capped at 256 characters. Grade three named
  // lots and disclose their coordinates in the actual delivered request.
  const request=entry.tier===5?`Build ${entry.name}. Lots x,z,w,d: `+
    gradedLots(entry).map(p=>`${p.name}=(${p.footprint.x},${p.footprint.z},${p.footprint.w},${p.footprint.d})`).join(';')+
    '. Join all by face-connected ground gray_carpet.':entry.prompt;
  return {id:entry.id,request,category:entry.tier<=2?'objects':entry.tier<=4?'buildings':'open-ended',
    label:entry.tier===5?null:entry.name,synonyms:entry.tier===5?[]:(entry.synonyms??[]),
    budget:{dimensions:{...entry.expectedBounds.max},cells:Math.min(4096,h.maxCells)},rules};
}
// Score the observed build against the catalog, using the capture's own confirmed target.
const routeMaterials=new Set([PATH,PLAZA,'minecraft:dirt_path']);
export function checkCatalogCapture(capture,entry) {
  const result=checkCapture(capture,caseSpec(entry));
  const {cells,metrics}=result,{hardChecks:h,expectedBounds:{min}}=entry;
  const checks={...result.checks,
    minBounds:axes.every(a=>metrics.dimensions[a]>=min[a]),
    minCells:cells.length>=h.minCells,
    maxFill:metrics.fillRatio<=h.maxFill,
    minSilhouette:metrics.silhouetteComplexity>=h.minSilhouette,
    minMaterials:new Set(cells.map(c=>c.block)).size>=h.minMaterials};
  if(entry.sizeClass==='composition') {
    const route=cells.filter(c=>c.y===capture.groundY+1&&routeMaterials.has(c.block));
    // Catalog composition footprints are relative to the capture region. Count
    // real ground-layer parts reached by the route, never empty declarations.
    const reached=gradedLots(entry).filter(({footprint:f})=>{
      const part=cells.filter(c=>!routeMaterials.has(c.block)&&
        c.x>=capture.region.min.x+f.x&&c.x<capture.region.min.x+f.x+f.w&&
        c.z>=capture.region.min.z+f.z&&c.z<capture.region.min.z+f.z+f.d);
      const x0=capture.region.min.x+f.x,z0=capture.region.min.z+f.z;
      return part.length>=8&&route.some(c=>{
        const dx=Math.max(x0-c.x,0,c.x-(x0+f.w-1));
        const dz=Math.max(z0-c.z,0,c.z-(z0+f.d-1));
        return dx+dz<=1;
      });
    });
    checks.connectedRoute=route.length>=2&&components(route).length===1&&reached.length>=3;
  }
  return {...result,checks,pass:Object.values(checks).every(Boolean)};
}
// Complete before/after capture input in the exact shape checkCapture() consumes.
export function referenceCapture(entry) {
  const cells=entry.build(),max=entry.expectedBounds.max;
  const region={min:{x:0,y:1,z:0},max:{x:max.x-1,y:max.y,z:max.z-1}};
  const audit={min:{x:-1,y:0,z:-1},max:{x:max.x,y:max.y+1,z:max.z}};
  const total=(audit.max.x-audit.min.x+1)*(audit.max.y-audit.min.y+1)*(audit.max.z-audit.min.z+1);
  const ground=[];for(let x=-1;x<=max.x;x++)for(let z=-1;z<=max.z;z++)ground.push({x,y:0,z,block:'minecraft:grass_block'});
  const snap=blocks=>({bounds:audit,encoding:'sparse-air',defaultBlock:'minecraft:air',capturedCells:total,blocks});
  const after=[...new Map([...ground,...cells].map(c=>[key(c),c])).values()];
  const changed=cells.map(c=>({pos:{x:c.x,y:c.y,z:c.z},from:'minecraft:air',to:c.block}));
  return {id:`catalog-${entry.id}`,caseId:entry.id,region,groundY:0,before:snap(ground),after:snap(after),expected:cells,completion:'done',
    receipts:[{id:`catalog-${entry.id}`,result:{status:'done',code:'catalog-reference',evidence:{changed}}}]};
}
export {dimsOf,extent,rectOf};