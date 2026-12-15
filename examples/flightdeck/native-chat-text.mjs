// Rust char::is_control, with the guest's exception for LF.
export const unsupportedChatControl = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/u;

export function validNativeChat(text) {
  return typeof text === 'string' && text.isWellFormed() && /\P{White_Space}/u.test(text) &&
    Buffer.byteLength(text) <= 4096 && !unsupportedChatControl.test(text);
}
// Runtime-local diagnostics aligned with coglet #784; never a wire/ABI extension.
export const TERMINAL_REASONS = Object.freeze(['completed', 'stopped_by_user', 'refused',
  'inference_unavailable', 'credential_rejected', 'budget_exhausted', 'bootstrap_timeout', 'missing_primitive', 'no_progress']);
export function terminal(reason, provider_route = null) {
  return { reason: TERMINAL_REASONS.includes(reason) ? reason : 'no_progress',
    provider_route: ['inference_unavailable', 'credential_rejected'].includes(reason) &&
      ['openai', 'openrouter', 'openai-compatible', 'host-configured', 'unconfigured'].includes(provider_route) ? provider_route : null };
}
export function failureTerminal(error) {
  // Provider metadata is attached only by the trusted model port, not adapter receipts.
  if (error?.terminal) return terminal(error.terminal.reason, error.terminal.provider_route);
  if (error?.code === 'BOOTSTRAP_TIMEOUT') return terminal('bootstrap_timeout');
  if (error?.code === 'MISSING_PRIMITIVE') return terminal('missing_primitive');
  if (/step bound|queue full/.test(error?.message ?? '')) return terminal('budget_exhausted');
  return terminal('no_progress');
}
export const NATIVE_PRODUCT_SOURCES = Object.freeze({
  user: 'hub:' + 'e'.repeat(64), world: 'surface:' + 'a'.repeat(64),
  planner: 'hub:' + 'd'.repeat(64), body: 'surface:' + 'f'.repeat(64),
});

