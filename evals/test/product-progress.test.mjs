import test from 'node:test';
import assert from 'node:assert/strict';
import {progressExpectations,validateProgressStory} from '../stories/product-progress-contract.mjs';
const story=()=>({id:'US-OWN-09',needs:'paper',fixture:'paper-product-progress',timeoutMs:180000,steps:Object.entries(structuredClone(progressExpectations)).map(([view,expect])=>({view,expect}))});
for(const cls of ['minor','adult'])test(`progress story exact three-view schema ${cls}`,()=>{const s=story();s.steps[1].expect.data_class=cls;assert.equal(validateProgressStory(s),s);});
for(const [name,change] of Object.entries({missing:s=>s.steps.pop(),wrongCount:s=>s.steps[0].expect.held_real_receipts=1,wrongClass:s=>s.steps[1].expect.data_class='unknown',extra:s=>s.steps[2].expect.fake=true,wrongID:s=>s.id='US-OWN-11',unordered:s=>s.steps.reverse()}))test(`progress rejects ${name}`,()=>{const s=story();change(s);assert.throws(()=>validateProgressStory(s));});
