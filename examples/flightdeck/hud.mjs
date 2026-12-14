// Player subtitle projection; the caller owns the optional staff HUD transport.
const text = value => typeof value === 'string' ? value.toWellFormed().replace(/[\p{Cc}\p{Cf}\u2028\u2029§]/gu,' ').replace(/\s+/g,' ').trim() : '';

// Budget the whole label, including microphone/cursor; never split a word when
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
  // Registration-notice tasks have no typed marker: they write app schemas
  // into this specific shared-memory subtree, not a player/world objective.
  return /shared\/(?:general|coworlds\/[\w-]+)\/apps\/[^\s]+\.md\b/i.test(task.description ?? '');
}

// The action bar belongs to the player's subtitles, never helper presence/tasks.
export const HUD_ICONS = Object.freeze({listening:'🎙️'});
export function hudLabel(_view) { return ''; }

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
  if (!value || !['listening','partial','sending','final','sent','clear'].includes(value.state) ||
      (value.text !== undefined && typeof value.text !== 'string')) throw Error('Invalid voice HUD state');
  voiceTurnId(value.turn);
  const words = text(value.text);
  if (value.state === 'clear') return '';
  const final = ['sending','final','sent'].includes(value.state);
  const suffix = final ? '' : ' ▌';
  // Reserve space for the wrapper and cursor even for unusually long names.
  const helper = truncateHud(text(value.helper).replace(/^\[AI\]\s*/u,''),24);
  const prefix = `${HUD_ICONS.listening} ${helper ? `[->${helper}] ` : ''}`;
  if (value.state === 'sending' && !words) return `${prefix}…`;
  if (value.state === 'listening' || !words) return final ? '' : `${prefix}▌`;
  return prefix + truncateHud(words,48-prefix.length-suffix.length) + suffix;
}

