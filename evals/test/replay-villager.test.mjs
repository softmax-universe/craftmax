import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createVillagerRuntime} from '../../minds/villager/runtime.js';
import {createVillagerMind} from '../../minds/villager/mind.js';
import {createModelPort,recordedBackend} from '../../minds/model-port/index.js';
import {policy,body,player} from '../villager/mind-fixture.mjs';
import {StoryCapture} from '../replay/story-capture.mjs';
import {observeVillager} from '../replay/villager-capture.mjs';
import {villagerStep} from '../replay/villager.mjs';
import {readTape,replayMind} from '../replay/mind.mjs';
import {executeStory} from '../stories/execute.mjs';
import {parseStory} from '../stories/catalog.mjs';
import {readFileSync} from 'node:fs';
const click={method:'villager.clicked',params:{body,seq:1,data:{villager:body,player,click:'click-1',data_class:'minor',quest_state:{state:'state.basket.offered'}}}};
function setup(t,{slow=false,observe,send}={}) {
 const dir=mkdtempSync(join(tmpdir(),'villager-replay-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const file=join(dir,'tape.jsonl');let capture,at=100,expire,reply,dispatched=0,sent=0,ready;
 const waiting=new Promise(r=>{ready=r;});
 const recorded=createModelPort({backend:recordedBackend({directory:new URL('../villager/mind-recordings/',import.meta.url)})});
 const runtime=createVillagerRuntime({policy,session:'fixture',bindings:{[body]:'villager.mira'},questState:q=>q.state,
  now:()=>at,schedule:fn=>{expire=fn;return 1;},cancel:()=>{},
  port:{async dispatch(a){dispatched++;const result=await recorded.dispatch(a);if(slow)await new Promise((resolve,reject)=>{reply={resolve,reject};ready();});return result;}},
  send:async a=>{sent++;await send?.(a);},
  observeStep:(...args)=>{observe?.(...args);observeVillager(capture,body)(...args);}});
 capture=new StoryCapture(file,{mind:'demo-villager',body,initialMemory:{body,state:runtime.snapshot()}});
 return {file,capture,runtime,waiting,setTime:v=>{at=v;},expire:()=>expire(),release:error=>error?reply.reject(error):reply.resolve(),counts:()=>({dispatched,sent})};
}
test('real villager host records exact normalized click, recorded reply and close, CLI offline',async t=>{
 const s=setup(t);await s.runtime.receive(click);s.runtime.close();s.capture.finish();
 const tape=readTape(s.file);assert.equal(tape.header.mind,'demo-villager');
 assert.deepEqual(tape.steps.map(r=>r.event.payload.kind),['villager.clicked','llm.reply','session.closed']);
 assert.deepEqual(s.counts(),{dispatched:1,sent:1});
 assert.deepEqual(replayMind(tape,{body}),{status:'passed',steps:3});
 const cli=spawnSync(process.execPath,[new URL('../replay/run.mjs',import.meta.url).pathname,'mind',s.file,'--body',body],{encoding:'utf8'});
 assert.equal(cli.status,0,cli.stderr);assert.deepEqual(JSON.parse(cli.stdout),{status:'passed',steps:3});
});
test('deadline tick and late recorded reply retain their real order; replay never dispatches',async t=>{
 const s=setup(t,{slow:true});const pending=s.runtime.receive(click);
 await s.waiting;s.setTime(2700);s.expire();s.setTime(4100);s.release();await pending;
 s.runtime.close();s.capture.finish();const tape=readTape(s.file);
 assert.deepEqual(tape.steps.map(r=>r.event.payload.kind),['villager.clicked','clock','llm.reply','session.closed']);
 assert.deepEqual(s.counts(),{dispatched:1,sent:0});
 assert.deepEqual(replayMind(tape,{body}),{status:'passed',steps:4});
 assert.deepEqual(s.counts(),{dispatched:1,sent:0});
});
test('first decision and memory mutations diverge at the exact villager step',async t=>{
 const s=setup(t);await s.runtime.receive(click);s.runtime.close();s.capture.finish();const tape=readTape(s.file);
 assert.deepEqual(replayMind(tape,{body,step:(e,m)=>{const out=villagerStep(e,m);out.actions=[];return out;}}),{status:'diverged',step:1,field:'actions'});
 assert.deepEqual(replayMind(tape,{body,step:(e,m)=>{const out=villagerStep(e,m);out.memory.state.lastSeq++;return out;}}),{status:'diverged',step:1,field:'memory'});
});
test('send failure retains usable prefix, including session-close, not a story pass',async t=>{
 const s=setup(t,{send:()=>{throw Error('injected send failure');}});
 await assert.rejects(s.runtime.receive(click),/send failure/);s.capture.finish();
 assert.equal(s.capture.info().status,'recorded');assert.deepEqual(replayMind(readTape(s.file),{body}),{status:'passed',steps:3});
});
test('observer exception fences dispatch and snapshot and is not swallowed by close',t=>{
 const s=setup(t,{observe:()=>{throw Error('disk failed');}});
 assert.throws(()=>s.runtime.receive(click),/disk failed/);
 assert.deepEqual(s.counts(),{dispatched:0,sent:0});assert.throws(()=>s.runtime.snapshot(),/disk failed/);
 assert.throws(()=>s.runtime.close(),/disk failed/);
 s.capture.invalidate();assert.equal(s.capture.info().status,'invalid');
});
test('timer capture failure latches without an uncaught timer error or late send',async t=>{
 let broken=false;
 const s=setup(t,{slow:true,observe:()=>{if(broken)throw Error('disk failed');}});
 const pending=s.runtime.receive(click);await s.waiting;broken=true;
 s.setTime(2700);assert.doesNotThrow(()=>s.expire());s.release();await assert.rejects(pending,/disk failed/);
 assert.throws(()=>s.runtime.close(),/disk failed/);assert.deepEqual(s.counts(),{dispatched:1,sent:0});s.capture.invalidate();
});
test('observer snapshots cannot mutate runtime input, memory or actual effects',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'villager-observe-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const initial=createVillagerMind(policy).initialMemory('fixture');let calls=0;
 const runtime=createVillagerRuntime({policy,session:'fixture',bindings:{[body]:'villager.mira'},questState:q=>q.state,now:()=>100,
 port:{async dispatch(){calls++;return {kind:'llm.reply',correlation_id:'fixture:1',payload:{error:'fixture'}};}},send:async()=>{},
 observeStep:(e,m,out)=>{e.kind='session.closed';m.closed=true;out.actions.length=0;out.memory.closed=true;}});
 await runtime.receive(click);assert.equal(calls,1);assert.equal(runtime.snapshot().closed,false);assert.equal(initial.closed,false);runtime.close();
});
test('binding mismatch poisons capture and cannot issue a replay command',t=>{
 const s=setup(t);const before=s.runtime.snapshot();
 assert.throws(()=>observeVillager(s.capture,body)({kind:'clock',now:100},before,{actions:[],memory:{...before,closed:true}}),/capture failed/);
 s.capture.finish();assert.equal(s.capture.info().status,'invalid');assert.equal(s.capture.info().command,undefined);assert.throws(()=>readTape(s.file),/incomplete/);
});
test('closed recorder fences the actual runtime before model or send effects',t=>{
 const s=setup(t);s.capture.invalidate();
 assert.throws(()=>s.runtime.receive(click),/capture failed/);
 assert.deepEqual(s.counts(),{dispatched:0,sent:0});
 assert.throws(()=>s.runtime.close(),/capture failed/);
 assert.equal(s.capture.info().command,undefined);
});
for(const mode of ['failure','timeout','late-rejection'])test(`teardown ${mode} owns outstanding model work and sealed metadata stays stable`,async t=>{
 const s=setup(t,{slow:true});
 const story=parseStory(readFileSync(new URL('../../stories/US-VIL-04.yaml',import.meta.url),'utf8'));
 if(mode==='timeout')story.timeoutMs=100;
 let pending;
 const result=await executeStory(story,()=>({
  async collect(_,{signal}) {
   // Same immediate rejection ownership used by the real villager story host.
   pending=s.runtime.receive(click).then(()=>({}),error=>({error}));
   await s.waiting;
   if(mode!=='timeout')throw Error('injected preparation failure');
   await new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
  },
  async close(){s.runtime.close();s.capture.finish();},replay:()=>s.capture.info()
 }));
 assert.equal(result.status,'failed');assert.equal(result.replay.status,'recorded');
 const sealed=s.capture.info();
 s.release(mode==='late-rejection'?Error('late model failure'):undefined);
 const outcome=await pending;
 assert.equal(Boolean(outcome.error),mode==='late-rejection');
 assert.deepEqual(s.capture.info(),sealed);assert.deepEqual(s.counts(),{dispatched:1,sent:0});
 const tape=readTape(s.file);assert.deepEqual(tape.steps.map(s=>s.event.payload.kind),['villager.clicked','session.closed']);
 assert.deepEqual(replayMind(tape,{body}),{status:'passed',steps:2});
});
test('foreign nested body is refused by fixed binding, not only outer tape identity',t=>{
 const s=setup(t);assert.throws(()=>s.capture.advance({kind:'villager.input',body,payload:{kind:'villager.clicked',now:100,seq:1,payload:{body:'h_foreign'}}}),/capture failed/);
 assert.equal(s.capture.info().status,'invalid');
});
