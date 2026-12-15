import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nativeDeck } from '../native-deck.mjs';
const tick = () => new Promise(setImmediate);
async function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'concierge-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const connector = new EventEmitter(), events = [], requests = [], calls = [], errors = [], hudTurns = [];
  connector.routes = new Map([['h_pip', { server: 'paper', generation: 1 }]]);
  connector.act = async (op, body, args) => {
    calls.push(op);
    return { source: 'adapter', result: { status: 'done', code: 'shown', evidence: { shown: args.text } } };
  };
  let release, reject;
  const slow = new Promise((resolve, fail) => { release = resolve; reject = fail; });
  const sidecar = { thread: 'fast', view: {}, shown(data) { events.push(['shown',data]); }, emit(type,data) { events.push([type,data]); }, projectPresence() {}, error(e) { errors.push(e); } };
  const deck = await nativeDeck({ env: { LLM_MODEL: 'test' }, directory, connector, owner: 'p_owner', body: 'h_pip',
    sidecar,
    createHud: () => ({syncHud(){},invalidate(){},thinking(){},admitTurn(turn,text){hudTurns.push({turn,text});},close(){}}),
    modelPort: { dispatch: async (message, options={}) => {
      // Node timers can wake just before their nominal delay; measure the
      // lower bound that this fixture asks the ledger to preserve.
      const started = performance.now();
      while (performance.now() - started < 20) {
        await new Promise(resolve=>setTimeout(resolve,2));
      }
      options.onMetrics?.({llm_ttft_ms:10,prompt_tokens:30,cached_tokens:10});
      assert.equal(message.payload.purpose, 'native-fast-concierge');
      assert.equal(message.payload.reasoningEffort, 'low');
      const text = JSON.parse(message.payload.prompt).request.intent;
      return reply(/working on/.test(text) ? { face_reply:{kind:'status',text:'Building your house.'} }
        : { face_reply:{kind:'ack',text:'Got it!'}, route_slow: { mode: 'start', intent: text,context_hint:'' } });
    } },
    createHost: () => ({ boot: async () => {}, close() {}, trace: () => [],
      async event(guest, event) { if (event.kind === 'user.request' || event.kind === 'user.steer') { requests.push(event); await slow; } } }),
  });
  t.after(async () => { release(); await deck.close(); });
  connector.emit('notification', { server: 'paper', message: { method: 'body.appeared', params: { body: 'h_pip', seq: 1, data: { name: 'Pip', owner: { player: 'p_owner', online: true } } } } });
  await tick();
  return { deck, sidecar, connector, calls, events, requests, release, reject, errors, hudTurns };
}
for(const failed of [false,true])test('steering receipt settles with active Slow job '+(failed?'failure':'completion'),async t=>{
 const f=await fixture(t);
 // Refused Fast replies intentionally leave first_reply absent.
 f.connector.act=async()=>({source:'adapter',result:{status:'rejected',code:'moderation_blocked'}});
 const first=await f.deck.controls.chat('Build a house');
 for(let i=0;i<100 && !f.requests.length;i++)await tick();
 assert.equal(f.requests[0]?.kind,'user.request');
 const steer=await f.deck.controls.chat('Use stone');
 for(let i=0;i<100 && !f.sidecar.latency.turns.get(steer.id)?.job_id;i++)await tick();
 assert.equal(f.sidecar.latency.turns.get(steer.id).job_id,first.id);
 assert.equal(f.sidecar.latency.turns.get(steer.id).settled_at,undefined);
 failed?f.reject(Error('Slow failed')):f.release();
 for(let i=0;i<100 && !f.sidecar.latency.turns.get(steer.id)?.settled_at;i++)await tick();
 await f.sidecar.latency.tail;
 const row=f.sidecar.latency.turns.get(steer.id);
 assert.ok(Number.isFinite(row.settled_at));assert.equal(row.outcome,failed?'failed':'settled');
 assert.equal(row.submit_to_first_reply_ms,null);
 assert.ok(f.events.some(([type,data])=>type==='turn.latency' && data.id===steer.id && data.settled_at));
});
const reply = decision => ({ kind: 'llm.reply', payload: { reply: decision } });
test('review: rejected reply must not populate first-reply latency', async t => {
 const f=await fixture(t);
 f.connector.act=async()=>({source:'adapter',result:{status:'rejected',code:'moderation_blocked'}});
 const result=await f.deck.controls.chat('Tell me about the house');
 await f.sidecar.latency.tail;
 const row=f.events.filter(([type,data])=>type==='turn.latency' && data.id===result.id).at(-1)[1];
 assert.equal(row.submit_to_first_reply_ms,null);
});
test('review: Fast-only model metrics must reach turn ledger', async t => {
 const f=await fixture(t);
 const result=await f.deck.controls.chat('Tell me about the house');
 await f.sidecar.latency.tail;
 const row=f.events.filter(([type,data])=>type==='turn.latency' && data.id===result.id).at(-1)[1];
 assert.ok(row.llm_total_ms>=20);
 assert.equal(row.llm_ttft_ms,10);
 assert.equal(row.prompt_tokens,30);
 assert.equal(row.cached_tokens,10);
 assert.ok(Number.isFinite(row.preflight_ms));
});
test('slow concierge handoff keeps its internal suffix out of HUD admission',async t=>{
 const f=await fixture(t), text='Build a unicorn sculpture.';
 await f.deck.controls.chat(text,{},'voice-one');
 for(let i=0;i<10 && !f.requests.length;i++)await tick();
 assert.ok(f.requests.length,'slow handoff reached guest');
 assert.ok(f.hudTurns.length>=2,'fast and slow paths both admitted the voice turn');
 assert.ok(f.hudTurns.every(row=>row.text===text));
 assert.ok(f.hudTurns.every(row=>!row.text.includes('[Fast concierge')));
});
