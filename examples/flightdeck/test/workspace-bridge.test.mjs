import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mountDaemonDeck } from '../coglet-router.mjs';
import { createWorkspaceBridge } from '../../macos-app/workspace-bridge.mjs';

function suspendedDeck() {
  const nodes = new Map(), listeners = {}, receipts = [], frames = new Map(), lifecycle = {};
  let serial = 0, closed = false;
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, { value: '', textContent: '', addEventListener() {} });
    return nodes.get(id);
  };
  const window = { crypto: { randomUUID }, addEventListener(k, f) { lifecycle[k] = f; },
    requestAnimationFrame(fn) { frames.set(++serial, fn); return serial; },
    cancelAnimationFrame(id) { frames.delete(id); },
    EventSource: class { addEventListener(k, f) { listeners[k] = f; } close() { closed = true; } },
    webkit: { messageHandlers: { craftmaxWorkspace: { postMessage(v) { receipts.push(v); } } } } };
  const deck = mountDaemonDeck({ window, document: { getElementById: node },
    fetch: async () => { throw Error('No commands or retries expected'); },
    telemetry: () => ({ update() {}, ingest() {}, reset() {}, flush() {}, cancel() {} }),
    views: () => ({ ingestEvent() {}, ingestSnapshot() {}, reset() {}, flushAll() {} }),
    settings: () => ({ invalidate() {} }), kb() {} });
  const emit = (type, data) => listeners[type]({ data: JSON.stringify(data) });
  return { deck, node, receipts, frames, lifecycle, emit, get closed() { return closed; },
    flush() { const work = [...frames.values()]; frames.clear(); for (const fn of work) fn(); } };
}

const delivery = message => JSON.stringify([message.id, message.text]);
const rendered = fixture => fixture.receipts.filter(v => v.type === 'rendered').map(v => v.id);

test('suspended frames acknowledge only retained DOM entries across bursts, reset and disposal', () => {
  const f = suspendedDeck();
  const burst = (prefix, count) => {
    const messages = Array.from({ length: count }, (_, i) => ({
      role: 'user', id: `${prefix}-${i}`, text: `${prefix} message ${i}`,
      unused_payload: 'x'.repeat(4096),
    }));
    for (const data of messages) f.emit('chat', { type: 'chat', data });
    assert.equal(f.deck.panels.chat.length, 128);
    assert.equal(f.frames.size, 1, 'one withheld frame regardless of burst size');
    return messages;
  };
  for (const [prefix, count] of [['first', 129], ['sustained', 4096], ['again', 257]]) {
    const messages = burst(prefix, count), before = rendered(f).length;
    f.flush();
    const observed = rendered(f).slice(before);
    assert.ok(!observed.includes(delivery(messages[0])), 'evicted message was never inserted');
    assert.deepEqual(observed, messages.slice(-128).map(delivery));
    assert.equal(f.node('chat').textContent, messages.slice(-128).map(v => v.text).join('\n'));
    assert.equal(f.deck.pendingDeliveryCount, 0);
    f.flush();
    assert.equal(rendered(f).length, before + 128, 'no repeated delivery on an empty flush');
    burst(`${prefix}-bounded`, count);
    assert.equal(f.deck.pendingDeliveryCount, 128, 'pending retained workload stays bounded');
    f.flush();
  }
  burst('obsolete', 129);
  const staleFrame = [...f.frames.values()][0], beforeReset = rendered(f).length;
  f.emit('snapshot', { pid: 123, sequence: 0, retention: { scope: 'daemon_process', per_panel: 128 },
    panels: { memory: [], spend: [], 'build-plan': [], chat: [] } });
  assert.equal(f.deck.pendingDeliveryCount, 0);
  staleFrame(); f.flush();
  assert.equal(rendered(f).length, beforeReset, 'reset drops obsolete deliveries');
  const steering = ['go left', 'go right'].map(text => ({ role: 'user', id: 'same-turn', text }));
  for (const data of steering) f.emit('chat', { type: 'chat', data });
  assert.equal(f.deck.pendingDeliveryCount, 2);
  f.flush();
  assert.deepEqual(rendered(f).slice(-2), steering.map(delivery), 'turn ID alone is not delivery identity');
  assert.equal(f.node('chat').textContent, 'go left\ngo right');
  burst('disposed', 129);
  const disposedFrame = [...f.frames.values()][0], beforeDispose = rendered(f).length;
  f.lifecycle.pagehide();
  assert.equal(f.closed, true);
  assert.equal(f.deck.pendingDeliveryCount, 0);
  disposedFrame(); f.flush();
  assert.equal(rendered(f).length, beforeDispose, 'disposed frames cannot invent delivery');
});

