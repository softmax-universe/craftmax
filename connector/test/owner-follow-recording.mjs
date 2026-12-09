// Authored synthetic tool replies, not a live speaker accuracy measurement.
import { registration } from '../aide2.mjs';
export const outputSchema = { type: 'object', additionalProperties: false,
  required: ['actuator', 'args'], properties: {
    actuator: { const: 'mc_follow' },
    args: { type: 'object', additionalProperties: false, required: ['body', 'dist', 'seconds'],
      properties: { body: { type: 'string' }, player: { type: 'string' },
        dist: { type: 'integer' }, seconds: { type: 'integer' } } } } };
export function followRequest(state, rejection = null) {
  const connector = { routes: new Map([[state.body, { capabilities: { ops: ['mc.follow', 'mc.stop'] } }]]) };
  const reg = registration(connector);
  return { purpose: 'owner-follow-regression', schema: outputSchema,
    prompt: JSON.stringify({ guide: reg.guide,
      tool: reg.actuators.find(a => a.name === 'mc_follow'),
      owner_chat: 'pip come here', mc_state: { bodies: [{ body: state.body, data: state.data }] }, rejection }) };
}
