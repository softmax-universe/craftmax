import { completeModel, modelLimits } from '../minds/model-port/stream.js';
import { ModelProviderError } from '../minds/model-port/errors.js';

// Opt-in host adapter; the endpoint-facing Minecraft Connector is unchanged.
// OpenAI-compatible chat-completions SSE, with credentials supplied by the host.
export function streamingModelBackend({ url, model, headers = {}, fetchImpl = globalThis.fetch,
  inactivityTimeoutMs, maxWallMs, clock, usageLogger, provider = 'openai-compatible', billing_mode = 'api', maxRetries = 0, ultraFast = process.env.CRAFTMAX_ULTRA_FAST === '1' } = {}) {
  const endpoint = new URL(url);
  if (!['https:', 'http:'].includes(endpoint.protocol) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash ||
      (endpoint.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname))) throw new TypeError('Invalid model endpoint');
  if (typeof model !== 'string' || !model || typeof fetchImpl !== 'function') throw new TypeError('Invalid model backend');
  // OpenAI reasoning models reject the legacy max_tokens parameter, including
  // when addressed with an OpenAI prefix through a compatible proxy.
  const tokenLimitKey = /^(openai\/)?(gpt-[56]|o[134])/.test(model) ? 'max_completion_tokens' : 'max_tokens';
  // Completion limits include hidden reasoning tokens as well as the JSON reply.
  const defaultMaxTokens = tokenLimitKey === 'max_completion_tokens' ? 16384 : 4096;
  const limits = modelLimits({ inactivityTimeoutMs, maxWallMs, clock });
  const suppliedHeaders = new Headers(headers);
  suppliedHeaders.set('content-type', 'application/json');
  suppliedHeaders.set('accept', 'text/event-stream');

  async function* stream(request, { signal }) {
    let reader;
    let toolIndex;
    try {
      const openRouter = provider === 'openrouter' || endpoint.hostname === 'openrouter.ai';
      const directOpenAI = provider === 'openai' || endpoint.hostname === 'api.openai.com';
      const quick = request.purpose === 'native-fast-concierge' || request.purpose?.startsWith('native-face');
      // Ports may be shared across roles: only Fast/Face opt into priority routing.
      const priority = ultraFast && quick;
      const body = {
        model, [tokenLimitKey]: request.maxTokens ?? defaultMaxTokens, stream: true, stream_options: {include_usage:true}, messages: request.systemPrompt === undefined && request.userPrompt === undefined
          ? [{ role: 'user', content: request.prompt }]
          : [...(request.systemPrompt === undefined ? [] : [{ role: 'system', content: request.systemPrompt }]),
            { role: 'user', content: request.userPrompt ?? request.prompt }],
          // Core concierge has optional mutually exclusive fields, not a strict
          // all-properties-required provider schema. Core validates its JSON.
          response_format: ['native-fast-concierge', 'native-factory-skill'].includes(request.purpose)
            ? { type: 'json_object' }
            : { type: 'json_schema', json_schema: { name: 'reply', strict: true, schema: request.schema } },
          ...(priority && openRouter ? { provider: { sort: 'latency' }, reasoning: { enabled: false } } : {}),
          ...(priority && directOpenAI ? { service_tier: 'priority' } : {}),
          ...(!openRouter && priority && /^(openai\/)?gpt-[56]/.test(model)
            ? { reasoning_effort: /gpt-6\.3-astra/.test(model) ? 'low' : 'none' }
            : /^(openai\/)?gpt-4(?:[.-]|$)/.test(model) || request.reasoningEffort === undefined || priority ? {} : { reasoning_effort: request.reasoningEffort })
      };
      const send = () => fetchImpl(endpoint.href, { method: 'POST', headers: new Headers(suppliedHeaders),
        redirect: 'error', signal, body: JSON.stringify(body) }).catch(() => { throw new ModelProviderError('MODEL_NETWORK', 'Model network request failed', { retryable: !signal.aborted }); });
      let response = await send();
      // Retry only a tier-specific request rejection, never auth/quota/server failures.
      if (body.service_tier && [400, 422].includes(response.status)) {
        const errorReader = response.body?.getReader();
        let detail = '', size = 0;
        const decoder = new TextDecoder();
        try {
          while (errorReader) {
            const {value, done} = await errorReader.read();
            if (done) break;
            size += value.byteLength;
            if (size > 65536) throw new Error('Model refusal exceeds size limit');
            detail += decoder.decode(value, {stream:true});
          }
          detail += decoder.decode();
        } finally {
          try { await errorReader?.cancel(); } finally { errorReader?.releaseLock(); }
        }
        let error; try { error = JSON.parse(detail).error; } catch { /* plaintext tier refusal */ }
        const tierRefusal = error?.param ? error.param === 'service_tier'
          : /^(?:service[_ -]?tier|priority)(?:\s+(?:tier|service))?\s+(?:is\s+)?(?:unsupported|unavailable|not supported|not available)/i.test(error?.message ?? detail);
        if (tierRefusal) {
          await response.body?.cancel();
          delete body.service_tier;
          response = await send();
        }
      }
      if (!response.ok || !response.headers.get('content-type')?.toLowerCase().startsWith('text/event-stream')) {
        await response.body?.cancel();
        throw new ModelProviderError('MODEL_HTTP', `Model streaming response refused (HTTP ${response.status})`,
          { http_status: response.status, retryable: [408, 429].includes(response.status) || response.status >= 500 });
      }
      reader = response.body.getReader();
      // Abort actively releases a blocked network read, even if iterator.return
      // queues behind next(). Do not await a non-cooperative cancellation hook.
      const cancel = () => { try { Promise.resolve(reader.cancel()).catch(() => {}); } catch { /* cleanup */ } };
      signal.addEventListener('abort', cancel, { once: true });
      try {
        if (signal.aborted) { cancel(); throw new Error('Model call cancelled'); }
        const decoder = new TextDecoder('utf-8', { fatal: true });
        let buffer = '', total = 0;
        while (true) {
          const { value, done } = await reader.read().catch(() => {
            throw new ModelProviderError('MODEL_STREAM_DROP', 'Model stream read failed', { retryable: !signal.aborted });
          });
          if (signal.aborted) throw new Error('Model call cancelled');
          if (done) throw new ModelProviderError('MODEL_STREAM_DROP', 'Truncated model stream', { retryable: true });
          total += value.byteLength;
          if (total > 8_388_608) throw new Error('Model stream exceeds size limit');
          buffer += decoder.decode(value, { stream: true });
          // Match CRLF as a pair even when split across network reads.
          let boundary;
          while ((boundary = /\r?\n\r?\n/.exec(buffer))) {
            const frame = buffer.slice(0, boundary.index);
            buffer = buffer.slice(boundary.index + boundary[0].length);
            const data = frame.split(/\r?\n/).filter(line => line.startsWith('data:'))
              .map(line => line.slice(5).replace(/^ /, '')).join('\n');
            if (!data) continue; // comments/heartbeats are not model activity
            if (data === '[DONE]') return;
            let event;
            try { event = JSON.parse(data); } catch { throw new Error('Malformed model stream'); }
            if (event.error) {
              const status = Number(event.error.status ?? event.error.code);
              const transient = ['server_error', 'rate_limit_exceeded'].includes(event.error.type) || status === 429 || status >= 500;
              throw new ModelProviderError('MODEL_STREAM_ERROR', 'Provider reported a model stream error',
                { retryable: transient, ...(Number.isInteger(status) && status >= 400 && status <= 599 ? { http_status: status } : {}) });
            }
            if (event.usage) yield {type:'usage',usage:event.usage,model,provider,billing_mode};
            for (const choice of event.choices ?? []) {
              if (choice.index !== 0) throw new Error('Multiple model choices unsupported');
              if (choice.finish_reason != null && !['stop', 'tool_calls'].includes(choice.finish_reason)) throw new Error('Incomplete model output');
              const delta = choice.delta ?? {};
              if (typeof delta.refusal === 'string' && delta.refusal.length)
                throw new ModelProviderError('MODEL_REFUSAL', 'Model declined the request');
              if (typeof delta.content === 'string') yield { type: 'output_text', text: delta.content };
              for (const field of ['reasoning', 'reasoning_content']) {
                if (typeof delta[field] === 'string') yield { type: 'reasoning', text: delta[field] };
              }
              for (const tool of delta.tool_calls ?? []) {
                if (!Number.isSafeInteger(tool.index) || tool.index < 0) throw new Error('Invalid tool index');
                if (toolIndex !== undefined && toolIndex !== tool.index) throw new Error('Multiple tool calls unsupported');
                toolIndex = tool.index;
                if (typeof tool.function?.arguments === 'string') yield { type: 'tool_call_arguments', text: tool.function.arguments };
              }
            }
          }
          if (buffer.length > 1_048_576) throw new Error('Model frame exceeds size limit');
        }
      } finally {
        signal.removeEventListener('abort', cancel);
      }
    } finally {
      if (reader) {
        try { Promise.resolve(reader.cancel()).catch(() => {}); } catch { /* cleanup */ }
        try { reader.releaseLock(); } catch { /* a cancelled read may still be pending */ }
      }
    }
  }
  return {
    // Model-port owns deadlines when consuming this normalized stream. The
    // standalone complete wrapper below uses the adapter's own configured limits.
    usageMetadata:{component:'connector',provider,model,billing_mode},
    stream,
    complete(request, { signal } = {}) { return completeModel({stream,usageMetadata:{component:'connector',provider,model,billing_mode}}, request, {...limits,signal,usageLogger,maxRetries}); },
  };
}
