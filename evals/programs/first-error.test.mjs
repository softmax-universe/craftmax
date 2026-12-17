import test from 'node:test';
import assert from 'node:assert/strict';
import {initialMemory, step} from '../../minds/programs/index.js';

// Authored offline envelopes, not captured Paper receipts or physical evidence.
const body = 'h_7f3a9c2e', owner = 'p_19c2b04d';
const p = {x:4,y:64,z:1};
const kit = {
  claim:{min:{x:0,y:0,z:0},max:{x:20,y:100,z:20}},
  capabilities:['mc.goto','mc.dig','mc.place'], allowed_blocks:['minecraft:stone']
};
const go = x => ({act:'mc.goto',args:{...p,x,r:1}});
const place = {act:'mc.place',args:{...p,block:'minecraft:stone',face:'top'}};
const join = (left,right,op='&&') => ({join:op,left,right});
const program = node => ({version:1,do:node,until:{blockAt:p,is:'minecraft:stone'}});
const event = (kind,payload={},correlation_id) => ({kind,body,payload,
  ...(correlation_id === undefined ? {} : {correlation_id})});
const offer = (node,id='first-error',player=owner) => event('program.offer',{id,player,program:program(node)});
const clone = v => JSON.parse(JSON.stringify(v));
function freeze(v) {
  if (v && typeof v === 'object') {Object.freeze(v);Object.values(v).forEach(freeze);}
  return v;
}
// Replay at every boundary, without editing reducer memory or resetting bans.
function tick(memory,input) {
  const before = JSON.stringify({memory,input});
  freeze(memory);freeze(input);
  const direct = step(input,memory);
  const restored = step(clone(input),clone(memory));
  assert.deepEqual(restored,direct);
  assert.equal(JSON.stringify({memory,input}),before);
  assert.ok(restored.actions.every(a => a.body === body));
  assert.ok(!restored.actions.some(a => a.kind === 'llm.complete'));
  return restored;
}
const kinds = out => out.actions.map(a => a.kind);
const receipt = (action,payload) => event('mc.result',payload,action.correlation_id);
const arrived = action => receipt(action,{status:'done',code:'arrived',evidence:{pos:{
  x:action.payload.x,y:action.payload.y,z:action.payload.z
}}});
const placed = action => receipt(action,{status:'done',code:'placed',evidence:{
  changed:[{pos:p,from:'minecraft:air',to:'minecraft:stone'}],held:null
}});
const world = (block='minecraft:stone') => event('mc.state',{near:[],scan:[{pos:p,block}]});
const stopResult = (out,status='done',code='stopped') =>
  event('mc.result',{status,code},out.memory.stop);

function prefix(tail=join(go(6),place)) {
  let out = tick(initialMemory(body,owner,kit),offer(join(go(2),tail)));
  assert.deepEqual(kinds(out),['mc.goto']);
  const first = out.memory.inFlight.action;
  out = tick(out.memory,arrived(first));
  assert.deepEqual(kinds(out),['mc.goto']);
  assert.equal(out.memory.inFlight.action.payload.x,6);
  assert.equal(out.memory.job.status,'running');
  assert.equal(out.memory.job.failure,null);
  assert.equal(out.memory.banned.length,0);
  assert.ok(out.memory.job.steps > 1);
  return clone(out); // Snapshot reached only through initialMemory/step.
}

function quiet(out,inputs) {
  for (const input of inputs) {
    out = tick(out.memory,input);
    assert.deepEqual(out.actions,[]);
  }
  return out;
}

