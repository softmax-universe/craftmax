import test from 'node:test';
import assert from 'node:assert/strict';
import {productFollowExpectations} from '../stories/product-follow-contract.mjs';
import {validateStory} from '../stories/catalog.mjs';
import {productFollowSession} from '../stories/product-follow.mjs';
const make=()=>({id:'US-OWN-14',needs:'paper',fixture:'paper-product-follow',timeoutMs:180000,steps:Object.entries(productFollowExpectations('US-OWN-14')).map(([view,expect])=>({view,expect}))});
test('follow story requires three exact independent views',()=>{
 assert.deepEqual(validateStory(make()),make());
 for(const mutate of [s=>s.steps.reverse(),s=>s.steps.pop(),s=>s.steps[0].expect.followRenewals=false,s=>s.steps[1].expect.walked100=false,s=>s.steps[2].expect.worldUnchanged=false,s=>s.timeoutMs=180001]){const s=make();mutate(s);assert.throws(()=>validateStory(s));}
 assert.throws(()=>productFollowExpectations('US-OWN-07'),/unsupported/);
});
for(const dataClass of ['minor','adult'])test(`follow ${dataClass} collector is lazy and closes without sockets`,async()=>{
 const s=productFollowSession(make(),{dataClass});await s.close();await assert.rejects(s.collect(make().steps[0],{signal:new AbortController().signal}),/closed/);
});
