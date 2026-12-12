// Inspect only protocol wrappers, never arbitrary evidence/chat fields.
// Also embedded in the standalone UI so reconnect snapshots obey the same rule.
export function actionOutcome(receipt) {
  let value = receipt;
  for (let depth = 0; depth < 8 && value && typeof value === 'object'; depth++) {
    if (value.error) return {status:'failed',code:value.error.data?.code ?? value.error.code,note:value.error.message};
    if (value.source) {
      if (value.source === 'observation') return {status:value.status === 'started' ? 'started' : 'unknown'};
      if (value.source === 'controller') {
        const progress = {};
        for (const key of ['total','cells_done','removed','placed','skipped','refused','pending']) {
          if (Number.isSafeInteger(value[key]) && value[key] >= 0) progress[key] = value[key];
        }
        const raw = value.status;
        const status = raw === 'done' ? (value.done === true && !value.stop_unconfirmed ? 'done' : 'unknown')
          : ['running','settling','suspended','waiting-material','stopping-material'].includes(raw) ? 'running'
          : ['deadline','timeout'].includes(raw) ? 'deadline' : raw === 'cancelled' ? 'cancelled' : 'failed';
        return {source:'controller',job_id:value.job_id,status,controller_status:raw,code:value.code,
          stop_unconfirmed:value.stop_unconfirmed === true,progress};
      }
      const result = value.result;
      if (!result || typeof result !== 'object') return {status:'unknown'};
      const status = result.status;
      if (status === 'done' && value.source !== 'adapter') return {status:'unknown'};
      return {status:['done','rejected','failed','stuck','cancelled','timed_out'].includes(status) ? status : 'unknown',code:result.code,note:result.note};
    }
    if (value.result && typeof value.result === 'object') { value = value.result; continue; }
    if (value.value && typeof value.value === 'object') { value = value.value; continue; }
    // A naked acknowledgement/status is not an authoritative completion receipt.
    return {status:['rejected','failed','stuck','cancelled','started','accepted','admitted','running'].includes(value.status) ? value.status : 'unknown',code:value.code,note:value.note};
  }
  return {status:'unknown'};
}
export const unsuccessful = status => ['rejected','failed','stuck','cancelled','deadline','timed_out'].includes(status);
