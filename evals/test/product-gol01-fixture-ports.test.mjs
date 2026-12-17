import test from 'node:test';
import assert from 'node:assert/strict';
import {freeMeshBasePort,canBind,MESH_PORT_OFFSETS,MESH_PORT_START,MESH_PORT_CEILING} from '../stories/product-gol01-fixture.mjs';
test('mesh base port block stays below the Linux ephemeral range',async()=>{
 const base=Number(await freeMeshBasePort());
 assert.ok(base+Math.max(...MESH_PORT_OFFSETS)<MESH_PORT_CEILING);
 for(const o of MESH_PORT_OFFSETS)assert.equal(await canBind(base+o),true);
});
test('occupied port in a candidate block moves selection to another block',async()=>{
 const probed=[];
 const base=await freeMeshBasePort({bind:async port=>{
  probed.push(port);
  return port!==MESH_PORT_START+200;
 }});
 assert.notEqual(base,String(MESH_PORT_START));
 assert.ok(probed.includes(MESH_PORT_START+200));
 for(const offset of MESH_PORT_OFFSETS)assert.ok(probed.includes(Number(base)+offset));
});
test('fails clearly when nothing is bindable',async()=>{
 await assert.rejects(freeMeshBasePort({bind:async()=>false}),/no free contiguous mesh port block/);
});
