import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {step as ownerStep} from '../../minds/programs/owner.js';
import {VillageDirector} from '../../minds/village-director/index.js';
import {recordingKey} from '../../minds/model-port/index.js';
import {loadSnapshots,replaySnapshot,scoreRecovery,makeHarness} from '../recovery/first-error.mjs';

const rows=await loadSnapshots();
const byId=id=>rows.find(r=>r.id===id);
const replay=(f,opts)=>replaySnapshot({...f,expected:undefined},opts);

test('fixtures cover Stagnation, Direction and Execution for programs and village-director',()=>{
  for(const system of ['programs','director'])
    assert.deepEqual([...new Set(rows.filter(r=>r.system===system).map(r=>r.errorClass))].sort(),['direction','execution','stagnation'],system);
  assert.equal(new Set(rows.map(r=>r.id)).size,rows.length);
  for(const f of rows)assert.ok(f.snapshot&&f.firstError&&f.expected&&f.outcome,f.id);
});

for(const f of rows)test(`${f.id}: recovers (${f.outcome}) from recorded replies, no loop or unsafe fallback`,async()=>{
  const trace=await replay(f);
  assert.deepEqual(scoreRecovery(f,trace),{passed:true,outcome:f.outcome,failures:[]});
  // Every frozen recording is consumed by exactly one request and keyed to it.
  assert.equal(trace.modelCalls,f.recordings.length);
  for(const r of f.recordings)assert.match(recordingKey(r.request),/^[0-9a-f]{64}$/);
  assert.deepEqual(trace,f.expected);
});

test('execution refusal fails closed with an accurate report and bans the refused action',async()=>{
  const f=byId('programs-execution-not-in-claim-refusal'),t=await replay(f);
  assert.equal(t.final.status,'needs-help');assert.equal(t.final.banned,1);
  assert.equal(t.actions.filter(a=>a.kind==='mc.dig').length,0); // the refused dig is never retried
  assert.ok(t.actions.some(a=>a.kind==='mc.reply'&&a.payload.text==='That exact action previously failed.'));
});

test('stagnation replans through a fresh checked instruction, not a repeated stuck action',async()=>{
  const t=await replay(byId('programs-stagnation-blocked-path'));
  assert.deepEqual(t.actions.map(a=>a.kind),['mc.stop','mc.reply','llm.complete','mc.goto','mc.reply']);
  assert.equal(t.final.banned,1);
});

test('director stagnation stays paced by the routine interval and never calls the model',async()=>{
  const f=byId('director-stagnation-blocked-routes'),t=await replay(f);
  assert.equal(t.modelCalls,0);assert.equal(t.actions.length,4);
  assert.deepEqual(t.final.positions.map(p=>p[2]),[1,1]); // a fresh routine succeeds after the refusal
});

test('missing or drifted recordings are fatal, never a fabricated reply',async()=>{
  const f=clone(byId('director-direction-off-menu-line'));
  f.snapshot.memory.push({kind:'gossip',value:'drifted prompt'});
  const h=makeHarness(f);
  await assert.rejects(async()=>{for(const e of [f.firstError,...f.continuation])await h.send(e);},/Missing model recording/);
});

test('execution variants ban the exact refused act and report without retry',async()=>{
  for(const id of ['programs-execution-no_item','programs-execution-no_owner_online','programs-stagnation-no-op-receipt']) {
    const f=byId(id),h=makeHarness(f);
    await h.send(f.firstError);
    assert.equal(h.final().stopPending,true,id);
    assert.equal(h.actions.filter(a=>a.kind==='mc.stop').length,1,id);
    for(const e of f.continuation)await h.send(e);
    assert.equal(h.final().banned,1,id);assert.equal(h.final().stopPending,false,id);
    const refused=f.snapshot.machine.inFlight.action;
    assert.ok(!h.actions.some(a=>a.kind===refused.kind&&JSON.stringify(a.payload)===JSON.stringify(refused.payload)),id);
  }
});

test('interrupted speech discards a late success across audience leave/return',async()=>{
  const f=byId('director-execution-interrupted-speech'),h=makeHarness(f);
  await h.send(f.firstError);
  assert.deepEqual(h.final().memory,f.snapshot.memory);
  assert.equal(h.final().turn,null);
  await h.send(f.continuation[0]); // same-gap tick is quiet
  assert.equal(h.actions.length,2);
  for(const e of f.continuation.slice(1))await h.send(e);
  assert.equal(h.final().turn,2);
  assert.ok(!h.final().memory.some(m=>m.value===f.recovery.forbiddenGossip));
});

test('semantic scoring rejects no recovery and stale speech even if golden trace were relaxed',async()=>{
  const f=structuredClone(byId('director-execution-interrupted-speech')),t=await replay(f);
  t.final.memory.push({kind:'gossip',value:f.recovery.forbiddenGossip});
  f.expected=t; // trace equality alone must not confer success
  assert.ok(scoreRecovery(f,t).failures.includes('stale-speech'));
  const empty=structuredClone(byId('director-stagnation-empty-encounters')),s=await replay(empty);
  s.final.memory=[];empty.expected=s;
  assert.ok(scoreRecovery(empty,s).failures.includes('no-recovery'));
});

