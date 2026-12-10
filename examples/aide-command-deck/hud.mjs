// Read-only intent projection; the caller owns the optional staff HUD transport.
const active = new Set(['running','active','in_progress','working','building','verifying','assigned']);
const inactive = new Set(['done','completed','failed','cancelled','canceled','rejected','blocked','paused','pending','queued','ended']);
const text = value => typeof value === 'string' ? value.replace(/[\p{Cc}\p{Cf}§]/gu,' ').replace(/\s+/g,' ').trim() : '';

export function housekeeping(task) {
  if (task.housekeeping === true || task.kind === 'housekeeping' || task.type === 'housekeeping') return true;
  // v4's registration-notice tasks have no typed marker: they write app schemas
  // into this specific shared-memory subtree, not a player/world objective.
  return /shared\/(?:general|coworlds\/[\w-]+)\/apps\/[^\s]+\.md\b/i.test(task.description ?? '');
}

export function hudLabel(view) {
  const task = (view.tasks ?? []).find(t => !housekeeping(t) && !inactive.has(t.status ?? t.state) &&
    t.loop?.phase !== 'ended' && (active.has(t.status ?? t.state) || !!t.loop?.phase));
  let label = task && [task.title,task.name,task.goal,task.description].map(text).find(Boolean);
  if (!label && view.status?.busy === true) {
    const intent = text(view.status.intent) || text([...(view.chat ?? [])].reverse().find(m=>m.role==='user')?.text);
    label = intent ? `Planning: ${intent}` : text(view.status.activity) || 'Planning';
  }
  if (!label) return '';
  // The staff command reserves a bare, case-insensitive "clear" for idle.
  if (label.toLowerCase() === 'clear') label = `Task: ${label}`;
  // Only explicit percent fields or numeric progress (0..100) are percentages;
  // loop phase/counters and elapsed time must never invent progress.
  const progress = task?.progress_pct ?? task?.progress_percent ?? task?.progress;
  const suffix = typeof progress === 'number' && Number.isFinite(progress) && progress >= 0 && progress <= 100 ? ` (${Math.round(progress)}%)` : '';
  return (label.slice(0,100-suffix.length) + suffix).trim();
}

export function voiceTurnId(value) {
  if(value !== undefined && (typeof value !== 'string' || !/^[\w-]{1,64}$/.test(value)))throw Error('Invalid voice turn');
  return value;
}
export function voiceHudLabel(value) {
  if (!value || !['listening','partial','sending','clear'].includes(value.state) ||
      (value.text !== undefined && typeof value.text !== 'string')) throw Error('Invalid voice HUD state');
  voiceTurnId(value.turn);
  const words = text(value.text).slice(0,64);
  if (value.state === 'clear') return '';
  if (value.state === 'listening') return 'Listening…';
  const suffix = value.state === 'sending' ? ' (sending)' : '';
  return words ? `"${words.slice(0,64-2-suffix.length)}"${suffix}` : value.state === 'sending' ? 'Sending…' : 'Listening…';
}

export function createHudSync({body,send,delayMs=150,voiceTtlMs=3000,onError=()=>{},schedule=setTimeout,unschedule=clearTimeout}) {
  if (!/^h_[\w-]+$/.test(body)) throw Error('Invalid HUD body');
  let desired, sent, timer, flight, closed=false, taskLabel='', voiceLabel='', expiry, admitted=false, voiceTurn;
  const retired=new Set();
  const retire=turn=>{if(turn){retired.add(turn);if(retired.size>256)retired.delete(retired.values().next().value);}};
  const project = (immediate=false) => {
    desired=voiceLabel || taskLabel;
    if(timer)unschedule(timer);timer=undefined;
    if(immediate)flush();else if(desired !== sent)arm();
  };
  const clearVoice = () => {
    if(expiry)unschedule(expiry);expiry=undefined;voiceLabel='';project(true);
  };
  const flush = () => {
    timer=undefined;
    if (closed || flight || desired === undefined || desired === sent) return;
    const label=desired;
    flight=Promise.resolve().then(()=>send(`helper hud ${body} ${label || 'clear'}`))
      .then(()=>{sent=label;},onError).finally(()=>{
        flight=undefined;
        if (!closed && desired !== label) arm();
      });
  };
  const arm = () => {if (!timer && !closed) timer=schedule(flush,delayMs);};
  return {
    syncHud(view) {
      if (closed) return;
      taskLabel=hudLabel(view);
      const label=voiceLabel || taskLabel;
      if(label !== desired)project();else if(desired !== sent)arm();
    },
    voiceHud(value) {
      const label=voiceHudLabel(value);
      if(closed)return;
      if(value.turn) {
        if(retired.has(value.turn))return;
        if(value.state==='clear'){retire(value.turn);if(voiceTurn===value.turn)clearVoice();return;}
        if(voiceTurn!==value.turn){retire(voiceTurn);voiceTurn=value.turn;admitted=false;}
      }
      if(value.state==='clear'){retire(voiceTurn);clearVoice();return;}
      if(value.state==='listening')admitted=false;
      if(admitted)return; // Ignore a delayed partial/sending POST from the admitted turn.
      voiceLabel=label;if(expiry)unschedule(expiry);
      expiry=schedule(clearVoice,voiceTtlMs);expiry?.unref?.();project(true);
    },
    admitTurn(turn) {retire(turn ?? voiceTurn);if(turn && voiceTurn!==turn)return;admitted=true;clearVoice();},
    // Adapter reconnect may have lost the external label, even if unchanged.
    invalidate() {sent=undefined;},
    async close() {
      closed=true;if(timer)unschedule(timer);if(expiry)unschedule(expiry);await flight;
      // Clear after any in-flight update, so teardown cannot leave a stale intent.
      try {await send(`helper hud ${body} clear`);} catch(error) {onError(error);}
    },
  };
}
