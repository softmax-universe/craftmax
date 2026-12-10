// Inspect only protocol wrappers, never arbitrary evidence/chat fields.
// Also embedded in the standalone UI so reconnect snapshots obey the same rule.
export function actionOutcome(receipt) {
  let value = receipt;
  for (let depth = 0; depth < 8 && value && typeof value === 'object'; depth++) {
    if (value.error) return {status:'failed',code:value.error.data?.code ?? value.error.code,note:value.error.message};
    if (value.source) {
      if (value.source === 'observation') return {status:value.status === 'started' ? 'started' : 'unknown'};
      const result = value.result;
      if (!result || typeof result !== 'object') return {status:'unknown'};
      const status = result.status;
      if (status === 'done' && value.source !== 'adapter') return {status:'unknown'};
      return {status:['done','rejected','failed','stuck','cancelled','timed_out'].includes(status) ? status : 'unknown',code:result.code,note:result.note};
    }
    if (value.result && typeof value.result === 'object') { value = value.result; continue; }
    if (value.value && typeof value.value === 'object') { value = value.value; continue; }
    // A naked acknowledgement/status is not an authoritative completion receipt.
    return {status:['rejected','failed','stuck','cancelled','timed_out','started','accepted','admitted','running'].includes(value.status) ? value.status : 'unknown',code:value.code,note:value.note};
  }
  return {status:'unknown'};
}
export const unsuccessful = status => ['rejected','failed','stuck','cancelled','timed_out'].includes(status);
