import test from 'node:test';
import assert from 'node:assert/strict';
import {productTransferExpectations} from '../stories/product-transfer-contract.mjs';
import {validateStory} from '../stories/catalog.mjs';
import {productTransferSession} from '../stories/product-transfer.mjs';
const make=id=>({id,needs:'paper',fixture:'paper-product-transfer',timeoutMs:180000,steps:Object.entries(productTransferExpectations(id)).map(([view,expect])=>({view,expect}))});
for(const id of ['US-OWN-07','US-OWN-20'])test(`${id} has exact independent transfer contract`,async()=>{
 const s=make(id);assert.equal(validateStory(s),s);
 const bad=structuredClone(s);bad.steps[1].expect.inventoryGain=0;assert.throws(()=>validateStory(bad),/exact/);
 const extra=structuredClone(s);extra.steps[0].expect.waive=true;assert.throws(()=>validateStory(extra),/exact/);
 const session=productTransferSession(s);await session.close();await assert.rejects(session.collect(s.steps[0],{signal:new AbortController().signal}),/closed/);
});
test('unrelated IDs cannot select transfer fixture',()=>{assert.throws(()=>productTransferExpectations('US-OWN-05'),/unsupported/);});
