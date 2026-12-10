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

export function createHudSync({body,send,delayMs=150,onError=()=>{},schedule=setTimeout,unschedule=clearTimeout}) {
  if (!/^h_[\w-]+$/.test(body)) throw Error('Invalid HUD body');
  let desired, sent, timer, flight, closed=false;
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
      const label=hudLabel(view);
      if (label !== desired) {desired=label;if(timer)unschedule(timer);timer=undefined;}
      if (desired !== sent) arm();
    },
    // Adapter reconnect may have lost the external label, even if unchanged.
    invalidate() {sent=undefined;},
    async close() {
      closed=true;if(timer)unschedule(timer);await flight;
      // Clear after any in-flight update, so teardown cannot leave a stale intent.
      try {await send(`helper hud ${body} clear`);} catch(error) {onError(error);}
    },
  };
}
