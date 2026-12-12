// Authored recorded examples, not live model output. Geometry is deliberately
// compact enough to inspect every cell on an owned survival Paper fixture.
import {compileDesign} from '../../minds/design/index.js';
const box=(id,min,size,block)=>({id,op:'box',min,size,block:`minecraft:${block}`});
export const CASES=Object.freeze(['cow','castle','tree']);
export const requestFor=id=>`Pip, build me a ${id}`;
export const programs={
 cow:{version:1,parts:[
  ...[[0,0],[0,2],[4,0],[4,2]].map(([x,z],i)=>box(`leg${i}`,[x,0,z],[1,2,1],'black_wool')),
  box('body',[0,2,0],[5,2,3],'white_wool'),box('head',[5,2,0],[2,3,3],'white_wool'),
  box('patch',[2,2,0],[2,2,1],'black_wool'),box('eye',[6,4,0],[1,1,1],'black_wool'),
  box('muzzle',[7,2,0],[1,1,3],'pink_wool')]},
 castle:{version:1,parts:[
  box('back',[0,0,6],[7,3,1],'stone_bricks'),box('left',[0,0,0],[1,3,7],'stone_bricks'),
  box('right',[6,0,0],[1,3,7],'stone_bricks'),box('front-left',[0,0,0],[3,3,1],'stone_bricks'),
  box('front-right',[4,0,0],[3,3,1],'stone_bricks'),box('lintel',[3,2,0],[1,1,1],'stone_bricks'),
  ...[[0,0],[0,5],[5,0],[5,5]].map(([x,z],i)=>box(`tower${i}`,[x,0,z],[2,5,2],'cobblestone'))]},
 tree:{version:1,parts:[box('trunk',[3,0,3],[1,5,1],'oak_planks'),
  box('branch-left',[1,3,3],[3,1,1],'oak_planks'),box('branch-right',[3,4,3],[3,1,1],'oak_planks'),
  box('crown-left',[0,4,2],[3,2,3],'green_wool'),box('crown-right',[4,5,2],[3,2,3],'lime_wool'),
  box('crown-top',[2,5,2],[3,3,3],'green_wool')]}
};
export const artifactFor=id=>compileDesign(programs[id]);
