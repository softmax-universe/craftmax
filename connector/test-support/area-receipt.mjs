import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Connector } from '../index.mjs';
import { decodeFrame, parseFrame, AREA_RECEIPT_LIMITS } from '../security.mjs';
import { endpoint, until, bodyId } from '../test/endpoint.mjs';
const frame=readFileSync(0), receipt=JSON.parse(frame).result;
assert.throws(()=>parseFrame(frame), /wire (frame|node) limit/);
assert.deepEqual(decodeFrame(frame,false,'mc.fill_area').result,receipt);
assert.throws(()=>decodeFrame(frame,false,'mc.goto'), /wire (frame|node) limit/);
assert.throws(()=>parseFrame(Buffer.from(' '.repeat(AREA_RECEIPT_LIMITS.bytes+1)),false,AREA_RECEIPT_LIMITS),/wire frame limit/);
assert.throws(()=>parseFrame(Buffer.from(JSON.stringify(Array(AREA_RECEIPT_LIMITS.nodes).fill(0))),false,AREA_RECEIPT_LIMITS),/wire node limit/);
test('maximum generated area receipt delivered on real connector socket', async t=>{
 const e=await endpoint(t);
 e.announce=(ws,body)=>{
  const m=JSON.parse(readFileSync(new URL('../../spec/v0.1/examples/valid/event.body.appeared.json',import.meta.url))).message;
  Object.assign(m.params,{body,seq:++ws.seq,at:Date.now()});
  m.params.data.capabilities.ops.push('mc.fill_area');ws.send(JSON.stringify(m));
 };
 e.respond=(ws,m)=>ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:receipt}));
 const c=new Connector({servers:[e.config],random:()=>0}), statuses=[];
 t.after(()=>c.stop());c.on('status',s=>statuses.push(s));c.start();
 await until(()=>c.routes.has(bodyId(1)));
 const r=await c.act('mc.fill_area',bodyId(1),{x:0,y:1,z:0,x2:1999,y2:1,z2:0,block:'minecraft:dirt'});
 assert.equal(r.source,'adapter');assert.deepEqual(r.result,receipt);
 assert.ok(!statuses.some(s=>s.state==='backoff'));assert.equal(e.applications.length,1);
 console.log('receipt delivered',frame.length);
});
