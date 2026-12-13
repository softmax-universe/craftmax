// Adapt Flightdeck's live state to the reusable ASR/cleaner context.
import {StaleVoiceCapture} from './voice-session.mjs';
// Keep the existing captured helper/route custody while sharing the live voice adapter.
export function captureVoiceAdmission({target, live, helpers, pinHelper, chat, gazeTarget, receipt, pressedAt = Date.now()}) {
  const pins = new Map(helpers.map(b => [b.body, pinHelper(b.body)]));
  const captured = (text, options, turn) => {
    if (!live()) throw new StaleVoiceCapture('Helper selection or route changed; discarded transcript');
    return chat(text, turn, helpers, pins, gazeTarget(helpers, pressedAt), options);
  };
  captured.receipt = (options, turn) => {
    if (!live()) throw new StaleVoiceCapture('Helper custody changed');
    return receipt(options, turn, target);
  };
  return captured;
}
export function flightdeckVoiceContext({helpers, goal, owner, chat = [], builds}) {
  const name = value => typeof value === 'string' ? value : value?.name ?? value?.block ?? value?.type;
  const gaze = owner?.snapshot?.looking_at ?? owner?.snapshot?.entity ?? owner?.looking_at ?? owner?.block ?? owner?.entity;
  return {app_name:'Minecraft', active_goal:typeof goal === 'string' ? goal : goal?.title ?? '',
    recent_turns:chat.filter(h => ['user', 'assistant', 'cogent'].includes(h.role)).slice(-2).map(h => h.text).filter(t => typeof t === 'string'),
    entities:(helpers ?? []).map(name).filter(Boolean).map(n => n.replace(/^\[AI\]\s*/i,'')),
    domain_terms:[...(builds ?? []).map(name),name(gaze),'oak planks','stone bricks','redstone','blocks wide','blocks tall'].filter(Boolean)};
}
