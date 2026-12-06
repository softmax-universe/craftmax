import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseStory,validateStory} from '../stories/catalog.mjs';
const story=()=>parseStory(readFileSync(new URL('../../stories/US-GOL-03.yaml',import.meta.url),'utf8'));
test('guard binds exact golem story, ordered three views and full visit/privacy/passivity controls',()=>assert.equal(validateStory(story()).id,'US-GOL-03'));
for(const [name,mutate] of [
 ['one visit only',s=>s.steps[0].expect.visits=1],
 ['no positive report',s=>s.steps[0].expect.shown=0],
 ['physical effects',s=>s.steps[0].expect.physicalActions=1],
 ['no visitor privacy',s=>delete s.steps[1].expect.visitorReports],
 ['lost world proof',s=>s.steps.pop()],
 ['wrong ID',s=>s.id='US-GOL-01']
])test(`reject guard ${name}`,()=>{const s=story();mutate(s);assert.throws(()=>validateStory(s));});
