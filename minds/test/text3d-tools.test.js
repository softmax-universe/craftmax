import test from 'node:test';
import assert from 'node:assert/strict';
import {runDesignTool,DESIGN_TOOLS} from '../text3d/tools.js';
test('model choice dispatches a draft; tool arguments cannot inject trusted policy',async()=>{
  assert.deepEqual(DESIGN_TOOLS.map(t=>t.name),['design_dsl','text_to_3d']);
  const result=await runDesignTool('design_dsl',{program:{version:1,parts:[{id:'body',op:'box',min:[0,0,0],size:[1,1,1],block:'minecraft:stone'}]}},{});
  assert.equal(result.draft,true);
  assert.equal(result.artifact.cells.length,1);
  await assert.rejects(runDesignTool('text_to_3d',{prompt:'a cow',policy:{}},{}),/unknown/);
  await assert.rejects(runDesignTool('unknown',{},{}),/unknown/);
});
