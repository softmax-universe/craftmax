// Read-only intent projection; the caller owns the optional staff HUD transport.
const active = new Set(['running','active','in_progress','working','building','verifying','assigned']);
const inactive = new Set(['done','completed','failed','cancelled','canceled','rejected','blocked','paused','pending','queued','ended']);
const text = value => typeof value === 'string' ? value.replace(/[\p{Cc}\p{Cf}§]/gu,' ').replace(/\s+/g,' ').trim() : '';

// Budget the whole label, including quotes/progress; never split a word when
// there is a usable boundary, or leave a dangling UTF-16 surrogate.
export function truncateHud(value, limit=48) {
  const label=text(value);
  if(label.length<=limit)return label;
  let head=label.slice(0,limit-1).replace(/[\uD800-\uDBFF]$/u,'');
  const boundary=head.lastIndexOf(' ');
  if(label[head.length]!==' ' && boundary>0)head=head.slice(0,boundary);
  return head.trimEnd()+'…';
}

export function housekeeping(task) {
  if (task.housekeeping === true || task.kind === 'housekeeping' || task.type === 'housekeeping') return true;
  // v4's registration-notice tasks have no typed marker: they write app schemas
  // into this specific shared-memory subtree, not a player/world objective.
  return /shared\/(?:general|coworlds\/[\w-]+)\/apps\/[^\s]+\.md\b/i.test(task.description ?? '');
}

// Pip's above-head icons. Emoji count against the same 48-unit label budget.
export const HUD_ICONS = Object.freeze({listening:'🎧',thinking:'💭',done:'✨',working:'⛏️'});
const withIcon = (icon,label,limit=48) => label ? `${icon} ${truncateHud(label,limit-icon.length-1)}` : label;
const moodIcon = {done:HUD_ICONS.done,working:HUD_ICONS.working,revising:HUD_ICONS.working,thinking:HUD_ICONS.thinking};

export function hudLabel(view) {
  const {body,watchdog}=view.status ?? {};
  if(watchdog && (!body || !watchdog.body || watchdog.body===(body.body ?? body)))return watchdog.paused ? 'Paused: no net progress' : 'Stalled: pause unconfirmed';
  if (view.presence) {
    // native-deck reuses mood 'done' to show Pip's spoken reply verbatim; only completion labels get sparkles.
    const label = text(view.presence.label ?? '');
    const icon = view.presence.mood === 'done' && !/^Done\b/.test(label) ? undefined : moodIcon[view.presence.mood];
    return icon ? withIcon(icon,label) : truncateHud(view.presence.label ?? '');
  }
  const task = (view.tasks ?? []).find(t => !housekeeping(t) && !inactive.has(t.status ?? t.state) &&
    t.loop?.phase !== 'ended' && (active.has(t.status ?? t.state) || !!t.loop?.phase));
  // Descriptions/chat/intent may contain raw session rules or multi-sentence
  // prompts, not a task title. Do not echo them into the ActionBar.
  // Tool-call activity is internal bookkeeping, not a player-facing intent.
  let label = task && [task.title,task.name,task.goal].map(text).find(value => value && !/^Using(?:\s|$)/i.test(value));
  const thinking = !label && (task || view.status?.busy === true);
  if (thinking) label = 'Thinking…';
  if (!label) return '';
  // The staff command reserves a bare, case-insensitive "clear" for idle.
  if (label.toLowerCase() === 'clear') label = `Task: ${label}`;
  // Only explicit percent fields or numeric progress (0..100) are percentages;
  // loop phase/counters and elapsed time must never invent progress.
  const progress = task?.progress_pct ?? task?.progress_percent ?? task?.progress;
  const suffix = typeof progress === 'number' && Number.isFinite(progress) && progress >= 0 && progress <= 100 ? ` (${Math.round(progress)}%)` : '';
  return withIcon(thinking ? HUD_ICONS.thinking : HUD_ICONS.working,label,48-suffix.length) + suffix;
}

export function voiceTurnId(value) {
  if(value !== undefined && (typeof value !== 'string' || !/^[\w-]{1,64}$/.test(value)))throw Error('Invalid voice turn');
  return value;
}
// Browser mirror projection of the same bounded payload: sanitized words only, never an admitted chat turn.
export function voiceHudMirror(value) {
  voiceHudLabel(value);
  return {state:value.state,turn:value.turn,text:value.state==='clear'?'':truncateHud(value.text,160),source:'macos-ptt',key:'Right ⌥'};
}

export function voiceHudLabel(value) {
  if (!value || !['listening','partial','sending','clear'].includes(value.state) ||
      (value.text !== undefined && typeof value.text !== 'string')) throw Error('Invalid voice HUD state');
  voiceTurnId(value.turn);
  const words = text(value.text);
  if (value.state === 'clear') return '';
  if (value.state === 'listening') return `${HUD_ICONS.listening} Listening…`;
  // "sending" is the PTT client's wire state (audio sent to Pip); above Pip's head it reads as heard/thinking.
  const prefix = value.state === 'sending' ? `${HUD_ICONS.thinking} Heard: ` : `${HUD_ICONS.listening} Listening: `;
  return words ? `${prefix}"${truncateHud(words,48-prefix.length-2)}"` : value.state === 'sending' ? `${HUD_ICONS.thinking} Thinking…` : `${HUD_ICONS.listening} Listening…`;
}

