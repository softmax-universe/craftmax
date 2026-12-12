import {writeFileSync} from 'node:fs';
// Regenerates specs.mjs from the blueprints (hard-check thresholds are derived with margin).
// Run only to intentionally change the catalog: node evals/build-quality/catalog/generate-specs.mjs
const root=new URL('./',import.meta.url).href;
const S=await import(root+'small.mjs'),BD=await import(root+'buildings.mjs'),C=await import(root+'compositions.mjs'),V=await import(root+'voxel.mjs');
const {formMetrics,entrance,symmetry}=await import(root+'../rules.mjs');
const fns={...S,...BD,...C};
const T=[
['park-bench','parkBench',1,'Park Bench','Build a wooden park bench with four log legs, a plank seat and a raised backrest.','bench'],
['street-lamp','streetLamp',1,'Street Lamp','Build a street lamp: a stone base, a thin wall-post pole and a glowing glowstone lantern head.','lamp post'],
['well','well',1,'Village Well','Build a village well with a cobblestone ring, water inside, four posts and a small pitched wooden roof.','water well'],
['campfire-seating','campfireSeating',1,'Campfire Seating','Build a campfire in a stone ring with four log benches arranged around it.','campfire'],
['gazebo-mini','gazeboMini',1,'Mini Gazebo','Build a small open gazebo: plank floor, four posts, fenced sides with one gap, and a stepped roof topped by a lantern.','gazebo'],
['oak-tree-custom','oakTreeCustom',1,'Custom Oak Tree','Build a custom oak tree with a thick trunk, root flare and a rounded, tapering leaf canopy.','tree'],
['stone-fountain','stoneFountain',2,'Stone Fountain','Build a round stone-brick fountain with a water basin, a central pedestal and a spout on top.','fountain'],
['christmas-tree','christmasTree',2,'Christmas Tree','Build a Christmas tree: layered spruce tiers, red and yellow ornaments, a glowing star on top and presents at the base.','christmas tree'],
['stone-archway','stoneArchway',2,'Stone Archway','Build a free-standing stone-brick archway with two pillars and a keystone, wide enough to walk through.','arch'],
['windmill-tower','windmillTower',2,'Windmill Tower','Build a windmill: a cobblestone tower with a pitched roof, a door at the front and four sails on the front face.','windmill'],
['clock-tower','clockTower',2,'Clock Tower','Build a tall brick clock tower with stone corner posts, clock faces on the front and back, a door and a spire.','clock tower'],
['pixel-statue-creeper','pixelStatueCreeper',2,'Creeper Pixel Statue','Build a pixel-art statue of a creeper: four stubby feet, a tall body and a square head with a dark face.','creeper'],
['starter-cottage','starterCottage',3,'Starter Cottage','Build a small starter cottage with plank walls, log corner posts, a door, windows and a brick-stair roof.','cottage'],
['furnished-cabin','furnishedCabin',3,'Furnished Cabin','Build a furnished log cabin with a door, windows, a bed, a crafting table, a chest, a table and a glowing light inside.','cabin'],
['blacksmith-forge','blacksmithForge',3,'Blacksmith Forge','Build a blacksmith forge: cobblestone walls, a door, a brick chimney, a furnace with lava, an anvil and a cauldron inside.','forge'],
['greenhouse','greenhouse',3,'Greenhouse','Build a glass greenhouse with a door, a stone-brick footing and two farmland beds growing crops.','greenhouse'],
['boathouse-dock','boathouseDock',3,'Boathouse and Dock','Build a boathouse at the end of a long wooden dock on log pilings, with a lantern at the dock tip.','boathouse'],
['watchtower','watchtower',3,'Watchtower','Build a stone-brick watchtower with a ground door, a window, a crenellated lookout platform and a flag.','watchtower'],
['barn-and-silo','barnAndSilo',4,'Barn and Silo','Build a big red barn with wide front doors and windows, connected to a round iron-and-stone silo with a domed top.','barn'],
['library-hall','libraryHall',4,'Library Hall','Build a grand library hall: wide stone-brick walls with tall windows, a columned portico entrance and bookshelves inside.','library'],
['two-story-villa','twoStoryVilla',4,'Two-Story Villa','Build a white two-story villa with an interior floor and staircase, a front balcony, windows and a dark roof.','villa'],
['suspension-bridge','suspensionBridge',4,'Suspension Bridge','Build a suspension bridge: a plank deck with railings between two stone abutments, two tall stone towers and chain cables.','bridge'],
['amphitheater','amphitheater',4,'Amphitheater','Build a stone amphitheater with a quartz stage, curved tiered seating and a back wall with pillars.','amphitheater'],
['lighthouse','lighthouse',4,'Lighthouse','Build a lighthouse: a tapering striped tower with a ground door, a gallery, a glass lantern room with a light and a red cap.','lighthouse'],
['town-square','townSquare',5,'Town Square','Build a town square: a plaza with a stone fountain in the middle, a clock tower at the north, a cottage to the west and a forge to the east, all joined by paths.','town square'],
['large-park','largePark',5,'Large Park','Build a large park with two oak trees, a gazebo, benches, street lamps and a pond, connected by walking paths.','park'],
['mountain-retreat-center','mountainRetreatCenter',5,'Mountain Retreat Center','Build a mountain retreat center: a snowy mountain backdrop with a cottage, a main lodge and a sun room around a shared plaza.','retreat'],
['homestead-farmstead','homesteadFarmstead',5,'Homestead Farmstead','Build a homestead: a farmhouse, a barn with silo, a well and a crop field linked by dirt-like paths.','farm'],
['harbor-market','harborMarket',5,'Harbor Market','Build a harbor market: a water basin with a boathouse pier, three market stalls on a waterfront plaza and a street lamp.','harbor'],
['connected-twin-houses','connectedTwinHouses',5,'Connected Twin Houses','Build two matching cottages joined by a garden path with a well between them.','twin houses'],
];
const out=[];
for(const [id,fn,tier,name,prompt,syn] of T){
  let r=fns[fn]();const cells=Array.isArray(r)?r:r.cells;const n=V.normalize(cells);const d=V.dimsOf(n),fm=formMetrics(n);
  const ent=entrance(n,0),sx=symmetry(n,'x');
  const mats=[...new Set(n.map(c=>c.block))].sort();
  const sizeClass=['small','small','medium','large','composition'][tier-1];
  const hard={minCells:Math.floor(n.length*0.9/10)*10,maxCells:Math.ceil(n.length*1.15/50)*50,maxFill:Math.min(0.95,Math.ceil((fm.fillRatio+0.05)*100)/100),minSilhouette:Math.floor(fm.silhouetteComplexity*100*0.8)/100,
    entrance:ent&&tier>=3&&tier<5||ent&&tier<3&&['clock-tower','windmill-tower','pixel-statue-creeper'].includes(id),symmetric:sx>=0.95?{axis:'x',threshold:Math.floor(sx*100-3)/100}:null,groundContact:true,minMaterials:Math.min(mats.length,Math.max(2,Math.floor(mats.length*0.7)))};
  out.push({id,name,tier,prompt,synonyms:[syn],expectedBounds:{min:{x:Math.max(1,d.x-2),y:Math.max(1,d.y-2),z:Math.max(1,d.z-2)},max:{x:d.x+1,y:d.y+1,z:d.z+1}},materials:mats,hardChecks:hard});
}
const js=`// Structured metadata for the 30-build library. Dimensions are inclusive voxel counts of the
// reference blueprint (x east, y up, z south); \`expectedBounds.max\` is also the size budget handed to
// checkCapture. Blueprints themselves live in small.mjs / buildings.mjs / compositions.mjs.
export const SPECS=${JSON.stringify(out,null,1).replace(/"(\w+)":/g,'$1:').replace(/"minecraft:/g,'"minecraft:')};\n`;
writeFileSync(new URL('./specs.mjs',import.meta.url),js);
console.log(out.map(o=>`${o.id} ${o.hardChecks.entrance} ${JSON.stringify(o.hardChecks.symmetric)} ${o.expectedBounds.max.x}x${o.expectedBounds.max.y}x${o.expectedBounds.max.z}`).join('\n'));
