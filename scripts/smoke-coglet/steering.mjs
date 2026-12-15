import assert from 'node:assert/strict';
import { until } from './stack.mjs';

// Real guest/Deck/SSE/DOM; deterministic planner and held adapter response.
export async function steeringSmoke(stack, { deck }) {
  assert.equal(stack.mode, 'mock', 'deterministic held-op steering scenario');
  let release, entered = false, calls = 0;
  const held = new Promise(resolve => { release = resolve; });
  const respond = stack.world.respond.bind(stack.world);
  stack.world.respond = async message => {
    if (message.method === 'mc.query' && message.params?.args?.what === 'ground' && !entered) { entered = true; await held; }
    return respond(message);
  };
  const adjustment = 'That park is way too small. Make it five times larger.';
  const prompts = [];
  stack.planner.dispatch = async message => {
    if (message.payload.purpose === 'native-fast-concierge') {
      const text = JSON.parse(message.payload.prompt).request.intent;
      return { kind: 'llm.reply', correlation_id: message.correlation_id, payload: { reply: {
        face_reply: { kind: 'ack', text: 'Got it.' }, route_slow: { mode: text === adjustment ? 'steer' : 'start', intent: text, context_hint: '' },
      } } };
    }
    const prompt = JSON.parse(message.payload.prompt); prompts.push(prompt);
    const decision = ++calls === 1
      ? { action: null, actions: [{ skill: 'query', args_json: '{"what":"ground"}' },
          { skill: 'query', args_json: '{"what":"inventory"}' }] }
      : { action: null, disposition: 'done', reply: 'I will use the larger park plan.' };
    return { kind: 'llm.reply', correlation_id: message.correlation_id, payload: { reply: decision } };
  };
  try {
    assert.equal((await stack.post('/api/chat', { text: 'Build a town square with a park' })).status, 200);
    await until(() => entered, 'in-flight adapter query');
    const admitted = await stack.post('/api/chat', { text: adjustment });
    assert.equal(admitted.status, 200, JSON.stringify(admitted.data));
    assert.equal(admitted.data.steering, true);
    const o = await stack.overview();
    assert.equal(o.status.busy, true, 'old op still held');
    assert.ok(o.chat.some(m => m.text === adjustment && m.steering === true), 'immediate Flightdeck chat');
    await deck.page.locator('#chat-list').getByText(adjustment, { exact: true }).waitFor({ timeout: 5000 });
    await deck.page.locator('.steering-badge').getByText('steering', { exact: true }).waitFor({ timeout: 5000 });
    release();
    await until(async () => !(await stack.overview()).status.busy, 'steered turn settles');
    assert.equal(prompts.length, 2, `one replan after in-flight receipt: ${JSON.stringify(await stack.overview())}`);
    assert.ok(prompts[1].owner_request.includes(adjustment));
    assert.ok(prompts[1].recent_timeline.entries.some(e => e.text.includes(adjustment)), 'memory/timeline steering');
    assert.ok(!stack.world.ops.some(o => o.op === 'mc.query' && o.args?.what === 'inventory'), 'remaining batch cancelled');
  } finally { release(); }
}
