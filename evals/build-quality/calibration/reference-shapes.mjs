// Hand-designed v3 references. Offline authored geometry, never a world capture.
// Use only canonical render-supported materials; never substitute scan blocks.
export const box=(x,y,z,dx,dy,dz,block='stone')=>Array.from({length:dx*dy*dz},(_,i)=>({
  x:x+i%dx,y:y+Math.floor(i/(dx*dz)),z:z+Math.floor(i/dx)%dz,block:`minecraft:${block}`}));
export const union=(...parts)=>[...new Map(parts.flat().map(c=>[`${c.x},${c.y},${c.z}`,c])).values()];
// Long black-and-white body, four separate hooves, projecting pink muzzle,
// eyes, ears, horns and tail. Colour patches are painted on both flanks.
const body=box(2,4,3,6,3,5,'white_wool').map(c=>({...c,block:
  ((c.x===3||c.x===4)&&c.y>=5 || c.x===6&&c.y===4)?'minecraft:black_wool':c.block}));
export const cow=union(body,
  ...[2,7].flatMap(x=>[3,7].flatMap(z=>[box(x,1,z,1,1,1,'black_wool'),box(x,2,z,1,2,1,'white_wool')])),
  box(8,4,4,2,4,3,'white_wool'),box(10,4,4,1,2,3,'pink_wool'),
  box(9,6,4,1,1,1,'black_wool'),box(9,6,6,1,1,1,'black_wool'),
  box(8,7,3,1,1,1,'black_wool'),box(8,7,7,1,1,1,'black_wool'),
  box(8,8,4,1,1,1,'yellow_wool'),box(8,8,6,1,1,1,'yellow_wool'),
  box(1,4,5,1,2,1,'white_wool'),box(1,3,5,1,1,1,'black_wool'));
const walls=union(box(2,1,2,7,4,1,'oak_planks'),box(2,1,8,7,4,1,'oak_planks'),
  box(2,1,3,1,4,5,'oak_planks'),box(8,1,3,1,4,5,'oak_planks'))
  .filter(c=>!(c.x===5&&c.z===8&&c.y<=2))
  .map(c=>({...c,block:(c.y===3&&(c.x===3||c.x===7)&&(c.z===2||c.z===8))||
    (c.y===3&&(c.x===2||c.x===8)&&c.z===5)?'minecraft:light_blue_wool':
    (c.x===2||c.x===8)&&(c.z===2||c.z===8)?'minecraft:brown_wool':c.block}));
const roof=Array.from({length:4},(_,i)=>box(2+i,5+i,2,7-2*i,1,7,'red_wool'));
export const cottage=union(walls,...roof,box(3,6,3,1,4,1,'bricks'));
// Branches, irregular tiered crown, roots and contrasting fruit.
export const tree=union(box(5,1,5,2,6,2,'brown_wool'),
  box(3,4,5,2,1,1,'brown_wool'),box(7,5,6,2,1,1,'brown_wool'),
  box(4,1,5,1,1,1,'brown_wool'),box(7,1,6,1,1,1,'brown_wool'),
  box(2,5,3,3,2,5,'green_wool'),box(7,6,4,3,2,5,'green_wool'),
  box(3,7,2,6,2,7,'green_wool'),box(4,9,3,4,1,5,'lime_wool'),
  box(3,6,4,1,1,1,'red_wool'),box(8,7,8,1,1,1,'red_wool'),box(6,8,2,1,1,1,'red_wool'));
// v6: warm brick piers framed by pale sandstone plinths, capitals and keystone.
// The fixed renderer averages texture colours: stone/chiseled-stone are nearly
// indistinguishable. Use actual contrasting scan materials, not render overrides.
export const arch=union(box(1,1,4,3,1,3,'sandstone'),box(8,1,4,3,1,3,'sandstone'),
  box(2,2,4,2,3,3,'bricks'),box(8,2,4,2,3,3,'bricks'),
  box(2,5,4,2,1,3,'sandstone'),box(8,5,4,2,1,3,'sandstone'),
  box(3,6,4,2,1,3,'bricks'),box(7,6,4,2,1,3,'bricks'),
  box(4,7,4,4,1,3,'bricks'),box(5,7,4,2,1,3,'sandstone'));
// Inviting upholstered armchair: rounded stepped back, arms, cushion and feet.
export const cozy=union(...[3,7].flatMap(x=>[3,7].map(z=>box(x,1,z,1,1,1,'brown_wool'))),
  box(3,2,3,5,1,5,'red_wool'),box(4,3,4,3,1,3,'orange_wool'),
  box(3,3,3,5,4,1,'red_wool'),box(4,4,4,3,2,1,'orange_wool'),
  box(3,3,4,1,2,4,'red_wool'),box(7,3,4,1,2,4,'red_wool'),box(4,7,3,3,1,1,'red_wool'));
