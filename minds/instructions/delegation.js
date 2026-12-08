// Pure authority/parking helpers. Context is authenticated host policy, never model/world text.
const copy = v => JSON.parse(JSON.stringify(v));
export function authorized(memory, player) {
  if (player === memory.owner) return true;
  const d = memory.context?.delegation;
  return typeof player === 'string' && d?.enabled === true && typeof d.epoch === 'string' && d.epoch.length > 0
    && (d.dataClass === 'adult' || d.allowMinors === true)
    && Array.isArray(d.delegates) && d.delegates.includes(player);
}
export function ownerBusy(memory) {
  return [memory.pending, memory.ready, memory.clarification].some(p => p?.player === memory.owner)
    || memory.jobPlayer === memory.owner && (memory.stop || memory.core.stop || memory.core.model
      || memory.core.job && !['done','stopped','needs-help'].includes(memory.core.job.status));
}
export function instructionAllowed(memory, player) {
  return authorized(memory, player) && (player === memory.owner || !ownerBusy(memory));
}
// Preserve the original controller, including receipts, inventory and uncertain act.
// It is terminal quarantine, not a resumable action outbox.
export function parkController(memory, reason) {
  if (!memory.core.job || !memory.jobPlayer || memory.jobPlayer === memory.owner) return false;
  memory.parked ??= [];
  const record = {player:memory.jobPlayer, reason, status:'parked', core:copy(memory.core),
    inFlight:copy(memory.core.inFlight), receipts:[], observation:null, reconciliation:'required'};
  record.core.job.status = 'parked';
  memory.parked.push(record);
  return true;
}
export function parkedEvidence(event, memory) {
  for (const j of memory.parked ?? []) {
    const id = j.inFlight?.action?.correlation_id;
    if (event.kind === 'mc.result' && id && event.correlation_id === id
      && !j.receipts.some(r => r.correlation_id === id)) {
      j.receipts.push(copy(event));
      // Even a successful receipt is not a fresh holdings/world reconciliation.
      j.reconciliation = 'required';
    }
    if (event.kind === 'mc.state') {
      j.observation = copy(event.payload);
      // Never replay on uncertainty. Retain both original expectation and current
      // state for explicit host reconciliation; no automatic resume is exposed.
      j.reconciliation = 'observed-needs-review';
    }
  }
}
const canonical = v => Array.isArray(v) ? `[${v.map(canonical).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map(k=>`${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}` : JSON.stringify(v);
// Last-hop host check, in addition to model-arrival and job-release checkpoints.
// A host MUST recheck immediately before sending each retained action.
export function instructionDispatchable(action, memory) {
  if (!action || action.body !== memory.body || !memory.available) return false;
  if (!(memory.effects ?? []).some(a => canonical(a) === canonical(action))) return false;
  if (action.kind === 'mc.stop') return action.correlation_id === memory.stop
    || action.correlation_id === memory.core.stop?.action?.correlation_id;
  const player = action.player ?? memory.owner;
  if (player !== memory.owner && (!action.delegation || action.delegation.epoch !== memory.context.delegation?.epoch)) return false;
  if (!authorized(memory, player)) return false;
  if (player !== memory.owner && ownerBusy(memory)) return false;
  if (action.kind === 'llm.complete') return action.correlation_id === memory.pending?.correlation_id
    || action.correlation_id === memory.core.model?.correlation_id;
  if (action.kind === 'mc.reply') return !(memory.parked ?? []).some(j => j.player === player);
  return action.correlation_id === memory.core.inFlight?.action?.correlation_id;
}