export function createHudSync({body,send,capture=()=>()=>true,supportsMood=false,onUpdate=()=>{},delayMs=150,minDwellMs=2000,voiceTtlMs=3000,now=Date.now,onError=()=>{},schedule=setTimeout,unschedule=clearTimeout}) {
  if (body !== undefined && !/^h_[\w-]+$/.test(body)) throw Error('Invalid HUD body');
  let desired, sent, displayed, desiredMood, sentMood, displayedMood, taskMood='idle', timer, flight, closed=false, taskLabel='', voiceLabel='', expiry, admitted=false, voiceTurn, lastTaskSentAt=0;
  const publish = (label,source,mood='idle') => {
    if(label===displayed && mood===displayedMood)return;
    displayed=label;displayedMood=mood;onUpdate({text:label,source,mood,at:new Date().toISOString()});
  };
  const retired=new Set();
  const retire=turn=>{if(turn){retired.add(turn);if(retired.size>256)retired.delete(retired.values().next().value);}};
  let fence, retargeting, closing, targetGeneration=0;
  const project = (immediate=false) => {
    fence=capture(body);
    desired=voiceLabel || taskLabel;desiredMood=voiceLabel?'listening':taskMood;
    if(timer)unschedule(timer);timer=undefined;
    if(immediate)flush();else if(desired !== sent || desiredMood !== sentMood)arm();
  };
  const clearVoice = () => {
    if(expiry)unschedule(expiry);expiry=undefined;voiceLabel='';project(true);
  };
  const flush = () => {
    timer=undefined;
    if (closed || !body || retargeting || flight || desired === undefined || desired === sent && desiredMood === sentMood) return;
    const label=desired, mood=desiredMood, source=!label?'clear':voiceLabel?'voice':'task';
    const target=body, generation=targetGeneration, pinned=fence;
    const admit=()=>!closed && generation===targetGeneration && pinned();
    flight=Promise.resolve().then(async()=>{
      const plain=`helper hud ${target} ${label || 'clear'}`;
      if(!supportsMood || !label)return send(plain,admit);
      try {await send(`helper hud ${target} --mood ${mood} ${label}`,admit);}
      catch(error) {if (!admit()) throw error; supportsMood=false;await send(plain,admit);}
    })
      .then(()=>{if(!admit())return;sent=label;sentMood=mood;if(source==='task')lastTaskSentAt=now();else if(source==='clear')lastTaskSentAt=0;publish(label,source,mood);}).catch(onError).finally(()=>{
        flight=undefined;
        if (!closed && desired !== undefined && (fence !== pinned || desired !== label || desiredMood !== mood)) arm();
      });
  };
  const arm = () => {
    if (timer || closed) return;
    const wait = !voiceLabel && desired && sent && lastTaskSentAt
      ? Math.max(delayMs, minDwellMs - Math.max(0, now() - lastTaskSentAt))
      : delayMs;
    timer=schedule(flush,wait);
  };
  return {
    retarget(next) {
      if(!/^h_[\w-]+$/.test(next))throw Error('Invalid HUD body');
      if(closed || next===body)return;
      const previous=body, admit=capture(previous);
      body=next;targetGeneration++;sent=sentMood=undefined;lastTaskSentAt=0;
      taskLabel='';taskMood='idle';project();
      const switching=Promise.resolve(retargeting ?? flight).then(async()=>{
        if(previous && admit())try {await send(`helper hud ${previous} clear`,admit);}catch(error){onError(error);}
      });
      retargeting=switching;
      switching.finally(()=>{if(retargeting===switching){retargeting=undefined;project(true);}});
    },
    syncHud(view) {
      if (closed) return;
      taskLabel=hudLabel(view);taskMood=view.presence?.mood ?? (taskLabel?'thinking':'idle');
      const label=voiceLabel || taskLabel;
      if(label !== desired || (voiceLabel?'listening':taskMood)!==desiredMood)project();else if(desired !== sent || desiredMood !== sentMood)arm();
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
    invalidate() {
      if(timer)unschedule(timer);timer=undefined;
      if(expiry)unschedule(expiry);expiry=undefined;
      retire(voiceTurn);voiceLabel='';desired=sent=undefined;
    },
    close() {
      if(closing)return closing;
      const admit=capture(body, { clear: true });
      closed=true;if(timer)unschedule(timer);if(expiry)unschedule(expiry);
      closing=(async()=>{
        await retargeting;await flight;
        // Clear after any in-flight update, so teardown cannot leave a stale intent.
        try {if(body && admit())await send(`helper hud ${body} clear`,admit);if(admit())publish('','clear');} catch(error) {onError(error);}
      })();
      return closing;
    },
  };
}
