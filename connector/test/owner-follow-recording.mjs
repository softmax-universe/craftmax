// Authored synthetic tool replies, not a live speaker accuracy measurement.
import { registration } from '../capability-catalog.mjs';
import { playProfileGuide } from '../play-profile.mjs';
export const outputSchema = { type: 'object', additionalProperties: false,
  required: ['actuator', 'args'], properties: {
    actuator: { type: 'string', enum: ['mc_follow', 'mc_reply', 'mc_stop'] },
    args: { type: 'object', additionalProperties: false, required: ['body'],
      properties: { body: { type: 'string' }, player: { type: 'string' },
        dist: { type: 'integer' }, seconds: { type: 'integer' }, text: { type: 'string' } } } } };
export function followRequest(state, rejection = null) {
  const connector = { routes: new Map([[state.body, { capabilities: { ops: ['mc.follow', 'mc.stop'] } }]]) };
  const reg = registration(connector);
  return { purpose: 'owner-follow-regression', schema: outputSchema,
    // Keep the historical recording unchanged; profile behavior has its own tests.
    prompt: JSON.stringify({ guide: reg.guide.replace(`${playProfileGuide}\n\n`, ''),
      tool: reg.actuators.find(a => a.name === 'mc_follow'),
      owner_chat: 'pip come here', mc_state: { bodies: [{ body: state.body, data: state.data }] }, rejection }) };
}
