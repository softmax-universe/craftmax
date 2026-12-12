import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CogletProcess, CogletHost, COGLET_REVISION } from '../coglet-host.mjs';
import { EventEmitter } from 'node:events';
import { bindFsfEvents } from '../fsf-events.mjs';

const echo = `let b='';process.stdin.on('data', c=>{b+=c;let n;while((n=b.indexOf('\\n'))>=0){const r=JSON.parse(b.slice(0,n));b=b.slice(n+1);process.stdout.write(JSON.stringify({id:r.id,ok:r.op!=='refuse',result:r.op,error:'refused'})+'\\n');}});`;
function harness(t, script = echo, options = {}) {
  const p = new CogletProcess({ bin: process.execPath, args: ['-e', script], ...options });
  t.after(() => p.close());
  return p;
}
test('subprocess JSONL correlates replies and explicit refusals', async t => {
  const p = harness(t);
  assert.deepEqual(await Promise.all([p.request({ op: 'boot' }), p.request({ op: 'reopen' })]), ['boot', 'reopen']);
  await assert.rejects(p.request({ op: 'refuse' }), /refused/);
});
test('bounds outbound frames before dispatch', async t => {
  const p = harness(t);
  await assert.rejects(p.request({ op: 'x'.repeat(32768) }), /oversized/);
  assert.equal(await p.request({ op: 'boot' }), 'boot');
});
test('bounds malformed and oversized stdout; rejects pending requests', async t => {
  for (const output of ['not-json\n', 'x'.repeat(32768)]) {
    const p = harness(t, `process.stdin.once('data',()=>process.stdout.write(${JSON.stringify(output)}));`);
    await assert.rejects(p.request({ op: 'boot' }), /JSONL|oversized/);
    assert.equal(p.closed, true);
  }
});
test('deadline and process exit never replay uncertain commands', async t => {
  const p = harness(t, `process.stdin.resume()`, { timeoutMs: 100 });
  await assert.rejects(p.request({ op: 'command' }), /uncertain/);
  await assert.rejects(p.request({ op: 'command' }), /closed/);
  const q = harness(t, `process.exit(1)`);
  await assert.rejects(q.request({ op: 'boot' }), /exited/);
});
test('idle subprocess exit notifies its owner once', async t => {
  const failures = [];
  const p = harness(t, echo, { onFailure: error => failures.push(error.message) });
  assert.equal(await p.request({ op: 'boot' }), 'boot');
  p.child.kill();
  await p.exited;
  await p.close();
  assert.equal(failures.length, 1);
  assert.match(failures[0], /exited/);
});
const nativeStub = `let b='';process.stdin.on('data',c=>{b+=c;let n;while((n=b.indexOf('\\n'))>=0){let r=JSON.parse(b.slice(0,n));b=b.slice(n+1);const result=r.op==='boot'?{revision:${JSON.stringify(COGLET_REVISION)},state:'ready'}:{revision:${JSON.stringify(COGLET_REVISION)},guest:r.guest,committed:{journal:{status:'committed',record_hash:'a'.repeat(64),actions:[{id:'1'.repeat(32),capability:'slow.route',args:{event:r.event}}]}}};process.stdout.write(JSON.stringify({id:r.id,ok:true,result})+'\\n');}});`;
function hostHarness(t, script = nativeStub, options = {}) {
  const host = new CogletHost({ stateRoot: '/not-used-by-stub', bin: process.execPath, args: ['-e', script], ...options });
  t.after(() => host.close()); return host;
}
test('loopback Connector normalization reaches subprocess Fast and publishes only committed outputs', async t => {
  const outputs = [], pending = [];
  const host = hostHarness(t, nativeStub, { onOutput: x => outputs.push(x), traceLimit: 1 });
  await host.boot();
  const connector = new EventEmitter();
  connector.routes = new Map([['h_test', { server: 'loopback', generation: 1 }]]);
  const binding = bindFsfEvents({ connector, server: 'loopback', body: 'h_test', owner: 'p_owner',
    userSource: 'hub:' + 'e'.repeat(64), worldSource: 'surface:' + 'a'.repeat(64),
    deliver: e => pending.push(host.deliver(e)) });
  t.after(() => binding.close());
  connector.emit('notification', { server: 'loopback', message: { method: 'body.appeared', params: { body: 'h_test', seq: 1, data: { owner: { player: 'p_owner' } } } } });
  await Promise.all(pending); // Finish initial world observation before owner input.
  connector.emit('notification', { server: 'loopback', message: { method: 'mc.heard', params: { body: 'h_test', seq: 2, data: { player: 'p_owner', text: 'a novel task' } } } });
  await Promise.all(pending);
  assert.equal(outputs.at(-1).type, 'slow.route');
  assert.equal(outputs.at(-1).action.args.event.kind, 'user.request');
  assert.equal(outputs.at(-1).action.args.event.payload.intent, 'a novel task');
  assert.equal(host.trace().length, 1);
  const trace = host.trace(); trace[0].actions.length = 0;
  assert.equal(host.trace()[0].actions.length, 1);
});
test('revision mismatch and provisional guest output fail closed', async t => {
  const wrong = nativeStub.replaceAll(COGLET_REVISION, 'wrong');
  const host = hostHarness(t, wrong);
  await assert.rejects(host.boot(), /revision/);
  assert.equal(host.process.closed, true);
  const outputs = [];
  const provisional = hostHarness(t, nativeStub.replace("status:'committed'", "status:'aborted'"), { onOutput: x => outputs.push(x) });
  await provisional.boot();
  await assert.rejects(provisional.deliver({ kind: 'user.request', seq: 1, logical_time: 1 }), /committed/);
  assert.deepEqual(outputs, []);
  assert.equal(provisional.process.closed, true);
});
test('pending async delivery refuses overlap without enqueuing or replay', async t => {
  let release, entered;
  const held = new Promise(resolve => { release = resolve; });
  const started = new Promise(resolve => { entered = resolve; });
  const host = hostHarness(t, nativeStub, { onOutput: async () => { entered(); await held; } });
  await host.boot();
  const event = { kind: 'user.request', seq: 1, logical_time: 1 };
  const first = host.deliver(event);
  await started;
  await assert.rejects(host.deliver({ ...event, seq: 2 }), /busy/);
  assert.equal(host.trace().length, 1);
  release();
  await first;
  await host.deliver({ ...event, seq: 3 });
  assert.equal(host.trace().length, 2);
});

