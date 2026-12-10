// Chat markup, safe Markdown rendering, action chips and composer events.
// Pure source fragments: ui.mjs composes scripts in one browser IIFE.
// Browser names resolve in that shared scope, not in this server module.

export const chatHTML = String.raw`  <section id="panel-chat" class="panel" aria-label="Live Chat">
    <section id="introspection" aria-label="Live introspection" hidden><h2>Introspection</h2><p class="muted">Visible summaries and recorded tool activity, not private reasoning. Tool completion is not proof of Minecraft success.</p><div id="introspection-feed"></div></section>
    <div id="chat-list" role="log" aria-live="polite"></div>
    <form id="chat-form" class="composer">
      <label for="chat-input">Message Speaker</label>
      <textarea id="chat-input" placeholder="Ask your helper…" aria-describedby="chat-hint"></textarea>
      <div class="row spread"><small id="chat-hint">Enter send · Shift Enter newline</small><div class="row"><button id="cancel" type="button">Cancel</button><button id="send" class="primary" type="submit">Send</button></div></div>
      <div class="voice-bar"><label for="voice-mode">Voice</label><select id="voice-mode"><option value="off" selected>Off</option><option value="ptt">PTT</option><option value="duplex">Duplex</option></select><button id="voice-record" type="button" aria-label="Hold to talk" aria-pressed="false" aria-describedby="voice-status">Hold to talk · V</button><button id="voice-mic-mute" type="button" aria-pressed="false" aria-keyshortcuts="M" aria-describedby="voice-status" disabled>Mic Mute · M</button><label><input id="voice-wake-word" type="checkbox"> Wake word (Pip) · Duplex only</label><button id="voice-mute" type="button" aria-pressed="true">TTS muted</button><label for="voice-level">Mic</label><meter id="voice-level" min="0" max="1" value="0">0</meter><small id="voice-barge" role="status" data-active="false">Helper jobs unaffected</small></div>
      <div id="voice-status" class="notice" role="status" aria-live="polite"></div>
      <div id="chat-notice" class="notice" role="status"></div>
    </form>
  </section>
`;

export const markdownScript = String.raw`  // Tiny deliberately non-HTML Markdown subset; every token becomes a text node.
  function inlineMarkdown(target, source) { const pattern = /(\*\*([^*\n]+)\*\*|\x60([^\x60\n]+)\x60|\bmc\.[a-z_][a-z0-9_.]*)/gi; let start = 0;
  for (const match of source.matchAll(pattern)) { if (match.index > start) target.append(document.createTextNode(source.slice(start, match.index))); const token = match[2] ? make('strong', match[2]) : match[3] ? make('code', match[3]) : make('span', match[0], 'mc-chip');
  target.append(token); start = match.index + match[0].length; } if (start < source.length) target.append(document.createTextNode(source.slice(start)));
  } function markdown(value) { const root = make('div', undefined, 'markdown');
  let fence = null, code = [], group = null; for (const line of text(value).split('\n')) { if (/^\s*\x60{3}/.test(line)) {
  if (fence) { fence.append(make('code', code.join('\n'))); root.append(fence); fence = null; code = []; } else { fence = make('pre'); group = null; } continue;
  } if (fence) { code.push(line); continue; } const bullet = line.match(/^\s*(?:[-*+] |\d+\. )(.*)$/);
  if (bullet) { if (!group) { group = make('ul'); root.append(group); } const item = make('li'); inlineMarkdown(item, bullet[1]); group.append(item);
  } else { group = null; const p = make('p'); inlineMarkdown(p, line); root.append(p); } } if (fence) { fence.append(make('code', code.join('\n'))); root.append(fence); }
  return root; } `;

