// Bound host adapters even when they ignore cancellation. Never replay a timed-out effect.
export async function boundedOperation(run, { timeoutMs, signal, message = 'Operation timed out' }) {
  const abort = new AbortController();
  let timer, reject;
  const cancelled = new Promise((_, fail) => { reject = fail; });
  const cancel = reason => { abort.abort(reason); reject(reason); };
  const onAbort = () => cancel(signal.reason ?? Error('Operation cancelled'));
  if (signal?.aborted) onAbort();
  else signal?.addEventListener('abort', onAbort, { once: true });
  timer = setTimeout(() => cancel(Error(message)), timeoutMs);
  try {
    return await Promise.race([cancelled, Promise.resolve().then(() => {
      abort.signal.throwIfAborted();
      return run(abort.signal);
    })]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}
