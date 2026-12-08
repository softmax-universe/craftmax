// Synthetic owner hosts/transports, not Paper or world-replay evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {OwnerJobsHost} from '../../driver/src/owner-jobs-host.mjs';
import {AliasStore} from '../../driver/src/alias-store.mjs';
import {OwnerStorageTimeline,ownerStorageTransition} from '../../driver/src/owner-storage-transition.mjs';
import {ownerRepliesCapture} from '../replay/owner-replies-capture.mjs';
import {readTape,replayMind} from '../replay/mind.mjs';
import {storyBinding} from '../replay/story-census.mjs';
const body='h_storage',claim={min:{x:-8,y:60,z:-8},max:{x:7,y:100,z:7}};
const ray={x:3,y:78,z:0,block:'minecraft:chest'};
const tick=()=>new Promise(r=>setImmediate(r));
function fixture(t,observe){
 const root=fs.mkdtempSync(join(tmpdir(),'storage-replay-'));t.after(()=>{fs.rmSync(root,{recursive:true,force:true});fs.rmSync(`${root}-aliases`,{recursive:true,force:true});});
 const c={custody:'one',owner:'p_owner',name:'[AI] Pip',ops:['mc.query','mc.goto','mc.view_container','mc.take','mc.store','mc.reply','mc.stop'],policy:{data_class:'minor',owner_online:true,reply_allowed:true}};
 const sent=[],file=join(root,'private.jsonl'),capture=ownerRepliesCapture(file,'product-owner-storage');let seq=0;
 const timeline=new OwnerStorageTimeline(body,observe??capture.observeTransition);
 const options={root,body,claim,mode:'storage',context:()=>c,storageTimeline:timeline,deliver:async a=>{sent.push(a);return result(a);}};
 return {root,c,sent,file,capture,timeline,options,heard(h,text="that's my storage chest",looking_at=ray){h.receive({method:'mc.heard',params:{body,seq:++seq,data:{player:c.owner,data_class:c.policy.data_class,text:`Pip, ${text}`,looking_at}}},c.custody);}};
}
function result(a){return {kind:'mc.result',body,correlation_id:a.correlation_id,payload:{status:'done',code:a.kind==='mc.reply'?'shown':'ok',evidence:a.kind==='mc.reply'?{shown:a.payload.text}:{}}};}
test('storage capture refuses caller-supplied timeline implementations',t=>{
 const f=fixture(t);
 assert.throws(()=>new OwnerJobsHost({...f.options,storageTimeline:{advance(){return {actions:[]};}}}),/invalid storage timeline/);
 class Replacement extends OwnerStorageTimeline {}
 assert.throws(()=>new OwnerJobsHost({...f.options,storageTimeline:new Replacement(body)}),/invalid storage timeline/);
 assert.throws(()=>new OwnerJobsHost({...f.options,storageTimeline:{__proto__:OwnerStorageTimeline.prototype,advance(){return {actions:[]};}}}),/invalid storage timeline/);
});
test('a retained genuine timeline cannot synthesize host inputs or mutate private authority',async t=>{
 const f=fixture(t),h=new OwnerJobsHost(f.options);f.heard(h);await h.flush();
 assert.equal(f.timeline.advance,undefined);
 assert.throws(()=>f.timeline.claimWriter(),/already claimed/);
 assert.throws(()=>Object.defineProperty(f.timeline,'snapshot',{value:()=>({})}),TypeError);
 const escaped=f.timeline.snapshot();escaped.aliases.places.storage={x:1000,y:78,z:0};escaped.authority.claim.max.x=1001;
 f.heard(h,'put it in storage',{x:0,y:78,z:0,block:'minecraft:chest'});await h.flush();
 assert.deepEqual(f.timeline.snapshot().aliases.places.storage,{x:3,y:78,z:0});
 assert.equal(f.timeline.snapshot().authority.claim.max.x,claim.max.x);
 h.close();f.capture.finish();assert.equal(readTape(f.file).steps.find(s=>s.event.payload.event?.kind==='job.start').event.payload.event.payload.params.to.x,3);
});
test('a preclaimed writer is detached and cannot be passed to a host',t=>{
 const f=fixture(t),timeline=new OwnerStorageTimeline(body),write=timeline.claimWriter();
 const out=write('storage.open',{context:{owner:f.c.owner,claim},aliases:{places:{}}});out.memory.authority.claim.max.x=1001;
 assert.equal(timeline.snapshot().authority.claim.max.x,claim.max.x);
 assert.throws(()=>new OwnerJobsHost({...f.options,storageTimeline:timeline}),/already claimed/);
});
test('OWN22 fixed product-storage binding preserves OWN11 sibling binding',()=>{
 assert.equal(storyBinding({id:'US-OWN-22',fixture:'paper-product-instruction'}).mind,'product-owner-storage');
 assert.equal(storyBinding({id:'US-OWN-11',fixture:'paper-product-instruction'}).mind,'product-owner-wall');
});
test('actual aliases, owner IDs, nested direct start/state/receipts and clean restart share one offline tape',async t=>{
 const f=fixture(t),h=new OwnerJobsHost(f.options);f.heard(h);await h.flush();h.close();
 f.c.custody='two';const reopened=new OwnerJobsHost(f.options);
 reopened.receive({method:'mc.state',params:{body,data:{pos:{x:0,y:78,z:0},owner:{online:true}}}},f.c.custody);
 f.heard(reopened,'put it in storage',{x:0,y:78,z:0,block:'minecraft:chest'});await reopened.flush();reopened.close();f.capture.finish();
 const tape=readTape(f.file);assert.equal(fs.statSync(f.file).mode&0o777,0o600);
 assert.equal(tape.header.mind,'product-owner-storage');assert.equal(tape.steps.filter(s=>s.event.kind==='storage.open').length,2);
 const opens=tape.steps.filter(s=>s.event.kind==='storage.open');assert.deepEqual(opens[1].event.payload.aliases,{places:{storage:{x:3,y:78,z:0}}});
 assert(tape.steps.some(s=>s.event.payload.event?.kind==='job.start'));assert(tape.steps.some(s=>s.event.payload.event?.kind==='mc.result'));
 assert(tape.steps.some(s=>s.event.payload.event?.kind==='mc.state'));
 assert.deepEqual(replayMind(tape,{body}),{status:'passed',steps:tape.steps.length});
 for(const field of ['actions','memory'])assert.deepEqual(replayMind(tape,{body,step(e,m){const o=ownerStorageTransition(e,m);if(field==='actions')o.actions.push({kind:'mutant'});else o.memory.session++;return o;}}),{status:'diverged',step:1,field});
 const r=spawnSync('/bin/sh',['-c',f.capture.info().command],{cwd:'/',encoding:'utf8',env:{...process.env,NODE_OPTIONS:`--require=${new URL('../../minds/test-support/no-network.cjs',import.meta.url).pathname}`}});assert.equal(r.status,0,r.stderr);
});
test('restore compares actual disk aliases against prior persisted memory, not a reset',async t=>{
 const f=fixture(t),h=new OwnerJobsHost(f.options);f.heard(h);await h.flush();h.close();
 new AliasStore(f.root,f.c.owner,body).rememberInstruction('storage',{x:4,y:78,z:0});
 assert.throws(()=>new OwnerJobsHost(f.options),/restored aliases differ/);
});
test('detached observer cannot alter alias persistence, IDs, reply or state',async t=>{
 const f=fixture(t,(e,b,o)=>{e.body='other';b.body='other';o.actions.length=0;o.memory.state.status='mutated';}),h=new OwnerJobsHost(f.options);
 f.heard(h);await h.flush();assert.equal(f.sent[0].kind,'mc.reply');assert.equal(h.snapshot().status,'remembered');assert.deepEqual(new AliasStore(f.root,f.c.owner,body).snapshot().places.storage,{x:3,y:78,z:0});h.close();
});
for(const mode of ['throw','async-resolve','async-reject','receive','snapshot','close','flush'])test(`pre-effect ${mode} observer fences persistence and dispatch`,async t=>{
 let h,settle;const f=fixture(t,(e)=>{if(e.kind!=='storage.owner')return;if(mode==='throw')throw Error('disk full');if(mode.startsWith('async'))return new Promise((res,rej)=>{settle=()=>mode==='async-reject'?rej(Error('late')):res();});try{if(mode==='receive')h.receive({method:'mc.state',params:{body,data:{}}},'one');else if(mode==='close')h.close();else if(mode==='flush')h.flush();else h.snapshot();}catch{}});
 h=new OwnerJobsHost(f.options);f.heard(h);await assert.rejects(h.flush(),/disk full|synchronous|reentrant/);settle?.();await tick();
 assert.equal(f.sent.length,0);assert.deepEqual(Object.keys(new AliasStore(f.root,f.c.owner,body).snapshot().places),[]);
});
for(const rejection of [false,true])test(`late alias acknowledgement ${rejection?'rejection':'success'} cannot touch sealed tape`,async t=>{
 const f=fixture(t);let settle;f.options.deliver=a=>new Promise((res,rej)=>{settle=()=>rejection?rej(Error('late')):res(result(a));});
 const h=new OwnerJobsHost(f.options);f.heard(h);await tick();h.close();f.capture.finish();const before=f.capture.info();settle();await h.flush().catch(()=>{});assert.deepEqual(f.capture.info(),before);
});
for(const rejection of [false,true])test(`late direct ${rejection?'rejection':'success'} receipt is fenced`,async t=>{
 const f=fixture(t),h=new OwnerJobsHost(f.options);f.heard(h);await h.flush();let settle;
 f.options.deliver=a=>new Promise((res,rej)=>{settle=()=>rejection?rej(Error('late')):res(result(a));});h.close();const next=new OwnerJobsHost(f.options);
 f.heard(next,'put it in storage',{x:0,y:78,z:0,block:'minecraft:chest'});await tick();next.close();f.capture.finish();const before=f.capture.info();settle();await next.flush().catch(()=>{});assert.deepEqual(f.capture.info(),before);
});
test('receive observer failure is safely latched and no subsequent input dispatches',async t=>{
 const f=fixture(t,e=>{if(e.kind==='storage.direct')throw Error('receive disk full');}),h=new OwnerJobsHost(f.options);
 assert.doesNotThrow(()=>h.receive({method:'mc.state',params:{body,data:{}}},'one'));assert.throws(()=>h.snapshot(),/receive disk full/);await assert.rejects(h.flush(),/receive disk full/);
 f.heard(h);assert.equal(f.sent.length,0);
});
test('nested actual receipt observer fault fences next direct effect',async t=>{
 let fail=false;const f=fixture(t,e=>{if(fail&&e.kind==='storage.direct'&&e.payload.event.kind==='mc.result')throw Error('receipt capture failed');});
 const h=new OwnerJobsHost(f.options);f.heard(h);await h.flush();fail=true;
 f.heard(h,'put it in storage',{x:0,y:78,z:0,block:'minecraft:chest'});await assert.rejects(h.flush(),/receipt capture failed/);
 assert.deepEqual(f.sent.map(a=>a.kind),['mc.reply','mc.query']);
});
test('Stop is observed and dispatched immediately while direct receipt is pending',async t=>{
 const f=fixture(t),h=new OwnerJobsHost(f.options);f.heard(h);await h.flush();h.close();let pending;
 f.options.deliver=a=>{f.sent.push(a);return a.kind==='mc.query'?new Promise(r=>{pending=()=>r(result(a));}):Promise.resolve(result(a));};
 const next=new OwnerJobsHost(f.options);f.heard(next,'put it in storage',{x:0,y:78,z:0,block:'minecraft:chest'});await tick();
 f.heard(next,'stop');assert.equal(f.sent.at(-1).kind,'mc.stop');await tick();pending();await next.flush();f.capture.finish();
 assert.equal(replayMind(readTape(f.file),{body}).status,'passed');
});
for(const kind of ['alias','direct'])test(`superseded ${kind} rejection cannot revoke an admitted Stop`,async t=>{
 const f=fixture(t,()=>{});let rejectOld,settleStop,stopCurrent;
 f.options.deliver=(a,c,current)=>{f.sent.push(a);if(a.kind==='mc.stop'){stopCurrent=current;return new Promise(r=>{settleStop=()=>r(result(a));});}return new Promise((r,reject)=>{rejectOld=()=>reject(Error('superseded'));});};
 const h=new OwnerJobsHost(f.options);
 if(kind==='direct')new AliasStore(f.root,f.c.owner,body).rememberInstruction('storage',{x:3,y:78,z:0});
 // Reopen from the real AliasStore, not synthetic timeline mutation.
 let active=h;if(kind==='direct'){h.close();active=new OwnerJobsHost({...f.options,storageTimeline:new OwnerStorageTimeline(body)});}
 f.heard(active,kind==='alias'?"that's my storage chest":'put it in storage',kind==='alias'?ray:{x:0,y:78,z:0,block:'minecraft:chest'});await tick();
 f.heard(active,'stop');assert.equal(f.sent.at(-1).kind,'mc.stop');rejectOld();await tick();assert.equal(stopCurrent(),true);settleStop();await assert.rejects(active.flush(),/superseded/);
});
