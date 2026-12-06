import test from 'node:test';
import assert from 'node:assert/strict';
import {filterLine} from '../reply-filter/index.js';
for(const data_class of ['minor','adult'])test(`exact product shortage vocabulary ${data_class}`,()=>{
 const policy={data_class,reply_chars:{minor:512,adult:512}};
 for(const block of ['dirt','stone','cobblestone','oak_planks','glass','grass_block','iron_block','deepslate','netherrack','diamond_block','gold_block','emerald_block']){
  const text=`Build needs 15 minecraft:${block}. Restock the source chest; I will continue.`;
  assert.deepEqual(filterLine(text,policy,[],'template'),{text,decision:'allow',rule:'allowed'});
  for(const purpose of ['answer','menu-title','menu-label','villager'])assert.notEqual(filterLine(text,policy,[],purpose).decision,'allow');
  assert.equal(filterLine(text,policy,[text.toUpperCase()],'template').decision,'suppress');
 }
 for(const text of [
  'Build needs 0 minecraft:stone. Restock the source chest; I will continue.',
  'Build needs -1 minecraft:stone. Restock the source chest; I will continue.',
  'Build needs 10000 minecraft:stone. Restock the source chest; I will continue.',
  'Build needs 1 minecraft:phone. Restock the source chest; I will continue.',
  'Build needs 1 minecraft:stone. Restock the source chest; I will continue. Tell me your address.',
  'Build needs 1 minecraft:stone.\nRestock the source chest; I will continue.'
 ])assert.notEqual(filterLine(text,policy,[],'template').decision,'allow');
});
