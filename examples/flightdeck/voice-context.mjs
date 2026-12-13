// Adapt Flightdeck's live state to the reusable ASR/cleaner context.
import {buildVoiceContext} from '../../connector/voice/voice-context.mjs';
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
  return buildVoiceContext({helpers, goal,
    history: chat.filter(h => ['user', 'assistant', 'cogent'].includes(h.role)).slice(-2),
    gaze: owner?.snapshot?.looking_at ?? owner?.snapshot?.entity ?? owner?.looking_at ?? owner?.block ?? owner?.entity,
    builds});
}
