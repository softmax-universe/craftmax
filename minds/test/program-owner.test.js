import test from 'node:test';
import assert from 'node:assert/strict';
import Ajv from 'ajv';
import {initialMemory,step,outputSchema,compileJob,checkOwnerOutput} from '../programs/owner.js';
import {parseProgram,checkKit} from '../programs/index.js';
import {programSchema} from '../programs/schema.js';
import {createModelPort,scriptedBackend} from '../model-port/index.js';
const body='h_test',owner='p_owner';
const from={x:2,y:78,z:0},to={x:4,y:78,z:0},here={x:0,y:78,z:4};
const context={claim:{min:{x:-20,y:70,z:-20},max:{x:20,y:90,z:20}},named_places:{source:from,target:to},
  capabilities:['move-block','come'],acts:['mc.goto','mc.dig','mc.place'],allowed_blocks:['minecraft:stone']};
const move={type:'job',kind:'move-block',params:{from:{name:'source'},to:{name:'target'},block:'minecraft:stone',count:1}};
const come={type:'job',kind:'come',params:{to:{source:'owner_pos'}}};
const event=(kind,payload={},correlation_id)=>({kind,body,payload,...(correlation_id?{correlation_id}:{})});
const line=(line,id=line)=>event('owner.instruction',{line,id,player:owner,owner_pos:here,looking_at:null});
const frozen=v=>{if(v&&typeof v==='object'){Object.freeze(v);Object.values(v).forEach(frozen);}return v;};
function twice(e,m){const before=JSON.stringify([e,m]);frozen(e);frozen(m);const a=step(e,m);assert.deepEqual(a,step(e,m));assert.equal(JSON.stringify([e,m]),before);return a;}
function ground(out,text,reply,id=text){out=twice(line(text,id),out.memory);return twice(event('llm.reply',{reply},out.memory.pending.correlation_id),out.memory);}
const fresh=()=>({memory:initialMemory(body,owner,context)});
function receipt(out,override){const a=out.memory.machine.inFlight.action,p=a.payload;
 const evidence=a.kind==='mc.goto'?{pos:{x:p.x,y:p.y,z:p.z}}:{changed:[{pos:{x:p.x,y:p.y,z:p.z},from:a.kind==='mc.dig'?p.expectedBlock:'minecraft:air',to:a.kind==='mc.dig'?'minecraft:air':p.block}]};
 return twice(event('mc.result',override??{status:'done',code:({'mc.goto':'arrived','mc.dig':'broken','mc.place':'placed'})[a.kind],evidence},a.correlation_id),out.memory);}