test('speech entries evict pending user delivery just like user chat entries', () => {
  const f = suspendedDeck();
  f.emit('chat', { type: 'chat', data: { id: 'evicted', role: 'user', text: 'old' } });
  for (let i = 0; i < 128; i++) f.emit('action', { type: 'action',
    data: { capability: 'face.say', args: { text: `speech ${i}` } } });
  f.flush();
  assert.deepEqual(rendered(f), []);
  assert.equal(f.deck.panels.chat.length, 128);
});

test('resident UI acknowledges real DOM insertion, late admission and reconnect without resending', async () => {
  const nodes = new Map(), listeners = {}, receipts = [], posts = [];
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, {value:'', textContent:'', handlers:{}, addEventListener(k,f){this.handlers[k]=f;}});
    return nodes.get(id);
  };
  let admit, frame;
  const window = {crypto:{randomUUID}, addEventListener(){},
    requestAnimationFrame(fn){frame=fn;return 1;}, cancelAnimationFrame(){frame=null;},
    EventSource:class {addEventListener(k,f){listeners[k]=f;} close(){}},
    webkit:{messageHandlers:{craftmaxWorkspace:{postMessage(v){receipts.push(v);}}}}};
  mountDaemonDeck({window,document:{getElementById:node},mountVoice:()=>({cancel(){},reply(){}}),
    fetch:(_,options)=>{posts.push(JSON.parse(options.body));return new Promise(resolve=>{admit=()=>resolve({ok:true,json:async()=>({ok:true})});});}});
  node('input-kind').value='chat'; node('input').value='hello';
  node('chat-form').handlers.submit({preventDefault(){}});
  const turn=posts[0].turn;
  const id=JSON.stringify([turn,'hello']), steering=JSON.stringify([turn,'go left']);
  listeners.chat({data:JSON.stringify({type:'chat',data:{id:turn,role:'user',text:'hello'},sequence:1})});
  assert.notEqual(node('chat').textContent,'hello');
  assert.equal(receipts.at(-1).type,'admitted','SSE receipt is not DOM delivery before animation frame');
  frame();
  assert.equal(node('chat').textContent,'hello');
  assert.deepEqual(receipts.slice(-2),[{type:'admitted',id},{type:'rendered',id}]);
  admit(); await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(receipts.slice(-2),[{type:'admitted',id},{type:'rendered',id}], 'late HTTP admission remains rendered');
  node('input-kind').value='steer'; node('input').value='go left';
  node('chat-form').handlers.submit({preventDefault(){}});
  assert.equal(posts[1].turn,turn,'steering intentionally reuses the active turn');
  admit(); await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(receipts.at(-1),{type:'admitted',id:steering},'original chat render cannot acknowledge steering');
  listeners.chat({data:JSON.stringify({type:'chat',data:{id:turn,role:'user',text:'go left'},sequence:2})});
  assert.deepEqual(receipts.at(-1),{type:'admitted',id:steering},'steer SSE still waits for DOM insertion');
  frame();
  assert.deepEqual(receipts.at(-1),{type:'rendered',id:steering});
  // Native pending commands must not be cleared by an old snapshot on this turn.
  const pending=new Set([steering]);
  createWorkspaceBridge({webkit:{messageHandlers:{craftmaxWorkspace:{postMessage(v){
    if(v.type==='rendered')pending.delete(v.id);
  }}}}}).rendered({id:turn,role:'user',text:'hello'});
  assert.equal(pending.has(steering),true,'old original render cannot clear pending steering');
  listeners.error(); assert.equal(receipts.at(-1).type,'lost');
  const snapshot={pid:123,sequence:2,retention:{scope:'daemon_process',per_panel:128},panels:{memory:[],spend:[],'build-plan':[],chat:[{data:{id:turn,role:'user',text:'hello'}}]}};
  listeners.snapshot({data:JSON.stringify(snapshot)});
  assert.equal(posts.length,2,'snapshot hydrates DOM, never replays the command');
  assert.equal(node('chat').textContent,'hello');
  listeners['workspace.health']({data:JSON.stringify({status:{connected:false}})});
  assert.equal(receipts.at(-1).type,'health');
  listeners['fabric.disconnected']({data:JSON.stringify({type:'fabric.disconnected',data:{}})});
  assert.equal(receipts.at(-1).type,'lost');
});
