import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {VillagerHost} from '../../driver/src/villager-host.mjs';
import {createModelPort,recordedBackend} from '../../minds/model-port/index.js';
import {body,player} from '../villager/mind-fixture.mjs';
import {StoryCapture} from '../replay/story-capture.mjs';
import {observeVillager} from '../replay/villager-capture.mjs';
import {readTape,replayMind} from '../replay/mind.mjs';
const click={method:'villager.clicked',params:{body,seq:1,data:{villager:body,player,click:'click-1',data_class:'minor',quest_state:{state:'state.basket.offered'}}}};
function setup(t,{slow=false,observe,mutate=false}={}) {
 const dir=mkdtempSync(join(tmpdir(),'product-villager-replay-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const file=join(dir,'tape.jsonl');let capture,release,calls=0,sends=0;
 const recorded=createModelPort({backend:recordedBackend({directory:new URL('../villager/mind-recordings/',import.meta.url)})});
 const host=new VillagerHost({context:()=>({custody:'fixture',click:'click-1'}),bindings:{[body]:'villager.mira'},questState:q=>q.state,
  port:{async dispatch(a){calls++;if(slow)await new Promise((resolve,reject)=>{release=error=>error?reject(error):resolve();});return recorded.dispatch(a);}},
  deliver:async a=>{sends++;return {kind:'mc.result',payload:{status:'done',code:'shown'}};},
  observeStep:(...args)=>{observe?.(...args);observeVillager(capture,body)(...args);if(mutate){args[0].kind='session.closed';args[2].actions.length=0;args[2].memory.closed=true;}}});
 capture=new StoryCapture(file,{mind:'demo-villager-product',body,initialMemory:{body,state:host.snapshot()}});
 t.after(()=>{try{host.close();}catch{}capture.finish();});
 return {file,capture,host,release:error=>release(error),counts:()=>({calls,sends})};
}
test('private product host captures actual recorded reply and replays fixed product policy',async t=>{
 const s=setup(t,{mutate:true});s.host.receive(click,'fixture');await s.host.flush();s.host.close();s.capture.finish();
 assert.deepEqual(s.counts(),{calls:1,sends:1});const tape=readTape(s.file);
 assert.deepEqual(tape.steps.map(s=>s.event.payload.kind),['villager.clicked','llm.reply','session.closed']);
 assert.deepEqual(replayMind(tape,{body}),{status:'passed',steps:3});
});
for(const reject of [false,true])test(`product host seals before late model ${reject?'rejection':'success'}`,async t=>{
 const s=setup(t,{slow:true});s.host.receive(click,'fixture');s.host.close();s.capture.finish();const info=s.capture.info();
 s.release(reject?Error('late rejection'):undefined);
 if(reject)await assert.rejects(s.host.flush(),/late rejection/);else await s.host.flush();
 assert.deepEqual(s.capture.info(),info);assert.deepEqual(s.counts(),{calls:1,sends:0});
 assert.deepEqual(replayMind(readTape(s.file),{body}),{status:'passed',steps:2});
});
test('product observer failure fences first dispatch and snapshot',t=>{
 const s=setup(t,{observe:()=>{throw Error('disk failed');}});
 assert.throws(()=>s.host.receive(click,'fixture'),/disk failed/);assert.throws(()=>s.host.snapshot(),/disk failed/);
 assert.deepEqual(s.counts(),{calls:0,sends:0});s.capture.invalidate();
});
test('product deadline tick precedes late recorded reply and replays without delivery',async t=>{
 const s=setup(t,{slow:true});s.host.receive(click,'fixture');
 await new Promise(r=>setTimeout(r,2650));s.release();await s.host.flush();s.host.close();s.capture.finish();
 assert.deepEqual(s.counts(),{calls:1,sends:0});const tape=readTape(s.file);
 assert.deepEqual(tape.steps.map(s=>s.event.payload.kind),['villager.clicked','clock','llm.reply','session.closed']);
 assert.deepEqual(replayMind(tape,{body}),{status:'passed',steps:4});
});
test('product deadline observer failure is latched and owns late model work',async t=>{
 let failed=false;const s=setup(t,{slow:true,observe:e=>{if(e.kind==='clock'){failed=true;throw Error('disk failed');}}});
 s.host.receive(click,'fixture');await new Promise(r=>setTimeout(r,2650));assert.equal(failed,true);
 s.release();await assert.rejects(s.host.flush(),/disk failed/);assert.deepEqual(s.counts(),{calls:1,sends:0});
 s.capture.invalidate();assert.throws(()=>s.host.close(),/disk failed/);
});
