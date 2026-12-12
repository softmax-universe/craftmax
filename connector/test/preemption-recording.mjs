import {followGuide} from '../capability-catalog.mjs';
import {historicalFollowGuide} from './historical-follow-guide.mjs';
// Recorded regression inputs use fixture-local symbolic bindings, never runtime IDs.
import { registration } from '../capability-catalog.mjs';
import { playProfileGuide } from '../play-profile.mjs';
export const preemptionSchema = { type: 'object', additionalProperties: false,
  required: ['steps'], properties: { steps: { type: 'array', minItems: 1, maxItems: 10,
    items: { type: 'object', additionalProperties: false, required: ['tool', 'args'], properties: {
      tool: { type: 'string', enum: ['goal_update', 'task_update', 'mc_stop', 'mc_goto', 'send_message', 'status'] },
      args: { type: 'object' } } } } } };
export function preemptionRequest(scenario) {
  const hello = registration({ routes: new Map([['h_fixture', { capabilities: { ops: ['mc.stop', 'mc.goto', 'mc.clear_area'] } }]]) });
  return { purpose: 'owner-preemption-regression', schema: preemptionSchema,
    // Keep the historical recording unchanged; profile behavior has its own tests.
    prompt: JSON.stringify({ guide: hello.guide.replace(`${playProfileGuide}\n\n`, '').replace(followGuide, historicalFollowGuide), stop: hello.actuators.find(a => a.name === 'mc_stop'),
      owner: scenario, current_job: { goal_id: 'current_goal', title: 'Clear all stone structures and flatten area',
        tasks: ['running_clear', 'queued_clear'] }, standalone_task: 'standalone_clear',
      unrelated_task: 'unrelated_research', bindings: 'Symbolic fixture IDs are resolved by the test host. Await each tool reply; no speculative parallel calls.' }) };
}
