#!/usr/bin/env node
// Staff-only, destructive disposable-world preset. No model, runtime text or helper authority.
import {pathToFileURL} from 'node:url';
import {Rcon} from '../../driver/src/rcon.mjs';

// Separate physical cast: do not mutate the reviewed knowledge pack/recordings.
export const cast=Object.freeze([
  {name:'Tavi',profession:'weaponsmith',home:'Forge',x:-15,y:78,z:0},
  {name:'Mira',profession:'butcher',home:'Bakery',x:15,y:78,z:0},
  {name:'Ada',profession:'librarian',home:'Library',x:0,y:78,z:15},
  {name:'Cora',profession:'cleric',home:'Apothecary',x:0,y:78,z:-15},
  {name:'Oren',profession:'farmer',home:'Garden',x:-15,y:78,z:-16},
]);
export function villagePlan() {
  const commands=['forceload add -32 -32 32 32','cmvillager clear','cmvillager chat on'];
  const fill=(x,y,z,X,Y,Z,block)=>commands.push(`fill ${x} ${y} ${z} ${X} ${Y} ${Z} ${block}`);
  const block=(x,y,z,b)=>commands.push(`setblock ${x} ${y} ${z} ${b}`);
  // Fixed footprint around spawn. Each fill stays below Minecraft's 32768-cell limit.
  for(let x=-30;x<=30;x+=10) fill(x,78,-30,Math.min(x+9,30),86,30,'air');
  fill(-30,77,-30,30,77,30,'grass_block');
  fill(-29,78,-29,29,78,-29,'oak_fence'); fill(-29,78,29,29,78,29,'oak_fence');
  fill(-29,78,-28,-29,78,28,'oak_fence'); fill(29,78,-28,29,78,28,'oak_fence');
  fill(-2,78,29,2,78,29,'air');
  fill(-26,77,-2,26,77,2,'cobblestone'); fill(-2,77,-26,2,77,28,'cobblestone');
  fill(-7,77,-7,7,77,7,'stone_bricks');
  // Fountain with an enclosed basin; walking paths skirt it.
  fill(-2,78,-2,2,78,2,'stone_bricks'); fill(-1,78,-1,1,78,1,'water');
  fill(0,78,0,0,80,0,'stone_bricks'); block(0,81,0,'water');
  function house(x,z,label,workstation,door) {
    fill(x-4,77,z-4,x+4,77,z+4,'oak_planks');
    fill(x-4,78,z-4,x+4,81,z+4,'oak_planks');
    fill(x-3,78,z-3,x+3,81,z+3,'air');
    for(const dx of [-4,4]) for(const dz of [-4,4]) fill(x+dx,78,z+dz,x+dx,81,z+dz,'oak_log');
    fill(x-5,82,z-5,x+5,82,z+5,'dark_oak_slab');
    for(const dx of [-2,2]) {block(x+dx,80,z-4,'glass_pane');block(x+dx,80,z+4,'glass_pane');}
    const [dx,dz]=door; fill(x+dx,78,z+dz,x+dx,79,z+dz,'air');
    block(x,78,z,workstation);block(x+2,80,z,'lantern[hanging=true]');
    block(x+dx,80,z+dz,`oak_wall_sign[facing=${dx<0?'west':dx>0?'east':dz<0?'north':'south'}]{front_text:{messages:['${JSON.stringify(label)}','""','""','""']}}`);
  }
  house(-21,0,'Forge','smithing_table',[4,0]);
  house(21,0,'Bakery','smoker',[-4,0]);
  house(0,21,'Library','lectern',[0,-4]);
  house(0,-21,'Apothecary','brewing_stand',[0,4]);
  fill(-24,77,-24,-12,77,-14,'farmland[moisture=7]');
  fill(-18,77,-24,-18,77,-14,'water');
  for(let x=-24;x<=-12;x++) if(x!==-18) fill(x,78,-24,x,78,-18,'wheat[age=7]');
  // Farmland is lower than integer standing height: give the farmer a full-block
  // route from the garden spawn to the main path, without flattening the crops.
  fill(-15,77,-16,-15,77,-2,'cobblestone');
  for(const [x,z] of [[-8,-8],[8,-8],[-8,8],[8,8],[-26,-10],[26,10],[-10,26],[10,-26]]) {
    fill(x,78,z,x,80,z,'oak_fence');block(x,81,z,'lantern');
    block(x+1,78,z,'poppy');block(x-1,78,z,'dandelion');
  }
  block(5,78,6,'chest[facing=north]');
  for(const [slot,item,count] of [[0,'bread',32],[1,'oak_planks',64],[2,'torch',32],[3,'iron_ingot',16]])
    commands.push(`item replace block 5 78 6 container.${slot} with minecraft:${item} ${count}`);
  commands.push('setworldspawn 5 78 10','time set day');
  for(const v of cast) commands.push(`cmvillager spawn ${v.name} ${v.x} ${v.y} ${v.z} ${v.profession}`);
  return commands;
}
export async function buildVillage(rcon) {
  const ids=[];
  for(const command of villagePlan()) {
    const response=await rcon.run(command);
    if(/Unknown or incomplete command|Incorrect argument|Expected |invalid fixture|operator only|outside of the world|not loaded/i.test(response))
      throw Error(`Village construction refused: ${command}: ${response}`);
    if(command.startsWith('cmvillager spawn')) {
      const id=response.match(/h_[0-9a-f-]+/)?.[0];
      if(!id) throw Error(`Villager spawn failed: ${response}`);
      ids.push({id,...cast[ids.length]});
    }
  }
  // Read back the actual world, not merely successful command submission.
  const checks=[['5 78 6','chest'],['-21 78 0','smithing_table'],['21 78 0','smoker'],['0 78 21','lectern'],['0 78 -21','brewing_stand']];
  for(const [pos,block] of checks) {
    const response=await rcon.run(`execute if block ${pos} minecraft:${block}`);
    if(!response.includes('Test passed')) throw Error(`Village readback failed at ${pos}`);
  }
  return {origin:{x:0,y:78,z:0},supply:{x:5,y:78,z:6},villagers:ids};
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  if(process.argv.slice(2).join(' ')!=='--disposable') throw Error('Destructive preset: pass --disposable only for an owned reference world');
  if(!['127.0.0.1','localhost','::1'].includes(process.env.MC_HOST??'127.0.0.1')) throw Error('Village builder requires loopback');
  if(!process.env.RCON_PASSWORD || !process.env.RCON_PORT) throw Error('Load demo/server.sh env first');
  const r=await Rcon.connect({host:process.env.MC_HOST??'127.0.0.1',port:Number(process.env.RCON_PORT),password:process.env.RCON_PASSWORD});
  try {console.log(JSON.stringify(await buildVillage(r),null,2));} finally {r.close();}
}