export const chatScript = String.raw`  function renderChat() { const target = $('chat-list'); const nearBottom = (target.scrollHeight - target.scrollTop - target.clientHeight) < 80; rememberDetails(target); target.replaceChildren(); const stamp = item => { const value = item.time ?? item.at ?? item.data?.at; const n = new Date(value).getTime(); return Number.isFinite(n) ? n : 0; };
  const chat = [...list(overview.chat)].sort((a, b) => Number.isFinite(a.seq) && Number.isFinite(b.seq) ? a.seq - b.seq : stamp(a) - stamp(b));
  const hud = []; let lastHud;
  for (const entry of messages) { if(entry.type !== 'hud.update' || typeof entry.data?.text !== 'string') continue;
    if(entry.data.text !== lastHud) hud.push(entry); lastHud=entry.data.text; }
  let hudIndex=0; const appendHud = until => { while(hudIndex<hud.length && stamp(hud[hudIndex])<=until) {
    const entry=hud[hudIndex++], chip=make('p','HUD · ' + (entry.data.text || 'clear'),'hud-chip'); chip.title=time(entry.data.at ?? entry.time); target.append(chip);
  } };
  const turns = [], byMessage = new Map(), orphans = new Map(); let turn;
  // message_id names the triggering user, not the bubble that owns the receipts.
  for (const message of chat) {
    if (!turn || message.role === 'user') { turn = {key:'turn:' + (message.id ?? message.seq ?? turns.length), messages:[], actions:[]}; turns.push(turn); }
    turn.messages.push(message); if (message.id !== undefined) byMessage.set(message.id, turn);
  }
  for (const action of actions.values()) {
    let owner = action.message_id == null ? undefined : byMessage.get(action.message_id);
    if (!owner) { const key = action.message_id == null ? 'unlinked' : 'missing:' + action.message_id;
      if (!orphans.has(key)) orphans.set(key, {key, messages:[], actions:[]}); owner = orphans.get(key); }
    owner.actions.push(action);
  }
  if (!chat.length && !actions.size && !hud.length) empty(target, 'Ready for a conversation. No messages reported yet.');
  for (const item of [...turns, ...orphans.values()]) {
    let reply;
    for (const message of item.messages) { appendHud(stamp(message)); const user = message.role === 'user'; const row = make('article', undefined, 'entry bubble ' + (user ? 'user' : 'cogent'));
      const header = make('header'); header.append(make('strong', message.receipt === true ? 'Minecraft shown receipt' : user ? 'user' : 'cogent'), make('small', time(message.time ?? message.at))); row.append(header, markdown(message.text)); target.append(row);
      if (!user) reply = row;
    }
    if (!item.actions.length) continue;
    if (!reply) { reply = make('article', undefined, 'entry bubble cogent'); reply.append(make('strong', 'Cogent activity', 'muted')); target.append(reply); }
    reply.append(actionGroup(item.actions, item.key));
  }
  appendHud(Infinity);
  if (nearBottom) target.scrollTop = target.scrollHeight; }
  function actionGroup(items, key) {
    const done = items.filter(action => action.status === 'done').length;
    const failed = items.filter(action => ['rejected','failed','stuck','cancelled','deadline'].includes(action.status)).length;
    const current = [...items].reverse().find(action => {
      if (!(action._event === 'action.start' || ['running','started','accepted','admitted'].includes(action.status))) return false;
      const body = action.body ?? action.args?.body;
      const selected = overview.status?.body?.body ?? overview.status?.body;
      const age = Date.now() - new Date(action.time ?? action.started).getTime();
      if (streamStale || overview.status?.connected === false || !Number.isFinite(age) || age < 0 || age >= 30000) return false;
      if (body != null && body !== selected) return false;
      if (action.source === 'controller' && (body == null || selected == null)) return false;
      const ordered = [...actions.values()].sort((a,b) => new Date(a.started ?? a.time).getTime() - new Date(b.started ?? b.time).getTime() || new Date(a.time ?? a.started).getTime() - new Date(b.time ?? b.started).getTime());
      const settled = candidate => candidate.source === 'controller' && candidate.job_id && ordered.some(other =>
        (other.body ?? other.args?.body) === body && other.source === 'controller' && other.job_id === candidate.job_id &&
        ['done','deadline','failed','cancelled'].includes(other.status));
      if (settled(action) && ['running','started','accepted','admitted'].includes(action.status)) return false;
      const stop = ordered.findLast(other => (other.body ?? other.args?.body) === body && other.op === 'mc.stop' && other.status === 'done');
      const afterStop = other => !stop || other === stop || new Date(other.started ?? other.time).getTime() > new Date(stop.time ?? stop.started).getTime();
      if (!afterStop(action)) return false;
      const latest = ordered.findLast(other => (other.body ?? other.args?.body) === body && afterStop(other) &&
        ((other.source === 'controller' && other.job_id &&
          !(settled(other) && ['running','started','accepted','admitted'].includes(other.status))) || (other.op === 'mc.stop' && other.status === 'done')));
      if (latest && ordered.indexOf(latest) > ordered.indexOf(action)) return false;
      if (action.source !== 'controller' || !action.job_id) return true;
      return latest === action;
    });
    const summary = current ? 'Working: ' + text(current.op) + ' · ' + items.length + ' ops (' + done + ' ok, ' + failed + ' failed)' : items.length + ' ops · ' + done + ' done · ' + failed + ' failed';
    const group = make('details', undefined, 'action-group'); group.dataset.key = 'action-group:' + key; group.open = expanded.get(group.dataset.key) === true;
    group.append(make('summary', summary), ...items.map(actionChip)); return group;
  }
  function actionChip(action) { const state = action.status ?? 'unknown'; const chip = details(text(action.direction) + ' · ' + text(action.op) + ' · ' + text(state) + (action.code !== undefined ? ' · ' + text(action.code) : '') + (action.latency_ms !== undefined ? ' · ' + text(action.latency_ms) + 'ms' : '') + (action.source === 'controller' ? ' · controller · ' + Object.entries(action.progress ?? {}).map(([key,value])=>key + ' ' + value).join(' · ') : ''), action, 'action:' + action.id);
  chip.className = 'action' + (['rejected','failed','stuck','cancelled','deadline'].includes(state) ? ' bad' : ''); chip.title = action.note ?? ''; return chip; }
`;

export const chatEventsScript = String.raw`$('chat-form').addEventListener('submit', async event => { event.preventDefault();
  const input = $('chat-input'); const message = input.value.trim(); if (!message || inFlight) return; inFlight = true; $('send').disabled = true; $('chat-notice').textContent = 'Sending…';
  voice.interrupt(); try { await post('/api/chat', {text:message}); if (input.value.trim() === message) input.value = '';
  $('chat-notice').textContent = 'Accepted. Waiting for streamed updates.'; } catch (error) { $('chat-notice').textContent = error.message; localError('Chat request failed', error.message); } finally { inFlight = false; $('send').disabled = false; }
  }); $('chat-input').addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); $('chat-form').requestSubmit(); }
  }); $('cancel').addEventListener('click', async () => { $('cancel').disabled = true;
  voice.interrupt(); try { await post('/api/cancel', {}); $('chat-notice').textContent = 'Cancel requested. Waiting for streamed outcome.'; } catch (error) { $('chat-notice').textContent = error.message; localError('Cancel request failed', error.message); } finally { $('cancel').disabled = false; }
  }); `;