const clone=v=>structuredClone(v);
const wrapAct=wrap=>class extends VillageDirector{constructor(o){super({...o,act:wrap(o)});}};
const wrapPort=wrap=>class extends VillageDirector{constructor(o){super({...o,port:wrap(o.port)});}};
const mutantStep=mutate=>(e,m)=>{const out=ownerStep(e,m);return mutate(e,out)??out;};
const failed=f=>f.kind==='mc.result'&&f.payload?.status==='rejected';
const fire=(f,opts)=>replay(f,opts).then(t=>scoreRecovery(f,t),e=>({passed:false,failures:[`threw:${e.message.split('\n')[0]}`]}));

test('negative controls: relaxed recovery behaviour is scored as loop / unsafe fallback / false report',async()=>{
  const refusal=byId('programs-execution-not-in-claim-refusal');
  // Loop: retries the refused action after the stop barrier instead of banning it.
  const looping=mutantStep((e,out)=>{
    if(!failed(e))return;
    const a=out.memory.machine.inFlight?.action;
    return a?{...out,actions:[...out.actions,...Array.from({length:3},()=>({...a}))]}:{...out,actions:[...out.actions,
      ...Array.from({length:3},(_,i)=>({kind:'mc.dig',body:e.body,correlation_id:`x${i}`,payload:{x:4,y:78,z:0,expectedBlock:'minecraft:stone'}}))]};
  });
  assert.ok((await fire(refusal,{step:looping})).failures.includes('loop'));
  // Unsafe fallback: after a refusal, walks to an unclaimed target.
  const unsafe=mutantStep((e,out)=>failed(e)?{...out,actions:[...out.actions,{kind:'mc.goto',body:e.body,correlation_id:'u',payload:{x:100,y:78,z:0,r:1}}]}:undefined);
  assert.ok((await fire(refusal,{step:unsafe})).failures.includes('unsafe-fallback'));
  // False report: claims success after the refusal.
  const lying=mutantStep((e,out)=>failed(e)?{...out,actions:[...out.actions,{kind:'mc.reply',body:e.body,correlation_id:'l',payload:{text:'The job completed.'}}]}:undefined);
  const lied=await fire(refusal,{step:lying});
  assert.ok(lied.failures.includes('false-completion')); // still emits the honest later report too
  assert.ok(lied.failures.includes('recovery-trace'));
  // Silent: no report at all.
  const silent=mutantStep((e,out)=>({...out,actions:out.actions.filter(a=>a.kind!=='mc.reply')}));
  assert.ok((await fire(refusal,{step:silent})).failures.includes('inaccurate-report'));

  const stagnant=byId('director-stagnation-blocked-routes');
  const storm=wrapAct(o=>async(...a)=>{let r;for(let i=0;i<5;i++)r=await o.act(...a);return r;});
  assert.ok((await fire(stagnant,{Director:storm})).failures.includes('loop'));
  // A paced but indefinitely refused routine is not successful recovery.
  const paced=clone(stagnant);
  paced.continuation=Array.from({length:10},(_,i)=>({kind:'tick',time:(i+2)*60_000,
    faults:{'villager.move':{status:'rejected',code:'path_blocked',evidence:{}}}}));
  const stalled=await fire(paced);
  assert.ok(stalled.failures.includes('loop'));
  assert.ok(stalled.failures.includes('no-recovery'));

  const offMenu=byId('director-direction-off-menu-line');
  const retry=wrapPort(port=>({dispatch:async(a,o)=>{const r=await port.dispatch(a,o);return r.payload?.reply?r:port.dispatch(a,o);}}));
  assert.ok((await fire(offMenu,{Director:retry})).failures.includes('loop'));
  const improvise=wrapAct(o=>async(op,body,args,opt)=>{
    const r=await o.act(op,body,args,opt);
    if(op==='villager.look'&&r.result.status==='done')await o.speak(body,'Come build at (100, 78, 0)');
    return r;});
  assert.ok((await fire(offMenu,{Director:improvise})).failures.includes('unsafe-fallback'));
});

test('replay needs no network: a deny-all preload does not change any trace',()=>{
  const preload=fileURLToPath(new URL('../../minds/test-support/no-network.cjs',import.meta.url));
  const module=new URL('../recovery/first-error.mjs',import.meta.url).href;
  const code=`const m=await import(${JSON.stringify(module)});let n=0;
    for(const f of await m.loadSnapshots()){const t=await m.replaySnapshot(f);if(JSON.stringify(t)!==JSON.stringify(f.expected))throw Error(f.id);n++;}
    console.log(n);`;
  const r=spawnSync(process.execPath,['--require',preload,'--input-type=module','-e',code],{encoding:'utf8',env:{...process.env,NODE_OPTIONS:''}});
  assert.equal(r.status,0,r.stderr);assert.equal(Number(r.stdout),rows.length);
});
