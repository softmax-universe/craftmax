// Bounded, observational turn ledger. Missing stages stay null, never invented zeros.
export const LATENCY_FIELDS = ['input_to_hud_ms','submit_to_ack_ms','submit_to_first_reply_ms','submit_to_first_action_ms',
  'preflight_ms','cleaner_ms','llm_ttft_ms','llm_total_ms','prompt_tokens','cached_tokens','adapter_ms'];
export function turnTiming(value = {}, now = Date.now()) {
  const result = {};
  for (const key of ['t_submit','t_ptt_press','t_ptt_release']) {
    const n = value?.[key];
    if (Number.isFinite(n) && n <= now + 1000 && n >= now - 180000) result[key] = n;
  }
  return result;
}
// Receipt projection is synchronous and never depends on the planner/model port.
export function acknowledgeTurn(sidecar, hud, target, options, turn, id) {
  if (options.receipt_id && sidecar.latency.turns.has(options.receipt_id)) return {id:options.receipt_id};
  const row = sidecar.latency.ack({id,body:target,voice_turn:turn,timing:options.timing,source:options.source});
  sidecar.emit('turn.ack',row);
  sidecar.emit('presence.update',{body:target,mood:'thinking',label:'💭 Thinking…',detail:'Received',milestoneText:null});
  void hud?.thinking?.();
  return {id};
}
export function latencyDispatch(latency, id, dispatch) {
  const prepared = performance.now(); let first = true;
  return async (message, options = {}) => {
    const started = performance.now();
    if (first) { first = false; latency.stage(id, {preflight_ms:started - prepared}); }
    try {
      return await dispatch(message, {...options, onMetrics:metrics => {
        latency.stage(id, metrics); options.onMetrics?.(metrics);
      }});
    } finally { latency.stage(id, {llm_total_ms:performance.now() - started}); }
  };
}
export class TurnLatency {
  constructor({clock = Date.now, emit = () => {}, limit = 200} = {}) {
    Object.assign(this,{clock,emit,limit}); this.turns = new Map(); this.hud = new Map();
  }
  listening(turn, press, at = this.clock()) {
    if (!turn || !Number.isFinite(press)) return;
    if (!this.hud.has(turn)) this.hud.set(turn, Math.max(0, at - press));
    while (this.hud.size > this.limit) this.hud.delete(this.hud.keys().next().value);
    for (const row of this.turns.values()) if (row.voice_turn === turn && row.input_to_hud_ms === null) {
      row.input_to_hud_ms = this.hud.get(turn); this.publish(row);
    }
  }
  ack({id, body, voice_turn, timing = {}, source = 'web'}) {
    if (this.turns.has(id)) return this.turns.get(id);
    const now = this.clock(), t = turnTiming(timing, now);
    const row = {id,body,source,voice_turn,submitted_at:t.t_ptt_release ?? t.t_submit ?? now,acked_at:now,
      ...Object.fromEntries(LATENCY_FIELDS.map(k => [k,null])),
      input_to_hud_ms:voice_turn ? this.hud.get(voice_turn) ?? null : null};
    row.submit_to_ack_ms = Math.max(0,now - row.submitted_at);
    this.turns.set(id,row);
    while (this.turns.size > this.limit) this.turns.delete(this.turns.keys().next().value);
    this.publish(row); return row;
  }
  stage(id, values) {
    const row = this.turns.get(id); if (!row) return;
    for (const key of LATENCY_FIELDS) if (Number.isFinite(values[key]) && values[key] >= 0) row[key] = values[key];
    this.publish(row);
  }
  // Raw vs cleaned voice transcript for one turn (bounded text; never invents timing).
  transcript(id, {raw, cleaned}) {
    const row = this.turns.get(id); if (!row) return;
    row.transcript = {raw: String(raw ?? '').slice(0, 300), cleaned: String(cleaned ?? '').slice(0, 300)}; this.publish(row);
  }
  milestone(id, field) {
    const row = this.turns.get(id);
    if (!row || row[field] !== null) return;
    row[field] = Math.max(row.submit_to_ack_ms,this.clock() - row.submitted_at); this.publish(row);
  }
  publish(row) { this.emit('turn.latency',structuredClone(row)); }
  snapshot() { return [...this.turns.values()].map(row => structuredClone(row)); }
}