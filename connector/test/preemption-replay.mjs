// Test-only replay host: the production Speaker uses its existing generic tools.
import assert from 'node:assert/strict';
import { createModelPort, recordedBackend } from '../../minds/model-port/index.js';
import { preemptionRequest } from './preemption-recording.mjs';
export async function recordedPreemption(scenario) {
  const port = createModelPort({ backend: recordedBackend({ directory: new URL('./recordings/owner-preemption/', import.meta.url) }) });
  const out = await port.dispatch({ kind: 'llm.complete', correlation_id: 'owner-preemption', payload: preemptionRequest(scenario) });
  assert.ok(out.payload.reply, JSON.stringify(out)); return out.payload.reply.steps;
}
export async function replayPreemption(steps, { bindings, body, ask, act, confirm, afterStop = async () => {} }) {
  const results = [];
  for (const { tool, args } of steps) {
    if (tool === 'goal_update' || tool === 'task_update') {
      const key = tool === 'goal_update' ? 'goal_id' : 'task_id';
      const reply = await ask(tool.replace('_', '.'), { ...args, [key]: bindings[args[key]] });
      // The generic update contract returns {} only after the custody fence.
      assert.deepEqual(reply, {}, 'cancellation must be definitively acknowledged');
      results.push(reply);
    } else if (tool === 'mc_stop') {
      const receipt = await act(tool, { body }); results.push(receipt);
      assert.equal(receipt.source, 'adapter'); assert.equal(receipt.result?.status, 'done');
      assert.equal(receipt.result.code, 'stopped'); await afterStop();
    } else if (tool === 'mc_goto') {
      const receipt = await act(tool, { body, deadline_s: 20 }); results.push(receipt);
      assert.equal(receipt.source, 'adapter'); assert.equal(receipt.result?.status, 'done');
      assert.equal(receipt.result.code, 'arrived');
    }
    else if (tool === 'send_message') results.push(await confirm(args.content));
    else if (tool === 'status') results.push(await ask('task.list', {}));
    else assert.fail(`unknown recorded tool ${tool}`);
  }
  return results;
}
