import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {recordedReply,dispatchDeadline} from '../runtime/product/recorded.mjs';
async function fixture(t,handler){const s=createServer(handler);await new Promise(r=>s.listen(0,'127.0.0.1',r));t.after(()=>{s.closeAllConnections();s.close();});return `http://127.0.0.1:${s.address().port}`;}
test('recorded response streams fail at byte bound without waiting for EOF',async t=>{const url=await fixture(t,(_q,r)=>{r.writeHead(200);r.write('x'.repeat(65537));});await assert.rejects(recordedReply(url,'unit-only',{}, {timeoutMs:2000}),/recorded reply bound/);});
test('recorded response has deadline even after headers',async t=>{const url=await fixture(t,(_q,r)=>{r.writeHead(200);r.write('{');});await assert.rejects(recordedReply(url,'unit-only',{}, {timeoutMs:100}));});
test('recorded complete reply is strict UTF8 JSON',async t=>{const url=await fixture(t,(_q,r)=>r.end('{"id":"fixed"}'));assert.deepEqual(await recordedReply(url,'unit-only',{}),{id:'fixed'});});
test('deadline advances per action, but never beyond initial grant',()=>{const limits={grantUs:60000000,actionDeadlineUs:2000000};assert.equal(dispatchDeadline(10000000,1000000,limits),12000000);assert.equal(dispatchDeadline(60500000,1000000,limits),61000000);});
