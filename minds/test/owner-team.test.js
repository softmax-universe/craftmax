import test from 'node:test';
import assert from 'node:assert/strict';
import {initialMemory,step,dispatchable} from '../core/owner-team.js';
import {createModelPort,recordedBackend} from '../model-port/index.js';
const cp=v=>JSON.parse(JSON.stringify(v));
const claim={min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7}};
const ops=['mc.stop','mc.query','mc.goto','mc.take','mc.store','mc.view_container','mc.dig','mc.place'];
export const members=[{body:'golem',slot:'dig',kind:'basement',owner:'owner',ops,context:{claim,pos:{x:0,y:78,z:0},capabilities:{moves:'walk',inventory_stacks:9,reach:4}},params:{origin:{x:0,y:78,z:0},staging:{x:-5,y:78,z:5},drops_to:{x:1,y:78,z:5}}},{body:'allay',slot:'wall',kind:'build',owner:'owner',ops,context:{moves:'fly',inventory_stacks:1,reach:4,claim,pos:{x:0,y:78,z:0},reserved:[]},params:{source:{x:-6,y:78,z:7},shape:'wall',origin:{x:-5,y:78,z:-2},size:{width:3,height:6},block:'minecraft:oak_planks'}}];
const init=(changes={})=>initialMemory({session:'test',owner:'owner',name:'Pip',members:cp(members),...changes});
const ev=(kind,payload={},more={})=>({session:'test',kind,body:'golem',payload,...more});
const instruction=()=>ev('owner.instruction',{player:'owner',line:'Pip, dig the basement and wall it.'});
const reply=(out,r={assignments:members.map(h=>({slot:h.slot,program:h.kind}))})=>ev('llm.reply',{reply:r},{correlation_id:out.actions[0].correlation_id});
const start=()=>{const o=step(instruction(),init());return step(reply(o),o.memory);};
test('one exact recorded request admits both checked programs; no parameters or body IDs in reply',async()=>{
 const before=init(),o=step(instruction(),before);assert.deepEqual(before,init());assert.equal(o.actions.length,1);
 const port=createModelPort({backend:recordedBackend({directory:new URL('../../evals/recordings/owner-team/',import.meta.url)})});
 const r=await port.dispatch(o.actions[0]);assert.ok(r.payload.reply);const n=step({...r,session:'test',body:'golem'},o.memory);
 assert.equal(n.memory.status,'working');assert.equal(n.actions.length,2);assert.deepEqual(n.actions.map(a=>a.kind),['mc.query','mc.query']);
 assert.equal(step(instruction(),n.memory).actions.length,0);for(const a of n.actions)assert.ok(dispatchable(a,n.memory));
});
test('collectives of one use identical recorded contract; two independent minds make two actual port calls',async()=>{
 let count=0;const backend=recordedBackend({directory:new URL('../../evals/recordings/owner-team/',import.meta.url)});
 const port=createModelPort({backend:{complete:r=>{count++;return backend.complete(r);}}});
 for(const h of members){const o=step({...instruction(),body:h.body},init({members:[h]}));const r=await port.dispatch(o.actions[0]);assert.ok(r.payload.reply);const n=step({...r,session:'test',body:h.body},o.memory);assert.equal(n.memory.status,'working');assert.equal(n.actions.length,1);}
 assert.equal(count,2);
});
test('foreign owner, wrong address/body/session and direct job-start cannot acquire work',()=>{
 for(const e of [{...instruction(),session:'old'},{...instruction(),body:'foreign'},ev('owner.instruction',{player:'other',line:'Pip, dig'}),ev('owner.instruction',{player:'owner',line:'Dot, dig'}),ev('job.start',{kind:'basement',params:members[0].params})])assert.deepEqual(step(e,init()),{actions:[],memory:init()});
});
test('strict reply rejects partial, duplicate, reordered, foreign, injected and error plans',()=>{
 const o=step(instruction(),init());for(const r of [{assignments:[]},{assignments:[{slot:'dig',program:'basement'}]},{assignments:[{slot:'dig',program:'basement'},{slot:'dig',program:'basement'}]},{assignments:[...members].reverse().map(h=>({slot:h.slot,program:h.kind}))},{assignments:[{slot:'other',program:'basement'}]},{assignments:members.map(h=>({slot:h.slot,program:h.kind})),params:{}},{decline:true},null]){
  const n=step(reply(o,r),o.memory);assert.equal(n.memory.status,'declined');assert.equal(n.actions.length,0);assert.ok(n.memory.members.every(h=>!h.core.job));
 }
});
test('stop before model dispatch drops request and late reply; never replan',()=>{
 const o=step(instruction(),init()),n=step(ev('owner.instruction',{player:'owner',line:'Pip, stop'}),o.memory);
 assert.equal(dispatchable(o.actions[0],n.memory),false);assert.equal(step(reply(o),n.memory).actions.length,0);assert.equal(step(instruction(),n.memory).actions.length,0);
});
test('team-wide stop has independent per-body barriers; duplicates and late results cannot reopen',()=>{
 const o=start(),n=step(ev('owner.instruction',{player:'owner',line:'Pip, stop'}),o.memory);assert.equal(n.actions.length,2);assert.ok(n.actions.every(a=>a.kind==='mc.stop'));
 for(const a of o.actions)assert.equal(dispatchable(a,n.memory),false);
 let m=n.memory;for(const a of n.actions){m=step(ev('mc.result',{status:'done',code:'stopped'},{body:a.body,correlation_id:a.correlation_id}),m).memory;}
 assert.equal(m.stops.length,0);assert.equal(m.status,'stopped');for(const a of o.actions)assert.equal(step(ev('mc.result',{status:'done',code:'queried',evidence:{inventory:[]}},{body:a.body,correlation_id:a.correlation_id}),m).actions.length,0);
 assert.equal(step(ev('owner.instruction',{player:'owner',line:'Pip, stop'}),m).actions.length,0);
});
test('changed context, loss, offline, kill, session closure cancel both bodies and fail closed',()=>{
 for(const e of [ev('owner.context'),ev('body.departed'),ev('body.gone'),ev('owner.offline'),ev('safety.kill'),ev('session.closed'),ev('mc.state',{owner:{online:false}})]){const n=step(e,start().memory);assert.equal(n.memory.status,'stopped');assert.equal(n.actions.length,2);}
 const n=step(ev('session.closed'),start().memory),a=n.actions[0];const failed=step(ev('mc.result',{status:'rejected',code:'killed'},{body:a.body,correlation_id:a.correlation_id}),n.memory);assert.equal(failed.memory.status,'stop-failed');assert.equal(failed.memory.stops.length,2);
});
test('one rejected body quarantines whole team, retains inventory and invalidates other queued work',()=>{
 const o=start(),a=o.actions[0],n=step(ev('mc.result',{status:'rejected',code:'not_in_claim'},{correlation_id:a.correlation_id}),o.memory);assert.equal(n.memory.status,'stopped');assert.equal(n.actions.length,2);assert.ok(n.actions.every(a=>a.kind==='mc.stop'));assert.equal(dispatchable(o.actions[1],n.memory),false);
});
test('action mutations, wrong body and stale epochs cannot pass last hop or credit work',()=>{
 const o=start();for(const a of o.actions){assert.equal(dispatchable({...a,payload:{what:'nearest_blocks'}},o.memory),false);assert.equal(dispatchable({...a,body:'other'},o.memory),false);assert.equal(step(ev('mc.result',{status:'done',code:'queried',evidence:{inventory:[]}},{body:'other',correlation_id:a.correlation_id}),o.memory).actions.length,0);}
 const p=step(instruction(),init()),fresh=step({...instruction(),session:'new'},init({session:'new'}));assert.equal(dispatchable(p.actions[0],fresh.memory),false);assert.equal(step({...reply(p),session:'new'},fresh.memory).actions.length,0);
 const a=p.actions[0];assert.equal(dispatchable({...a,payload:{...a.payload,prompt:'changed'}},p.memory),false);
});
test('admission rejects foreign/duplicate/ineligible roster, missing acts, malformed jobs and corridor collision',()=>{
 for(const mutate of [hs=>hs[1].owner='foreign',hs=>hs[1].body=hs[0].body,hs=>hs[1].slot='dig',hs=>hs[0].context.capabilities.moves='fly',hs=>hs[1].context.moves='walk',hs=>hs[0].ops=[],hs=>hs[0].params.origin=null,hs=>hs[1].params.origin.x=2,hs=>hs[1].params.origin.y=74,hs=>hs[1].params.source.z=0]){const hs=cp(members);mutate(hs);assert.throws(()=>init({members:hs}));}
 assert.throws(()=>init({session:'x'.repeat(49)}));assert.throws(()=>init({members:[]}));
});