test('async delivery refusal fences later committed outputs', async t => {
  const outputs = [];
  const script = nativeStub.replace("actions:[{", "actions:[{id:'2'.repeat(32),capability:'slow.route',args:{}},{");
  const host = hostHarness(t, script, { onOutput: async output => {
    outputs.push(output);
    await new Promise(resolve => setImmediate(resolve));
    throw Error('receipt uncertain');
  } });
  await host.boot();
  await assert.rejects(host.deliver({ kind: 'user.request', seq: 1, logical_time: 1 }), /receipt uncertain/);
  assert.equal(outputs.length, 1);
  assert.equal(host.process.closed, true);
  await assert.rejects(host.deliver({ kind: 'user.request', seq: 2, logical_time: 2 }), /not booted/);
});

test('native refusal identifies the failing guest event without exposing its payload', async t => {
  const script = nativeStub.replace("ok:true,result", "ok:r.op==='boot',error:'deadline_exceeded',result");
  const host = hostHarness(t, script);
  await host.boot();
  const input = { kind: 'slow.step', seq: 5, logical_time: 5, payload: { private: 'owner text' } };
  await assert.rejects(host.event('fast', input), error => {
    assert.match(error.message, /native fast event slow.step \(seq 5\) refused: deadline_exceeded/);
    assert.equal(error.cause.message, 'deadline_exceeded');
    assert.ok(!error.message.includes('owner text'));
    return true;
  });
  assert.equal(host.process.closed, true);
  assert.deepEqual(host.trace(), []);
  await assert.rejects(host.event('fast', input), /not booted/);
});

const factoryStub = nativeStub.replace("r.op==='boot'?", "r.op==='command'?{owner:'coglet:'+'f'.repeat(64),request:r.command.request??{},state:'queued',completion:null,failure:null}:r.op==='boot'?");
test('Factory commands expose retained records without body output or mutable trace aliases', async t => {
  const outputs = [];
  const host = hostHarness(t, factoryStub, { onOutput: x => outputs.push(x) });
  await assert.rejects(host.command('a'.repeat(32), { op: 'result' }), /not booted/);
  await host.boot();
  await assert.rejects(host.command('bad', { op: 'result' }), /invalid/);
  const command = { op: 'submit', request: { goal: 'missing capability' } };
  const pending = host.command('a'.repeat(32), command);
  command.request.goal = 'mutated';
  await assert.rejects(host.deliver({ kind: 'user.request', seq: 1, logical_time: 1 }), /busy/);
  const record = await pending;
  assert.equal(record.request.goal, 'missing capability');
  assert.equal(record.state, 'queued');
  assert.equal(record.completion, null);
  record.request.goal = 'aliased';
  const trace = host.trace();
  assert.equal(trace[0].guest, 'factory');
  assert.equal(trace[0].record.request.goal, 'missing capability');
  trace[0].record.state = 'done';
  assert.equal(host.trace()[0].record.state, 'queued');
  assert.deepEqual(outputs, [], 'Factory never receives a body dispatch path');
});
test('Factory malformed and refused responses close the same shared session', async t => {
  for (const script of [factoryStub.replace("state:'queued'", "state:'invented'"),
    factoryStub.replace('ok:true,result', "ok:r.op!=='command',error:'denied',result")]) {
    const host = hostHarness(t, script);
    await host.boot();
    await assert.rejects(host.command('a'.repeat(32), { op: 'result' }), /Factory command refused/);
    assert.equal(host.process.closed, true);
    assert.deepEqual(host.trace(), []);
    await assert.rejects(host.deliver({ kind: 'user.request', seq: 1, logical_time: 1 }), /not booted/);
  }
});

test('reentrant close fences remaining committed outputs', async t => {
  const outputs = [];
  const script = nativeStub.replace("actions:[{", "actions:[{id:'2'.repeat(32),capability:'slow.route',args:{}},{");
  const host = hostHarness(t, script, { onOutput: x => { outputs.push(x); host.close(); } });
  await host.boot();
  await assert.rejects(host.deliver({ kind: 'user.request', seq: 1, logical_time: 1 }), /closed/);
  assert.equal(outputs.length, 1);
});