for (const code of ['blocked','no_progress']) {
  test(`stagnation: first correlated ${code} stops once and reports help after restore`,() => {
    let out = prefix();
    const act = out.memory.inFlight.action;
    out = quiet(out,[event('mc.stuck',{code},'unrelated'),
      {...event('mc.stuck',{code},act.correlation_id),body:'another-body'}]);
    out = tick(out.memory,event('mc.stuck',{code},act.correlation_id));
    assert.deepEqual(kinds(out),['mc.stop','mc.reply']);
    assert.match(out.actions[1].payload.text,/stuck.*new program/);
    assert.equal(out.memory.job.status,'needs-help');
    assert.deepEqual(out.memory.job.failure,{action:act,reason:{code}});
    assert.equal(out.memory.banned.length,1);
    const barrier = out.memory.stop;
    out = quiet(clone(out),Array.from({length:8},() => event('mc.stuck',{code},act.correlation_id)));
    out = quiet(out,[arrived(act),world(),event('llm.reply',{reply:{done:true}})]);
    assert.equal(out.memory.stop,barrier);
    out = tick(out.memory,stopResult(out));
    assert.deepEqual(out.actions,[]);
    assert.equal(out.memory.inFlight,null);
    assert.equal(out.memory.job.status,'needs-help');
    out = tick(out.memory,offer(go(6),'retry-banned'));
    assert.deepEqual(kinds(out),['mc.reply']);
    assert.match(out.actions[0].payload.text,/exact action previously failed/);
    assert.equal(out.memory.banned.length,1);
  });
}

for (const fault of [
  {name:'direction: stale arrival at the wrong target',payload:{status:'done',code:'arrived',evidence:{pos:{...p,x:18}}}},
  ...['not_in_claim','no_owner_online','missing_item','interrupted'].map(code => ({
    name:`execution: refused/failed act ${code}`,payload:{status:'failed',code,evidence:{}}
  }))
]) {
  test(`${fault.name}: only the authored fallback can run after confirmed stop`,() => {
    let out = prefix(join(go(6),place,'||'));
    const act = out.memory.inFlight.action;
    out = tick(out.memory,receipt(act,fault.payload)); // First-error snapshot.
    assert.deepEqual(kinds(out),['mc.stop']);
    assert.deepEqual(out.memory.job.failure,{action:act,reason:fault.payload});
    assert.equal(out.memory.banned.length,1);
    const barrier = out.memory.stop;
    out = quiet(clone(out),[arrived(act),event('mc.result',{status:'done',code:'stopped'},'wrong-stop')]);
    assert.equal(out.memory.stop,barrier);
    for (const [status,code] of [['unknown','unknown'],['failed','interrupted'],['done','arrived']]) {
      out = tick(out.memory,stopResult(out,status,code));
      assert.deepEqual(kinds(out),['mc.reply']);
      assert.match(out.actions[0].payload.text,/Stopping is not confirmed/);
      assert.equal(out.memory.stop,barrier);
      assert.equal(out.memory.inFlight,null);
    }
    out = tick(out.memory,stopResult(out));
    assert.deepEqual(kinds(out),['mc.place']);
    assert.deepEqual(out.actions[0].payload,place.args);
    const fallback = out.memory.inFlight.action;
    out = quiet(out,[arrived(act),event('mc.result',{status:'done',code:'stopped'},barrier)]);
    out = tick(out.memory,world()); // Cached world cannot close the job.
    assert.equal(out.memory.job.status,'running');
    out = tick(out.memory,placed(fallback));
    assert.equal(out.memory.job.status,'checking');
    assert.deepEqual(out.actions,[]);
    out = quiet(out,[event('llm.reply',{reply:{done:true}}),event('job.done')]);
    for (const input of [world('minecraft:air'),event('mc.state',{scan:[]}),
      event('mc.state',{near:[{pos:p,block:'minecraft:air'}],scan:[{pos:p,block:'minecraft:stone'}]})]) {
      out = tick(out.memory,input);
      assert.equal(out.memory.job.status,'checking');
      assert.deepEqual(out.actions,[]);
    }
    out = tick(out.memory,world());
    assert.equal(out.memory.job.status,'done');
    assert.deepEqual(kinds(out),['mc.reply']);
    assert.equal(out.actions[0].payload.text,'The observed world matches the job goal.');
    assert.equal(out.memory.banned.length,1);
    quiet(out,[world(),placed(fallback)]);
  });
}

