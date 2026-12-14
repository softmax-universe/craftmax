import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { withHttp } from './stack.mjs';

test('say waits for its own Slow mission, not an idle Fast acknowledgement or older goal', async t => {
  let posted = false, polls = 0;
  const goal = (id, status) => ({ id: `goal-${id}`, status });
  const server = createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.method === 'POST') {
      posted = true;
      res.end(JSON.stringify({ accepted: true, id: 'new-turn' }));
      return;
    }
    if (!posted) { res.end(JSON.stringify({ chat: [] })); return; }
    polls++;
    // Reproduce the actual handoff window, then an in-flight action, then completion.
    const active_goal = polls < 3 ? goal('previous-turn', 'done') : goal('new-turn', polls < 5 ? 'active' : 'done');
    res.end(JSON.stringify({ status: { busy: polls === 4 }, chat: [{ role: 'cogent', text: 'On it.', message_id: 'new-turn' }],
      goals: [active_goal], native: { slow_loop: { active_goal: { title: 'build two houses', status: active_goal.status } } } }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const stack = withHttp({ origin: `http://127.0.0.1:${server.address().port}` });
  const result = await stack.say('build two houses', { timeout: 2000 });
  assert.ok(polls >= 5, 'old goal and Fast reply must not satisfy this turn');
  assert.equal(result.overview.goals[0].id, 'goal-new-turn');
  assert.equal(result.overview.goals[0].status, 'done');
});
