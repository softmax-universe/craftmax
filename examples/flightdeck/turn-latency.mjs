// Minecraft surface projection only. Core owns admission, milestones, eviction,
// first-sample semantics and rolling quantiles. Missing samples remain null.
export const LATENCY_FIELDS = ['input_to_hud_ms','submit_to_ack_ms','submit_to_first_reply_ms','submit_to_first_action_ms',
  'preflight_ms','cleaner_ms','llm_ttft_ms','llm_total_ms','prompt_tokens','cached_tokens','adapter_ms'];
export function turnTiming(value = {}, now = Date.now()) {
  return Object.fromEntries(['t_submit','t_ptt_press','t_ptt_release'].filter(k=>Number.isFinite(value?.[k]) && value[k]<=now+1000 && value[k]>=now-180000).map(k=>[k,value[k]]));
}
export function acknowledgeTurn(sidecar, hud, target, options, turn, id) {
  if (options.receipt_id && sidecar.latency.turns.has(options.receipt_id)) {
    const row=sidecar.latency.turns.get(options.receipt_id);
    row.body=target; // Voice selection precedes transcript addressing/gaze resolution.
    sidecar.emit('turn.latency',structuredClone(row));
    return {id:options.receipt_id};
  }
  sidecar.latency.ack({id,body:target,voice_turn:turn,timing:options.timing,source:options.source});
  sidecar.emit('presence.update',{body:target,mood:'thinking',label:'💭 Thinking…',detail:'Received',milestoneText:null});
  void hud?.thinking?.(); return {id};
}
export function latencyDispatch(latency, id, dispatch) {
  const prepared = performance.now(); let first = true;
  return async (message, options = {}) => {
    const started = performance.now();
    if (first) {first=false;latency.stage(id,{preflight_ms:started-prepared});}
    try {return await dispatch(message,{...options,onMetrics:metrics=>{latency.stage(id,metrics);options.onMetrics?.(metrics);}});}
    finally {latency.stage(id,{llm_total_ms:performance.now()-started});}
  };
}
export class TurnLatency {
  constructor({emit=()=>{}}={}) {this.emit=emit;this.turns=new Map();this.hud=new Map();this.tail=Promise.resolve();}
  bind(primitives) {this.primitives=primitives;}
  command(command, ackId) {
    if (!this.primitives) return;
    const pending=this.primitives.request(command);
    const completed=(async()=>{
      const result=await pending, snapshot=result.snapshot ?? result;
      for (const turn of snapshot.turns ?? []) {
        const row=this.turns.get(turn.turn);if(!row)continue;
        Object.assign(row,turn.measurements);
        Object.defineProperty(row,'coreAdmitted',{value:true,configurable:true});
        if (ackId===row.id && result.ack) this.emit('turn.ack',structuredClone(row));
        if(command.turn===row.id)this.emit('turn.latency',structuredClone(row));
      }
      this.rolling=snapshot.rolling;
      const retained=new Set((snapshot.turns??[]).map(t=>t.turn));
      for(const [id,row] of this.turns)if(row.coreAdmitted && !retained.has(id))this.turns.delete(id);
    })().catch(error=>{if(ackId)this.turns.delete(ackId);this.emit('latency.error',{message:error.message});});
    this.tail=Promise.all([this.tail,completed]);
    return completed;
  }
  ack({id,body,voice_turn,timing={},source='web'}) {
    if(this.turns.has(id))return this.turns.get(id);
    const now=Date.now(),t=turnTiming(timing,now),submitted=t.t_ptt_release??t.t_submit??now;
    const row={id,body,voice_turn,source,submitted_at:submitted,acked_at:now,...Object.fromEntries(LATENCY_FIELDS.map(k=>[k,null]))};
    this.turns.set(id,row);
    this.command({op:'admit',turn:id,submitted_at:submitted},id);
    if(this.hud.has(voice_turn))this.stage(id,{input_to_hud_ms:this.hud.get(voice_turn)});
    return row;
  }
  stage(id,samples) {
    const row=this.turns.get(id);if(!row)return;
    // Cleaner duration is a Minecraft voice extension, not a core milestone.
    if(Number.isFinite(samples.cleaner_ms))row.cleaner_ms=samples.cleaner_ms;
    return this.command({op:'stages',turn:id,samples:Object.fromEntries(Object.entries(samples).filter(([,v])=>Number.isFinite(v)&&v>=0).map(([k,v])=>[k,Math.round(v)]))});
  }
  milestone(id,field) {return this.command({op:'milestone',turn:id,field});}
  listening(turn,press,at=Date.now()) {
    if(!turn||!Number.isFinite(press))return;
    if(!this.hud.has(turn))this.hud.set(turn,Math.max(0,at-press));
    while(this.hud.size>128)this.hud.delete(this.hud.keys().next().value);
    for(const row of this.turns.values())if(row.voice_turn===turn)this.stage(row.id,{input_to_hud_ms:this.hud.get(turn)});
  }
  transcript(id,{raw,cleaned}) {const row=this.turns.get(id);if(row)row.transcript={raw:String(raw??'').slice(0,300),cleaned:String(cleaned??'').slice(0,300)};}
  // Settlement is display state, never a fabricated reply/action measurement.
  attach(id, job) {const row=this.turns.get(id);if(row)row.job_id=job;}
  settle(id, outcome='settled') {
    const row=this.turns.get(id);if(!row || row.settled_at!=null)return;
    row.settled_at=Date.now();row.outcome=outcome;
    this.emit('turn.latency',structuredClone(row));
  }
  settleJob(body, job, outcome='settled') {
    for(const row of this.turns.values())if(row.body===body && (row.id===job || row.job_id===job))this.settle(row.id,outcome);
  }
  report(body, action) {
    const status=action.args?.intent_status, cancelled=action.args?.status==='cancelled';
    if(cancelled || ['done','idle','failed','needs_help'].includes(status))
      this.settleJob(body,action.correlation_id,cancelled?'cancelled':['failed','needs_help'].includes(status)?'failed':'settled');
  }
  settleBody(body, outcome='failed') {
    for(const row of this.turns.values())if(row.body===body && row.job_id)this.settle(row.id,outcome);
  }
  snapshot() {return [...this.turns.values()].map(row=>structuredClone(row));}
}
