import test from 'node:test';
import assert from 'node:assert/strict';
import {fixtureStep} from '../stories/product-fixture-control.mjs';
import {productFixture} from '../stories/product-fixture.mjs';
const turn=()=>new Promise(resolve=>setImmediate(resolve));
test('aborted fixture rejects before acquiring any Paper resources',async()=>{
 const c=new AbortController(),reason=Error('before acquisition');c.abort(reason);
 await assert.rejects(productFixture({after(){throw Error('cleanup registration implies setup began');}},{signal:c.signal}),e=>e===reason);
});
test('pending acquisition abort rejects promptly and disposes a late resource without continuing',async()=>{
 const c=new AbortController(),reason=Error('during acquisition');let resolve,closed=0,started=0;
 const pending=new Promise(r=>{resolve=r;});
 const run=(async()=>{await fixtureStep(c.signal,()=>pending,r=>r.close());started++;})();
 const rejected=assert.rejects(run,e=>e===reason);c.abort(reason);await rejected;
 assert.equal(started,0);resolve({close(){closed++;}});await turn();
 assert.equal(closed,1);assert.equal(started,0);
});
test('abort during setup closes acquired resources and fences late host creation',async()=>{
 const c=new AbortController(),reason=Error('during setup');let finish,closed=0,hosts=0;
 const resource=await fixtureStep(c.signal,()=>Promise.resolve({close(){closed++;}}));
 c.signal.addEventListener('abort',()=>resource.close(),{once:true});
 const run=(async()=>{await fixtureStep(c.signal,()=>new Promise(r=>{finish=r;}));c.signal.throwIfAborted();hosts++;})();
 const rejected=assert.rejects(run,e=>e===reason);c.abort(reason);await rejected;
 finish();await turn();assert.equal(closed,1);assert.equal(hosts,0);
});
test('normal fixture steps preserve results and acquisition failures',async()=>{
 const c=new AbortController();assert.equal(await fixtureStep(c.signal,()=>Promise.resolve(4)),4);
 const reason=Error('acquisition failed');await assert.rejects(fixtureStep(c.signal,()=>Promise.reject(reason)),e=>e===reason);
});
test('ownership is registered before acquisition handoff and abort fences next step',async()=>{
 const c=new AbortController(),reason=Error('handoff abort');let owned,closed=0,next=0;
 c.signal.addEventListener('abort',()=>owned?.close(),{once:true});
 const acquired=fixtureStep(c.signal,()=>Promise.resolve({close(){closed++;}}),r=>r.close(),r=>{
  owned=r;queueMicrotask(()=>c.abort(reason));
 });
 await acquired;
 await assert.rejects(fixtureStep(c.signal,()=>{next++;return Promise.resolve();}),e=>e===reason);
 assert.equal(closed,1);assert.equal(next,0);
});
