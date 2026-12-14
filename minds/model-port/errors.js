// Only host-authored diagnostics escape the provider boundary. Never copy raw
// provider messages/bodies: they can reflect credentials, prompts or owner data.
export class ModelProviderError extends Error {
  constructor(code, message, { http_status, retryable = false } = {}) {
    super(message);
    this.diagnostic = Object.freeze({ code, message, retryable,
      ...(http_status === undefined ? {} : { http_status }) });
  }
}
export function modelErrorDetails(error) {
  if (error instanceof ModelProviderError) return { ...error.diagnostic };
  if (['model_inactivity_timeout', 'model_max_wall_timeout'].includes(error?.code))
    return { code: error.code, message: error.code === 'model_inactivity_timeout'
      ? 'Model stream made no token progress' : 'Model call exceeded wall limit', retryable: true };
  return { code: 'MODEL_FAILURE', message: 'Model backend failed to produce JSON' };
}
