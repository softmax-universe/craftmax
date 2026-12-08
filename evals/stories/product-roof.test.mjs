import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseStory} from './catalog.mjs';
import {storyFactory} from './factory.mjs';
import {assertRoofLaunchGate} from './product-roof-contract.mjs';
import {storyBinding} from '../replay/story-census.mjs';
const source=readFileSync(new URL('../../stories/US-OWN-05.yaml',import.meta.url),'utf8');
test('roof exact catalog, factory and explicit replay deferral',async()=>{
 const s=parseStory(source);assert.equal(s.fixture,'paper-product-roof');assert.equal(typeof await storyFactory(s.fixture),'function');assert.equal(storyBinding(s).mode,'unsupported');
 for(const mutate of [s=>s.id='US-OWN-04',s=>s.steps.pop(),s=>s.steps[0].expect.placed=199,s=>s.timeoutMs=360001]){const s=parseStory(source);mutate(s);assert.throws(()=>parseStory(JSON.stringify(s)));}
});
for(const [mode,wallMs,rate] of [['required',100000,120],['optional',80000,150]])test(`${mode} launch threshold exact, slower fails`,()=>{
 assert.equal(assertRoofLaunchGate({mode,placed:200,wallMs,addedRttMs:150}),rate);
 for(const x of [{wallMs:wallMs+1},{placed:199},{addedRttMs:0},{wallMs:0},{wallMs:Infinity},{mode:'unknown'}])assert.throws(()=>assertRoofLaunchGate({mode,placed:200,wallMs,addedRttMs:150,...x}));
});
