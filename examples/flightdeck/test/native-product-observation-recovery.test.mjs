import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { COGLET_REVISION } from '../coglet-host.mjs';
import { NativeProduct, NATIVE_PRODUCT_SOURCES as sources } from '../native-product.mjs';

function fixture(t, fail, {failKind, stopConfirmed = true, gate} = {}) {
  const connector = new EventEmitter(), events = [], stops = [];
  connector.routes = new Map([['h_pip', {server:'paper',generation:1}]]);
  connector.act = async (op, body, args, options) => {
    assert.equal(options.admit()(), true);
    stops.push(op);
    return stopConfirmed ? {source:'adapter',result:{status:'done',code:'stopped'}} : {source:'connector',result:{status:'timed_out',code:'deadline'}};
  };
  let broken = !!fail, resets = 0;
  const product = new NativeProduct({connector,server:'paper',body:'h_pip',owner:'p_owner',
    modelPort:{dispatch(){assert.fail('unexpected model');}},
    createHost: () => ({boot:async()=>{},close(){},trace:()=>events,
      async event(guest,event) { events.push(event); if (gate && event.kind === 'world.observation') await gate; if(broken && (!failKind || event.kind === failKind)) throw Error(fail); },
      async resetProduct() { assert.deepEqual(stops,['mc.stop']); broken=false; resets++; },
    })});
  product.notification({server:'paper',message:{method:'body.appeared',params:{body:'h_pip',data:{owner:{player:'p_owner',online:true}}}}});
  t.after(()=>product.close());
  const observe = (seq, x=1) => product.deliver({source:sources.world,kind:'world.observation',seq,
    correlation_id:'1'.repeat(32),payload:{state:{wire_json:JSON.stringify({jsonrpc:'2.0',method:'mc.state',
      params:{body:'h_pip',seq,timestamp:seq,data:{pos:{x,y:70,z:2},owner:{player:'p_owner',online:true,pos:{x:4,y:70,z:2},snapshot:{captured_at:seq,pos:{x:4,y:70,z:2}}}}}})}}});
  return {product,events,stops,observe,resets:()=>resets};
}

test('600 unchanged 1Hz envelopes journal one observation, changed position reaches policy', async t => {
  const f=fixture(t);
  for(let seq=1;seq<=600;seq++) await f.observe(seq);
  assert.equal(f.events.length,1);
  assert.equal(JSON.parse(f.product.observation).params.seq,600);
  await f.observe(601,2);
  assert.equal(f.events.length,2);
  await f.product.chat('Hello');
  assert.deepEqual(f.events.map(e=>e.kind),['world.observation','world.observation','user.request']);
});

test('turn boundary reuses fresh deduplicated wire and refreshes stale wire', async t => {
  const f=fixture(t);
  await f.observe(1);
  await f.observe(2);
  assert.equal(f.events.length,1);
  await f.product.chat('Hello');
  assert.deepEqual(f.events.map(e=>e.kind),['world.observation','user.request']);
  f.product.observationCommittedAt -= 2001;
  await f.product.chat('Hello again');
  assert.deepEqual(f.events.map(e=>e.kind),['world.observation','user.request','world.observation','user.request']);
  assert.equal(JSON.parse(f.events[2].payload.wire_json).params.seq,2);
});

test('chat waiting behind a failing observation does not close the recoverable product', async t => {
  let release; const gate = new Promise(resolve=>{release=resolve;});
  const f=fixture(t,'coglet deadline; effects uncertain',{gate});
  const observed=assert.rejects(f.observe(1), /deadline/);
  const chat=assert.rejects(f.product.chat('Hello'), /recovery Stop/);
  release();
  await Promise.all([observed,chat]);
  assert.equal(f.product.closed,false);
  assert.equal(f.product.busy,false);
  assert.equal((await f.product.pause()).paused,true);
  await f.product.chat('Fresh request');
  assert.equal(f.events.at(-1).kind,'user.request');
});

