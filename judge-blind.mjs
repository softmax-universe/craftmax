import assert from 'node:assert/strict';
import {forestryTree} from './minds/core/index.js';
const claim={min:{x:-10,y:0,z:-10},max:{x:10,y:20,z:10}},base={x:0,y:1,z:0};
function scene(species='oak',wide=false){const b=[];for(let x=-2;x<=3;x++)for(let z=-2;z<=3;z++)for(let y=0;y<=9;y++){let block=y===0?'dirt':'air';if(x>=0&&x<(wide?2:1)&&z>=0&&z<(wide?2:1)&&y>=1&&y<=7)block=species+'_log';if(y===7&&((x===-1&&z>=0&&z<(wide?2:1))||(wide&&x===2&&z>=0&&z<2)))block=species+'_leaves';b.push({pos:{x,y,z},block:'minecraft:'+block});}return b;}
let checks=0;function check(v){assert.ok(v);checks++;}
for(const [s,w] of [['oak',false],['spruce',true],['jungle',true],['dark_oak',true]]){const t=forestryTree(scene(s,w),base,claim);check(t);check(t.logs.length===(w?28:7));check(t.sapling==='minecraft:'+s+'_sapling');}
for(const marker of ['oak_planks','oak_slab','stone_stairs','oak_door','torch','glass','oak_trapdoor']){const b=scene();b.find(c=>c.pos.x===1&&c.pos.y===3&&c.pos.z===0).block='minecraft:'+marker;check(!forestryTree(b,base,claim));}
for(const soil of ['stone','oak_planks']){const b=scene();b.find(c=>c.pos.x===0&&c.pos.y===0&&c.pos.z===0).block='minecraft:'+soil;check(!forestryTree(b,base,claim));}
check(!forestryTree(scene().filter(c=>c.block!=='minecraft:oak_leaves'),base,claim));
check(!forestryTree(scene().filter(c=>!(c.pos.x===1&&c.pos.y===3&&c.pos.z===0)),base,claim));
check(!forestryTree(scene(),base,{min:{x:0,y:0,z:0},max:{x:0,y:4,z:0}}));
console.log('BLIND BLACK-BOX PASS '+checks+' assertions; classifier only, not recovery proof.');
