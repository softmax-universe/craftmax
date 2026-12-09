import {test} from 'node:test';
import assert from 'node:assert/strict';
import minecraftData from 'minecraft-data';
import {BUILD_BLOCKS} from '../../minds/core/build-palette.js';
const data=minecraftData('1.21.8');
const inherited=new Set('dirt stone cobblestone oak_planks glass grass_block iron_block deepslate netherrack diamond_block gold_block emerald_block'.split(' '));
test('every newly admitted palette material is a state-free full cube and a stackable block item',()=>{
  let added=0;
  for(const id of BUILD_BLOCKS) {
    const name=id.slice('minecraft:'.length),block=data.blocksByName[name],item=data.itemsByName[name];
    assert.ok(block&&item,id);assert.equal(item.stackSize,64,id);
    assert.equal(block.boundingBox,'block',id);
    if(inherited.has(name))continue; // preserve legacy grass snowy/deepslate axis semantics
    added++;
    assert.deepEqual(block.states,[],`no new orientation/state contract: ${id}`);
  }
  assert.equal(added,99);
});