test('unconfirmed Paper Stop cannot reset a failed guest', async t => {
  const f=fixture(t,'coglet deadline; effects uncertain',{stopConfirmed:false});
  await assert.rejects(f.observe(1), /deadline/);
  assert.equal((await f.product.pause()).paused,false);
  assert.equal(f.resets(),0);
});

test('host.cancel reconciliation error is recovered within the same Stop', async t => {
  const f=fixture(t,'recovered pending guest events require explicit reconciliation',{failKind:'host.cancel'});
  await f.observe(1);
  assert.equal((await f.product.pause()).paused,true);
  assert.equal(f.resets(),1);
  await f.product.chat('Fresh request');
  assert.equal(f.events.at(-1).kind,'user.request');
});

for(const error of ['recovered pending guest events require explicit reconciliation; no implicit replay','coglet deadline; effects uncertain']) {
  test('Stop explicitly recovers '+error, async t => {
    const f=fixture(t,error);
    await assert.rejects(f.observe(1), /recovered pending|coglet deadline/);
    assert.equal(f.product.closed,false);
    assert.equal(f.product.needsRecovery,true);
    await f.product.deliver({source:sources.world,kind:'world.surprise',seq:2, correlation_id:'1'.repeat(32),
      payload:{reason:'blocked',key:'old-mission'}});
    assert.equal(f.product.pendingSurprises.length,1);
    assert.equal((await f.product.pause()).paused,true);
    assert.equal(f.product.pendingSurprises.length,0);
    assert.equal(f.resets(),1);
    assert.equal(f.product.busy,false);
    assert.equal(f.product.needsRecovery,false);
    await f.product.chat('Fresh request');
    assert.equal(f.events.at(-1).kind,'user.request');
  });
}

for (const failure of ['refusal', 'deadline']) test(`a real companion process ${failure} allows recovery after confirmed Paper Stop`, async t => {
  const connector = new EventEmitter();
  const route = { server: 'paper', generation: 1 };
  connector.routes = new Map([['h_pip', route]]);
  const stops = [];
  connector.act = async (op, body, args, options) => {
    assert.equal(options.admit()(), true);
    stops.push(op);
    return { source: 'adapter', result: { status: 'done', code: 'stopped' } };
  };
  const script = `
    const { createInterface } = require('node:readline');
    createInterface({ input: process.stdin }).on('line', line => {
      const { id, op } = JSON.parse(line);
      if (${JSON.stringify(failure)} === 'deadline' && op === 'event') return;
      console.log(JSON.stringify({ id, ok: op !== 'event',
        result: { revision: ${JSON.stringify(COGLET_REVISION)}, state: 'ready' },
        error: 'recovered pending guest events' }));
    });
  `;
  const product = new NativeProduct({ connector, server: 'paper', body: 'h_pip', owner: 'p_owner',
    modelPort: { dispatch() { assert.fail('unexpected model'); } },
    stateRoot: '/unused', bin: process.execPath, args: ['-e', script], timeoutMs: 300 });
  t.after(() => product.close());
  await product.boot();
  connector.emit('notification', { server: 'paper', message: { method: 'body.appeared',
    params: { body: 'h_pip', data: { owner: { player: 'p_owner', online: true } } } } });
  const refused = product.host.process;
  await assert.rejects(product.chat('Hello'), /recovered pending guest events|coglet deadline/);
  await refused.exited;
  assert.equal(product.closed, false);
  assert.equal(product.needsRecovery, true);
  assert.equal(product.host.ready, false);

  assert.equal((await product.pause()).paused, true);
  assert.deepEqual(stops, ['mc.stop']);
  assert.equal(product.closed, false);
  assert.equal(product.needsRecovery, false);
  assert.equal(product.host.ready, true);
  assert.notEqual(product.host.process, refused);

  product.host.process.child.kill();
  await product.host.process.exited;
  assert.equal(product.closed, true);
});
