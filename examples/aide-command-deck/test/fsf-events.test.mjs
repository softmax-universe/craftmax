import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { bindFsfEvents } from '../fsf-events.mjs';
import { Connector } from '../../../connector/index.mjs';
import { endpoint, until } from '../../../connector/test/endpoint.mjs';

const example = name => JSON.parse(readFileSync(new URL(`../../../spec/v0.1/examples/valid/event.${name}.json`, import.meta.url))).message;
const appeared = example('body.appeared'), heard = example('mc.heard');
const body = appeared.params.body, owner = appeared.params.data.owner.player;
const userSource = 'surface:'+'a'.repeat(64), worldSource = 'surface:'+'b'.repeat(64);
function fixture(deliver) {
  const connector = new EventEmitter(); connector.routes = new Map();
  connector.routes.set(body, { server: 'paper', generation: 1 });
  const events = [];
  const binding = bindFsfEvents({connector, server:'paper', body, owner, userSource, worldSource,
    deliver: deliver ?? (event => events.push(event))});
  const send = (message, server='paper') => connector.emit('notification', {server, message});
  return {connector, events, binding, send};
}
test('real Connector socket routes authenticated owner chat and surprises without dispatching actions', {timeout:1900}, async t => {
  const start = performance.now();
  const e = await endpoint(t, {id:'paper',bodies:[body]});
  const connector = new Connector({servers:[e.config]});
  const events=[];
  const binding=bindFsfEvents({connector,server:'paper',body,owner,userSource,worldSource,deliver:event=>events.push(event)});
  t.after(()=>{binding.close();connector.stop();});
  connector.start();
  await until(()=>events.length===1, 800);
  e.latest.send(JSON.stringify(withSeq(heard, ++e.latest.seq, {text:'stop'})));
  await until(()=>events.length===2, 800);
  assert.equal(events[1].kind,'user.request');
  assert.equal(events[1].payload.intent,'stop');
  const stuck = withSeq(example('mc.stuck'), ++e.latest.seq);
  e.latest.send(JSON.stringify(stuck));
  await until(()=>events.length===3, 800);
  assert.equal(events[2].kind, 'world.surprise');
  assert.equal(events[2].source, worldSource);
  assert.deepEqual(events[2].payload, { reason: stuck.params.data.reason, key: stuck.params.data.task });
  assert.equal(e.applications.length,0); // ingress alone is not action authority
  e.gone(e.latest,body);
  await until(()=>events.length===4, 800);
  assert.equal(events[3].payload.state.method,'body.gone');
  assert.ok(performance.now()-start < 2000);
});

const withSeq = (message, seq, data={}) => ({...message, params:{...message.params, seq, data:{...message.params.data,...data}}});

test('Connector notifications reach Fast ingress once, preserving text and fractional wire data', () => {
  const f = fixture();
  const start = performance.now();
  f.send(appeared);
  f.send(withSeq(heard, 2, {text:'stop'}));
  f.send(withSeq(heard, 3, {text:'build a small house'}));
  f.send(withSeq(appeared, 4, {pos:{x:8.125,y:78,z:8.75}}));
  assert.deepEqual(f.events.map(e => e.kind), ['world.observation','user.request','user.request','world.observation']);
  assert.deepEqual(f.events.map(e => e.source), [worldSource,userSource,userSource,worldSource]);
  assert.deepEqual(f.events.map(e => e.seq), [1,2,3,4]);
  assert.equal(f.events[1].payload.intent, 'stop');
  assert.equal(f.events[2].payload.intent, 'build a small house');
  assert.equal(JSON.parse(f.events[3].payload.state.wire_json).params.data.pos.x, 8.125);
  for (const e of f.events) {
    assert.match(e.correlation_id, /^[0-9a-f]{32}$/);
    assert.equal(e.logical_time, e.seq);
  }
  assert.equal(new Set(f.events.map(e => e.correlation_id)).size, 4);
  // Normalization only: this is not native Fast/Slow execution or Paper latency.
  assert.ok(performance.now() - start < 2000);
  f.binding.close();
  assert.equal(f.connector.listenerCount('notification'), 0);
  assert.equal(f.connector.listenerCount('transport-closed'), 0);
});

test('foreign, stale, unannounced and replaced ownership cannot enter the pinned ingress', () => {
  const f = fixture();
  f.send(withSeq(heard, 1));
  f.send(appeared, 'foreign');
  f.send({...appeared,params:{...appeared.params,body:'h_foreign'}});
  assert.equal(f.events.length, 0);
  f.send(withSeq(appeared, 2));
  f.send(withSeq(heard, 3, {player:'p_foreign'}));
  f.send(withSeq(heard, 4)); f.send(withSeq(heard, 4)); f.send(withSeq(heard, 3));
  assert.equal(f.events.length, 2);
  f.send(withSeq(appeared, 5, {owner:{...appeared.params.data.owner,player:'p_foreign'}}));
  f.send(withSeq(heard, 6));
  assert.equal(f.events.length, 2);
  f.binding.close(); f.send(withSeq(appeared, 7));
  assert.equal(f.events.length, 2);
});

test('authoritative state owner replacement revokes chat until fresh matching appearance', () => {
  const f = fixture(); f.send(appeared);
  const state = (seq, player) => ({jsonrpc:'2.0',method:'mc.state',params:{body,seq,data:{owner:{player}}}});
  f.send(state(2, 'p_foreign'));
  f.send(withSeq(heard, 3));
  f.send(state(4, owner)); // state is not appearance authority
  f.send(withSeq(heard, 5));
  assert.equal(f.events.length, 1);
  f.send(withSeq(appeared, 6));
  f.send(withSeq(heard, 7));
  assert.equal(f.events.length, 3);
  assert.equal(f.events[2].kind, 'user.request');
  f.binding.close();
});

test('disconnect/gone revoke ingress; reconnect needs fresh appearance and keeps source sequence', () => {
  const f = fixture(); f.send(appeared);
  f.connector.emit('transport-closed', {server:'paper',generation:1});
  f.send(withSeq(heard, 2)); assert.equal(f.events.length, 1);
  f.connector.routes.set(body,{server:'paper',generation:2});
  f.send(withSeq(heard, 1)); assert.equal(f.events.length, 1);
  f.send(withSeq(appeared, 2));
  f.connector.emit('transport-closed', {server:'paper',generation:1}); // old close cannot revoke successor
  f.send(withSeq(heard, 3));
  f.connector.routes.delete(body);
  f.send({jsonrpc:'2.0',method:'body.gone',params:{body,seq:4,data:{reason:'unloaded'}}});
  f.send(withSeq(heard, 5));
  assert.deepEqual(f.events.map(e=>e.seq), [1,2,3,4]);
  f.binding.close();
});

test('uncertain synchronous delivery closes without replay; configuration rejects ambiguous sources', () => {
  let calls=0;
  const f=fixture(()=>{ calls++; throw Error('sink failed'); });
  assert.throws(()=>f.send(appeared), /sink failed/);
  f.send(appeared); assert.equal(calls,1);
  assert.equal(f.connector.listenerCount('notification'),0);
  assert.throws(()=>bindFsfEvents({connector:f.connector,server:'paper',body,owner,
    userSource,worldSource:userSource,deliver(){}}), /configuration/);
});
