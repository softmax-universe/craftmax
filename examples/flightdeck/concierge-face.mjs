import { boundedOperation } from './bounded-operation.mjs';

// Stop interrupts a pending reply even if the adapter ignores its signal.
export function boundedFaceReply(connector, product, target, text, live, signal, timeoutMs) {
  return boundedOperation(dispatchSignal => connector.act('mc.reply', target, { text }, {
    deadline_s: 10, waitForPacing: true, dispatchSignal,
    admit: () => live() && !dispatchSignal.aborted ? () => live() && !dispatchSignal.aborted : false,
  }), { timeoutMs, signal: signal ? AbortSignal.any([signal, product.dispatchAbort.signal]) : product.dispatchAbort.signal,
    message: 'Face reply timed out; not replayed' });
}

// Face delivery is advisory, never a prerequisite for the Slow handoff.
export async function conciergeFace({ ensureProduct, live, speak, warn, timeoutMs }) {
  try {
    return await boundedOperation(async signal => {
      await ensureProduct();
      if (!live() || signal.aborted) throw Error('Helper custody changed during concierge');
      return speak(signal);
    }, { timeoutMs, message: 'Concierge Face reply timed out; not replayed' });
  } catch (error) {
    // A concurrent recovery/Stop may revoke the advisory reply. Cancellation is
    // expected, not a Deck failure; timeouts and delivery failures stay visible.
    if (error.name !== 'AbortError') warn({ message: `Concierge Face warning: ${error.message}` });
  }
}
