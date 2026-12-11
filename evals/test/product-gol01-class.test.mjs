import assert from 'node:assert/strict';
import test from 'node:test';
import {classifyGol01Owner} from '../stories/product-gol01-fixture.mjs';

test('GOL01 requires acknowledged online owner classification for both classes',async()=>{
 for(const dataClass of ['minor','adult']){
  const calls=[];
  await classifyGol01Owner({async run(command){calls.push(command);return `helper: class ${dataClass}\n`;}},dataClass);
  assert.deepEqual(calls,[`helper class Owner ${dataClass}`]);
 }
});
test('GOL01 refuses offline, wrong-class and invalid classification without masking it',async()=>{
 for(const reply of ['helper: player must be online','helper: class minor','']){
  await assert.rejects(classifyGol01Owner({async run(){return reply;}},'adult'),/classification must be acknowledged/);
 }
 let calls=0;
 await assert.rejects(classifyGol01Owner({async run(){calls++;}},'unknown'));
 assert.equal(calls,0);
});