export function createHudSync({body,helper,send,capture=()=>()=>true,supportsMood=false,onUpdate=()=>{},delayMs=150,finalTtlMs=3500,voiceTtlMs=3000,onError=()=>{},schedule=setTimeout,unschedule=clearTimeout}) {
  if (body !== undefined && !/^h_[\w-]+$/.test(body)) throw Error('Invalid HUD body');
  let desired, sent, displayed, desiredMood, sentMood, displayedMood, timer, flight, closed=false, voiceLabel='', expiry, admitted=false, voiceTurn, finalized=false;
  const publish = (label,source,mood='idle') => {
    if(label===displayed && mood===displayedMood)return;
    displayed=label;displayedMood=mood;onUpdate({text:label,source,mood,at:new Date().toISOString()});
  };
  const retired=new Set();
  const retire=turn=>{if(turn){retired.add(turn);if(retired.size>256)retired.delete(retired.values().next().value);}};
  let fence, retargeting, closing, targetGeneration=0, thinkingUsed=false, moodFlight=Promise.resolve();
  const project = (immediate=false) => {
    fence=capture(body);
    desired=voiceLabel;desiredMood=voiceLabel?'listening':'idle';
    if(timer)unschedule(timer);timer=undefined;
    if(immediate)flush();else if(desired !== sent || desiredMood !== sentMood)arm();
  };
  const clearVoice = () => {
    if(expiry)unschedule(expiry);expiry=undefined;retire(voiceTurn);voiceLabel='';finalized=false;project(true);
  };
  const flush = () => {
    timer=undefined;
    if (closed || !body || retargeting || flight || desired === undefined || desired === sent && desiredMood === sentMood) return;
    const label=desired, mood=desiredMood, source=!label?'clear':'voice';
    const target=body, generation=targetGeneration, pinned=fence;
    let failed=false;
    const admit=()=>!closed && generation===targetGeneration && pinned();
    flight=Promise.resolve().then(async()=>{
      const plain=`helper hud ${target} ${label || 'clear'}`;
      if(!supportsMood || !label)return send(plain,admit);
      try {await send(`helper hud ${target} --mood ${mood} ${label}`,admit);}
      catch(error) {if (!admit() || !/(?:unknown|unsupported|invalid|unrecognized).*(?:--mood|HUD mood)|hud <bodyId>/i.test(error.message)) throw error; supportsMood=false;await send(plain,admit);}
    })
      .then(()=>{if(!admit())return;sent=label;sentMood=mood;publish(label,source,mood);}).catch(error=>{failed=true;onError(error);}).finally(()=>{
        flight=undefined;
        if (!closed && desired !== undefined && (fence !== pinned || desired !== label || desiredMood !== mood)) {
          // Active subtitles bypass the general debounce even behind an RCON flight.
          if(voiceLabel && !finalized)flush();else arm();
        } else if(failed && admit()) {
          // Retry the current projection even without another partial or sidecar event.
          // Debounce failures; never spin or replay after custody loss/close.
          arm();
        }
      });
  };
  const arm = () => {
    if (timer || closed) return;
    timer=schedule(flush,delayMs);timer?.unref?.();
  };
  return {
    // Separate transport: this command never writes the player's ActionBar.
    thinking(active=true) {
      if(closed || !body)return;
      thinkingUsed=true;
      const target=body, pinned=capture(target), generation=targetGeneration;
      const admit=()=>!closed && targetGeneration===generation && pinned();
      moodFlight=moodFlight.then(()=>{if(admit())return send(`helper mood ${target} --mood ${active?'thinking':'idle'} ${active?'💭 Thinking…':'clear'}`,admit);}).catch(onError);
      return moodFlight;
    },
    retarget(next) {
      if(!/^h_[\w-]+$/.test(next))throw Error('Invalid HUD body');
      if(closed || next===body)return;
      const previous=body, admit=capture(previous);
      body=next;targetGeneration++;sent=sentMood=undefined;
      project();
      const switching=Promise.all([retargeting ?? flight,moodFlight]).then(async()=>{
        if(previous && admit())try {if(thinkingUsed)await send(`helper mood ${previous} --mood idle clear`,admit);await send(`helper hud ${previous} clear`,admit);}catch(error){onError(error);}
      });
      retargeting=switching;
      switching.finally(()=>{if(retargeting===switching){retargeting=undefined;project(true);}});
    },
    syncHud(_view) {
      if (closed) return;
      // Initialize/retry blank on reconnect, but never project helper status.
      project();
    },
    voiceHud(value) {
      const label=voiceHudLabel({...value,helper:value?.helper ?? (typeof helper==='function'?helper():helper)});
      if(closed)return;
      if(value.turn) {
        if(retired.has(value.turn))return;
        if(value.state==='clear'){retire(value.turn);if(voiceTurn===value.turn && !finalized)clearVoice();return;}
        if(voiceTurn!==value.turn){retire(voiceTurn);voiceTurn=value.turn;admitted=false;finalized=false;}
      }
      if(value.state==='clear'){retire(voiceTurn);if(!finalized)clearVoice();return;}
      if(!value.turn && value.state==='listening' && admitted){admitted=false;finalized=false;}
      if(finalized)return;
      if(value.state==='listening')admitted=false;
      if(admitted)return; // Ignore a delayed partial/sending POST from the admitted turn.
      voiceLabel=label;if(expiry)unschedule(expiry);
      // Empty PCM sending is still awaiting STT, not an immutable final.
      finalized=['sending','final','sent'].includes(value.state) && !!text(value.text);
      expiry=schedule(clearVoice,finalized?finalTtlMs:voiceTtlMs);expiry?.unref?.();project(true);
    },
    admitTurn(turn, text) {
      // The admitted transcript is authoritative even if it beats its HUD POST.
      if(turn && retired.has(turn) && !(voiceTurn===turn && finalized))return;
      if(turn && voiceTurn && voiceTurn!==turn && voiceLabel && !finalized){retire(turn);return;}
      const label=typeof text==='string' && text.trim() ? voiceHudLabel({state:'final',text,helper:typeof helper==='function'?helper():helper}) : '';
      if(label && label!==voiceLabel) {
        retire(voiceTurn);voiceTurn=turn ?? voiceTurn;
        voiceLabel=label;finalized=true;
        if(expiry)unschedule(expiry);
        expiry=schedule(clearVoice,finalTtlMs);expiry?.unref?.();project(true);
      }
      retire(turn ?? voiceTurn);admitted=true;
      if(!finalized)clearVoice();
    },
    // Adapter reconnect may have lost the external label, even if unchanged.
    invalidate() {
      if(timer)unschedule(timer);timer=undefined;
      if(expiry)unschedule(expiry);expiry=undefined;
      retire(voiceTurn);voiceLabel='';finalized=false;desired=sent=undefined;
    },
    close() {
      if(closing)return closing;
      const admit=capture(body, { clear: true });
      closed=true;if(timer)unschedule(timer);if(expiry)unschedule(expiry);
      closing=(async()=>{
        await retargeting;await flight;await moodFlight;
        // Clear after any in-flight update, so teardown cannot leave a stale intent.
        try {if(body && admit() && thinkingUsed)await send(`helper mood ${body} --mood idle clear`,admit);if(body && admit())await send(`helper hud ${body} clear`,admit);if(admit())publish('','clear');} catch(error) {onError(error);}
      })();
      return closing;
    },
  };
}
