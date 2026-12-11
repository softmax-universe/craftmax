import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {textTo3D, MODELS} from '../text3d/index.js';

test('recorded GLB feeds the bounded voxel importer without owner data', async()=>{
  const calls=[];
  const glb=await readFile(new URL('../../evals/creative-import/fixtures/painted-cube.glb',import.meta.url));
  const provider={name:'recorded',submit:async x=>{calls.push(x);return {id:String(calls.length)};},
    poll:async id=>({status:'succeeded',output:id==='1'?['https://replicate.delivery/reference.png']:{model_file:'https://replicate.delivery/model.glb'}}),
    download:async()=>glb};
  const result=await textTo3D({prompt:'a small cow',policy:{data_class:'adult',mode:'blocklist-moderation',reply_chars:{adult:200,minor:200}},provider,size:[8,8,8]});
  assert.equal(result.draft,true);
  assert.equal(result.model,MODELS.primary.model);
  assert.equal(calls.length,2);
  assert.equal(result.cost.entries.length,3);
  assert.equal(result.cost.estimatedUsd,0.053);
  assert.ok(result.artifact);
});
