import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import {freeMeshBasePort,canBind,MESH_PORT_OFFSETS,MESH_PORT_START,MESH_PORT_CEILING} from '../stories/product-gol01-fixture.mjs';
test('mesh base port block stays below the Linux ephemeral range',async()=>{
 const base=Number(await freeMeshBasePort());
 assert.ok(base+Math.max(...MESH_PORT_OFFSETS)<MESH_PORT_CEILING);
 for(const o of MESH_PORT_OFFSETS)assert.equal(await canBind(base+o),true);
});
test('occupied port in a candidate block moves selection to another block',async()=>{
 const srv=net.createServer();
 await new Promise((r,j)=>{srv.once('error',j);srv.listen(MESH_PORT_START+200,'127.0.0.1',r);});
 try{assert.notEqual(await freeMeshBasePort(),String(MESH_PORT_START));}
 finally{await new Promise(r=>srv.close(r));}
});
test('fails clearly when nothing is bindable',async()=>{
 await assert.rejects(freeMeshBasePort({bind:async()=>false}),/no free contiguous mesh port block/);
});
