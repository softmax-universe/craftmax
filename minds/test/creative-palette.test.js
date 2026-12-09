import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {BUILD_PALETTE, BUILD_BLOCKS} from '../core/build-palette.js';
import {buildBlock, expandBuild} from '../core/build-shapes.js';
import {initialMemory, step} from '../core/index.js';
const source={x:-6,y:78,z:7}, origin={x:0,y:78,z:0};
const colours='white orange magenta light_blue yellow lime pink gray light_gray cyan purple blue brown green red black'.split(' ');

test('all 16 colours of three solid families and common planks/stone validate',()=>{
  for(const kind of ['wool','concrete','terracotta']) for(const colour of colours)
    assert.ok(buildBlock(`minecraft:${colour}_${kind}`));
  for(const name of ['spruce_planks','pale_oak_planks','mangrove_planks','warped_planks','stone_bricks','granite','quartz_block','terracotta'])
    assert.ok(buildBlock(`minecraft:${name}`));
  for(const block of BUILD_BLOCKS) {
    assert.ok(buildBlock(block));
    assert.equal(expandBuild({source,shape:'pillar',origin,size:{height:1},block})[0].block,block);
    assert.equal(expandBuild({source,placements:[{...origin,block}]})[0].block,block);
  }
});

test('RGB data is complete, immutable and precisely defines the accepted palette',()=>{
  const data=JSON.parse(readFileSync(new URL('../core/build-palette.json',import.meta.url)));
  assert.equal(data.version,1); assert.equal(data.minecraft,'1.21.8');
  assert.match(data.clientSha1,/^[a-f0-9]{40}$/);
  assert.deepEqual(Object.keys(data.blocks),BUILD_BLOCKS);
  assert.equal(BUILD_BLOCKS.length,new Set(BUILD_BLOCKS).size);
  for(const [block,rgb] of Object.entries(BUILD_PALETTE)) {
    assert.match(block,/^minecraft:[a-z_]+$/);
    assert.equal(rgb.length,3); assert.ok(rgb.every(n=>Number.isInteger(n)&&n>=0&&n<=255));
    assert.throws(()=>{rgb[0]=0;},TypeError);
  }
  assert.throws(()=>{BUILD_PALETTE['minecraft:sand']=[1,2,3];},TypeError);
  assert.ok(BUILD_PALETTE['minecraft:white_wool'][0]>BUILD_PALETTE['minecraft:black_wool'][0]);
});

test('unsupported, oriented, gravity, tile and state-bearing inputs fail before effects',()=>{
  for(const block of [null,{},'toString','minecraft:oak_log','minecraft:stripped_oak_log','minecraft:oak_wood',
    'minecraft:basalt','minecraft:quartz_pillar','minecraft:oak_slab','minecraft:stone_stairs',
    'minecraft:chest','minecraft:red_concrete_powder','minecraft:sand','minecraft:oak_leaves',
    'minecraft:red_wool[waterlogged=true]','red_wool','minecraft:unknown']) {
    assert.equal(buildBlock(block),false,JSON.stringify(block));
    assert.throws(()=>expandBuild({source,placements:[{...origin,block}]}),TypeError);
    const out=step({kind:'job.start',body:'pip',payload:{id:'bad',kind:'build',params:{source,placements:[{...origin,block}]}}},initialMemory('pip'));
    assert.equal(out.actions.some(a=>['mc.take','mc.place','mc.goto'].includes(a.kind)),false);
  }
});