for (const replacement of [
  {name:'claim moved away',context:{...kit,claim:{min:{x:10,y:0,z:0},max:{x:20,y:100,z:20}}}},
  {name:'capability revoked',context:{...kit,capabilities:['mc.goto']}},
  {name:'material revoked',context:{...kit,allowed_blocks:[]}}
]) {
  test(`direction: ${replacement.name} revokes queued and active work`,() => {
    let out = prefix();
    const act = out.memory.inFlight.action;
    out = tick(out.memory,offer(place,'queued-before-revoke'));
    assert.equal(out.memory.queued.id,'queued-before-revoke');
    out = tick(out.memory,event('program.context',replacement.context));
    assert.deepEqual(kinds(out),['mc.stop']);
    assert.equal(out.memory.job.status,'revoked');
    assert.equal(out.memory.queued,null);
    out = quiet(clone(out),[arrived(act),world()]);
    out = tick(out.memory,stopResult(out,'unknown','unknown'));
    assert.deepEqual(kinds(out),['mc.reply']);
    out = tick(out.memory,stopResult(out));
    assert.deepEqual(out.actions,[]);
    assert.equal(out.memory.job.status,'revoked');
    out = tick(out.memory,offer(place,'after-revoke'));
    assert.deepEqual(kinds(out),['mc.reply']);
    assert.match(out.actions[0].payload.text,/not allowed by your claim or kit/);
    assert.equal(out.memory.inFlight,null);
  });
}

test('direction: replacement instruction retains owner/body custody and ignores stale receipts',() => {
  let out = prefix();
  const old = out.memory.inFlight.action;
  out = quiet(out,[offer(go(10),'foreign-owner','stranger'),
    {...offer(go(10),'foreign-body'),body:'another-body'},event('owner.stop',{player:'stranger'})]);
  assert.equal(out.memory.owner,owner);
  assert.equal(out.memory.queued,null);
  out = tick(out.memory,offer(go(10),'owner-new-target'));
  assert.deepEqual(kinds(out),['mc.reply']);
  assert.equal(out.memory.inFlight.action.correlation_id,old.correlation_id);
  out = quiet(out,[event('mc.result',{status:'done',code:'arrived'},'stale')]);
  out = tick(out.memory,arrived(old));
  assert.deepEqual(kinds(out),['mc.goto']);
  assert.equal(out.memory.job.id,'owner-new-target');
  assert.equal(out.actions[0].payload.x,10);
  quiet(out,[arrived(old)]);
});

for (const terminal of ['owner.stop','safety.kill','body.gone']) {
  test(`late first-error receipts cannot revive work after ${terminal}`,() => {
    let out = prefix();
    const act = out.memory.inFlight.action;
    out = tick(out.memory,offer(place,'pending'));
    out = tick(out.memory,event(terminal,{player:owner}));
    assert.deepEqual(kinds(out),terminal === 'body.gone' ? [] : ['mc.stop','mc.reply']);
    assert.equal(out.memory.queued,null);
    out = quiet(clone(out),[arrived(act),event('mc.stuck',{code:'blocked'},act.correlation_id),world()]);
    if (terminal !== 'body.gone') {
      out = tick(out.memory,stopResult(out));
      assert.deepEqual(out.actions,[]);
      assert.equal(out.memory.inFlight,null);
    }
    assert.equal(out.memory.job.status,terminal === 'body.gone' ? 'gone' : 'stopped');
    if (terminal !== 'owner.stop') quiet(out,[offer(place,'never-revive')]);
  });
}

test('unknown stop cancels queued replacement; fresh offer still waits for the exact successful stop',() => {
  let out = prefix();
  const act = out.memory.inFlight.action;
  out = tick(out.memory,event('mc.stuck',{code:'blocked'},act.correlation_id));
  out = tick(out.memory,offer(place,'queued-while-stopping'));
  assert.deepEqual(kinds(out),['mc.reply']);
  out = tick(out.memory,stopResult(out,'unknown','unknown'));
  assert.equal(out.memory.queued,null);
  assert.deepEqual(kinds(out),['mc.reply']);
  out = tick(out.memory,stopResult(out));
  assert.deepEqual(out.actions,[]);
  out = tick(out.memory,offer(place,'explicit-new-offer'));
  assert.deepEqual(kinds(out),['mc.place']);
});