function placing(){let out=ground(fresh(),'move source to target',move);for(let n=0;n<3;n++)out=receipt(out);assert.equal(out.memory.machine.inFlight.action.kind,'mc.place');return out;}
test('checked owner grounding compiles move to four exact leaves and fresh world completion',()=>{
 let out=ground(fresh(),'move source to target',move),acts=[];
 while(out.memory.machine.inFlight){acts.push(out.memory.machine.inFlight.action.kind);out=receipt(out);}
 assert.deepEqual(acts,['mc.goto','mc.dig','mc.goto','mc.place']);assert.equal(out.memory.machine.job.status,'checking');
 out=twice(event('llm.reply',{reply:{done:true}},'old'),out.memory);assert.equal(out.memory.machine.job.status,'checking');
 out=twice(event('mc.state',{scan:[{pos:to,block:'minecraft:stone'}]}),out.memory);assert.equal(out.memory.machine.job.status,'done');
});
test('grounded come here during place waits for exact receipt, then requires fresh position state',()=>{
 let out=placing();const old=out.memory.machine.inFlight.action;
 out=ground(out,'come here',come);assert.deepEqual(out.actions.map(a=>a.kind),['mc.reply']);
 assert.match(out.actions[0].payload.text,/when the current act finishes/);assert.equal(out.memory.machine.inFlight.action.kind,'mc.place');
 out=twice(event('mc.result',{status:'done',code:'placed'},'wrong'),out.memory);assert.deepEqual(out.actions,[]);
 out=receipt(out);assert.deepEqual(out.actions.map(a=>a.kind),['mc.goto']);assert.deepEqual(out.actions[0].payload,{...here,r:1});
 out=twice(event('mc.result',{},old.correlation_id),out.memory);assert.deepEqual(out.actions,[]);
 out=receipt(out);assert.equal(out.memory.machine.job.status,'checking');
 for(const p of [null,{x:0.5,y:78,z:4},{x:10,y:78,z:4}]){out=twice(event('mc.state',{pos:p}),out.memory);assert.equal(out.memory.machine.job.status,'checking');}
 out=twice(event('mc.state',{pos:here}),out.memory);assert.equal(out.memory.machine.job.status,'done');
});
test('exact owner stop bypasses model latency, place, pending come and full admission ledger',()=>{
 let out=placing();out=ground(out,'come here',come);out=twice(line('another instruction'),out.memory);const pending=out.memory.pending.correlation_id,old=out.memory.machine.inFlight.action;
 const m=JSON.parse(JSON.stringify(out.memory));m.seen=Array.from({length:128},(_,i)=>String(i));
 out=twice(line('stop','stop-id'),m);assert.deepEqual(out.actions.map(a=>a.kind),['mc.stop','mc.reply']);assert.equal(out.memory.pending,null);assert.equal(out.memory.machine.queued,null);
 for(const e of [event('llm.reply',{reply:come},pending),event('mc.result',{status:'done',code:'placed'},old.correlation_id)]){out=twice(e,out.memory);assert.deepEqual(out.actions,[]);}
 out=twice(event('mc.result',{status:'done',code:'stopped'},out.memory.machine.stop),out.memory);assert.deepEqual(out.actions,[]);
});
test('owner, body, duplicate, raw program, job.start and stale reply cannot bypass checked admission',()=>{
 let out=fresh();for(const e of [{...line('stop'),body:'wrong'},{...line('move source to target'),payload:{...line('x').payload,player:'foreign'}},event('program.offer',{id:'raw',player:owner,program:compileJob({kind:'come',params:{to:here}})}),event('job.start',{kind:'come'}),event('llm.reply',{reply:move},'old')]){out=twice(e,out.memory);assert.deepEqual(out.actions,[]);}
 out=ground(out,'move source to target',move);out=twice(line('move source to target'),out.memory);assert.deepEqual(out.actions,[]);
});
for(const [label,reply] of [['count',{...move,params:{...move.params,count:2}}],['material',{...move,params:{...move.params,block:'minecraft:diamond_block'}}],['invented',{...move,params:{...move.params,to:{name:'invented'}}}],['claim',{...come,params:{to:{position:{x:100,y:78,z:0}}}}],['program',{type:'program',program:{done:true}}]])test(`checked grounding rejects ${label} without tasks`,()=>{
 const out=ground(fresh(),'move source to target or (100,78,0)',reply);assert.ok(out.actions.every(a=>a.kind==='mc.reply'));assert.equal(out.memory.machine.inFlight,null);
});
test('one clarification preserves original ray and resolves answer, then schema-checked recorded port',async()=>{
 let out=ground(fresh(),'move source to target',{type:'ask',question:'ignored raw text'});
 out=ground(out,'there',move,'answer');assert.equal(out.memory.machine.inFlight.action.kind,'mc.goto');
 const port=createModelPort({backend:scriptedBackend(()=>come)});
 let pending=twice(line('come here'),fresh().memory);const r=await port.dispatch(pending.actions.find(a=>a.kind==='llm.complete'));
 out=twice({...r,body},pending.memory);assert.equal(out.memory.machine.inFlight.action.kind,'mc.goto');
 const valid=new Ajv({strict:true}).compile(outputSchema);assert.equal(valid(come),true);assert.equal(valid({type:'job',kind:'come',params:{to:{source:'owner_pos'},evil:1}}),false);
});
test('queued grounding revoked before act receipt, active revocation stops and kill is permanent',()=>{
 let out=placing();out=ground(out,'come here',come);
 out=twice(event('instruction.context',{...context,capabilities:['move-block']}),out.memory);assert.equal(out.memory.machine.queued,null);
 out=receipt(out);assert.ok(out.actions.every(a=>a.kind==='mc.reply'));assert.equal(out.memory.machine.job.status,'checking');
 out=twice(event('instruction.context',{...context,allowed_blocks:[]}),out.memory);assert.equal(out.actions[0].kind,'mc.stop');
 out=twice(event('safety.kill'),out.memory);assert.equal(out.memory.machine.killed,true);
 out=twice(line('come here','afterkill'),out.memory);assert.deepEqual(out.actions,[]);
});
test('status does not replace; bad stop acknowledgement fences all queued tasks',()=>{
 let out=placing();out=ground(out,'status',{type:'answer',topic:'status'});assert.equal(out.memory.machine.queued,null);assert.match(out.actions[0].payload.text,/running/);
 out=twice(line('stop'),out.memory);out=ground(out,'come here',come);
 out=twice(event('mc.result',{status:'failed',code:'interrupted'},out.memory.machine.stop),out.memory);assert.ok(out.memory.machine.stop);assert.equal(out.memory.machine.queued,null);assert.ok(out.actions.every(a=>a.kind==='mc.reply'));
});
test('position goal grammar/schema/kit agree and require whole observed cell',()=>{
 const program=compileJob({kind:'come',params:{to:here}}),valid=new Ajv({strict:true}).compile(programSchema);
 assert.equal(valid(program),true);assert.deepEqual(parseProgram(program),program);assert.equal(checkKit(program,{...context,capabilities:context.acts}),true);
 for(const radius of [0,9,1.5]){const p={...program,until:{positionAt:here,radius}};assert.equal(valid(p),false);assert.throws(()=>parseProgram(p));}
 assert.equal(checkOwnerOutput(come,{...context,line:'come here',owner_pos:here,looking_at:null}).type,'job');
});

test('missing aliases and malformed/unsolicited replies fail closed without throwing',async()=>{
 for(const named_places of [undefined,null]) {
  const c={...context};if(named_places===null)c.named_places=null;else delete c.named_places;
  let out=twice(line('come to home'),initialMemory(body,owner,c));
  const port=createModelPort({backend:scriptedBackend(()=>({type:'job',kind:'come',params:{to:{name:'home'}}}))});
  out=twice({...await port.dispatch(out.actions[0]),body},out.memory);
  assert.equal(out.memory.outcome.type,'ask');assert.equal(out.memory.machine.inFlight,null);
 }
 assert.deepEqual(twice(event('llm.reply',{reply:come}),fresh().memory).actions,[]);
 assert.doesNotThrow(()=>ground(fresh(),'come here',{...come,params:{to:{source:['owner_pos']}}}));
});

test('alias changes invalidate queued coordinates; special IDs remain own serializable properties',()=>{
 let out=placing();out=ground(out,'come to target',{...come,params:{to:{name:'target'}}});
 out=twice(event('instruction.context',{...context,named_places:{...context.named_places,target:here}}),out.memory);
 assert.equal(out.memory.machine.queued,null);
 for(const id of ['__proto__','constructor','toString']) {
  out=ground(fresh(),'come here',come,id);out=receipt(JSON.parse(JSON.stringify(out)));
  assert.equal(out.memory.machine.job.status,'checking');assert.ok(Object.hasOwn(out.memory.intents,id));
 }
});
