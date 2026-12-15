export const chatHTML = `<div id="chat-list" role="log" aria-live="polite" aria-relevant="additions text"></div>
  <small id="latency-badge" role="status"></small>
  <div id="hud-whisper" hidden></div>
  <div id="voice-mirror" class="voice-mirror" role="status" aria-live="polite" hidden><b id="voice-mirror-badge"></b> <span id="voice-mirror-text"></span></div>
  <form id="chat-form" class="composer">
    <div class="composer-line">
      <button id="voice-record" type="button" aria-label="Hold V to talk" aria-pressed="false" title="Hold V to talk" hidden>Hold V</button>
      <textarea id="chat-input" rows="1" aria-label="Message helper" placeholder="Ask your helper…" aria-keyshortcuts="/"></textarea>
      <button id="send" class="primary" type="submit">Send ↵</button>
    </div>
    <div class="row voice-options">
      <label>Voice <select id="voice-mode"><option value="off" selected>Off</option><option value="ptt">PTT</option><option value="duplex">Duplex</option></select></label>
      <button id="voice-mute" type="button" aria-pressed="true" hidden>TTS muted</button>
      <span id="duplex-controls" class="row" hidden>
        <button id="voice-mic-mute" type="button" aria-pressed="false" aria-keyshortcuts="M">Mic Mute · M</button>
        <label><input id="voice-wake-word" type="checkbox"> <span id="wake-label">Wake word</span></label>
        <small id="voice-barge" role="status" data-active="false"></small>
      </span>
    </div>
    <div id="voice-status" class="notice" role="status" hidden></div>
    <div id="steer-context" class="row" hidden><span id="steer-pill" class="badge"></span><button id="steer-clear" type="button" aria-label="Clear steer target">✕</button></div>
    <div id="chat-notice" class="notice" role="status"></div>
  </form>`;

export const markdownScript = String.raw`  // Tiny deliberately non-HTML Markdown subset; every token becomes a text node.
  function inlineMarkdown(target, source) { const pattern = /(\*\*([^*\n]+)\*\*|\x60([^\x60\n]+)\x60|\bmc\.[a-z_][a-z0-9_.]*)/gi; let start = 0;
  for (const match of source.matchAll(pattern)) { if (match.index > start) target.append(document.createTextNode(source.slice(start, match.index))); const token = match[2] ? make('strong', match[2]) : match[3] ? make('code', match[3]) : make('span', match[0], 'mc-chip');
  target.append(token); start = match.index + match[0].length; } if (start < source.length) target.append(document.createTextNode(source.slice(start)));
  } function markdown(value) {
  if (value && typeof value === 'object') return inspection(value);
  try { const parsed = JSON.parse(value); if (parsed && typeof parsed === 'object') return inspection(parsed); } catch (_) {}
  const root = make('div', undefined, 'markdown');
  const finishCode = (fence,code) => {
    const source = code.join('\n');
    try { const value = JSON.parse(source); if (value && typeof value === 'object') return inspection(value); } catch (_) {}
    fence.append(make('code',source)); return fence;
  };
  let fence = null, code = [], group = null; for (const line of text(value).split('\n')) { if (/^\s*\x60{3}/.test(line)) {
  if (fence) { root.append(finishCode(fence,code)); fence = null; code = []; } else { fence = make('pre'); group = null; } continue;
  } if (fence) { code.push(line); continue; } const bullet = line.match(/^\s*(?:[-*+] |\d+\. )(.*)$/);
  if (bullet) { if (!group) { group = make('ul'); root.append(group); } const item = make('li'); inlineMarkdown(item, bullet[1]); group.append(item);
  } else { group = null; const p = make('p'); inlineMarkdown(p, line); root.append(p); } } if (fence) { root.append(finishCode(fence,code)); }
  return root; } `;

export const chatScript = String.raw`
  const layers = {ops:false,tools:false,thought:false,hud:false,scope:false};
  for (const key of Object.keys(layers)) $('filter-' + key).addEventListener('click', () => {
    layers[key] = !layers[key];
    const button = $('filter-' + key);
    button.setAttribute('aria-pressed',String(layers[key]));
    if (key === 'scope') button.title = layers[key] ? 'Showing the whole fleet' : 'Showing the selected helper only';
    scheduleRender();
  });
  const failedStatus = status => ['refused','rejected','failed','stuck','cancelled','deadline','timed_out'].includes(status);
  const sensorOps = new Set(['query','recipe','bodies','build_status','clear_status','grounding','events','state']);
  const stamp = item => {
    const value = item?.time ?? item?.at;
    return typeof value === 'number' ? value : Date.parse(value) || 0;
  };
  const actionLayer = action => /^mc[._]/.test(action.op ?? '') && !sensorOps.has(action.op.slice(3)) ? 'ops' : 'tools';
  function adapterReceiptId(value) {
    for (let depth = 0; depth < 8 && value && typeof value === 'object'; depth++) {
      if (value.error) return;
      if (value.source) return value.source === 'adapter' ? value.id : undefined;
      value = value.result ?? value.value;
    }
  }
  const wireKey = (action,id) => JSON.stringify([action.body,String(action.op).replace(/^mc_/,'mc.'),String(id)]);
  function timelineActions() {
    const combined = new Map(actions);
    for (const entry of messages) {
      if (entry.type !== 'bus') continue;
      const {publisher,event} = object(entry.data), params = object(event?.params);
      const id = params.request_id ?? event?.id;
      if (id == null || actions.has(id)) continue;
      if (['act','pull','craftmax.act'].includes(event.type)) {
        const payload = object(params.args);
        const op = params.op ?? params.actuator ?? params.sensor;
        if (!op) continue;
        combined.set(id,{id,op,publisher,time:entry.time,first_event:entry.id,body:params.body ?? payload.body,
          args:payload.args ?? payload,status:'pending'});
      } else if (['answered','craftmax.act.result'].includes(event.type) && combined.has(id)) {
        combined.set(id,{...combined.get(id),...actionOutcome(params),receipt:params});
      }
    }
    const sources = [overview.status?.live_activity,...list(overview.tasks).map(task => task.live_activity)];
    for (const [sourceIndex,activity] of sources.entries()) {
      const pending=new Map();
      for (const [index,event] of list(activity?.activity_tail).entries()) {
        if (!['tool','result'].includes(event.kind) || !event.tool) continue;
        const id=event.kind==='result' && pending.get(event.tool) ||
          'cognitive:' + sourceIndex + ':' + event.tool + ':' + event.at + ':' + index;
        combined.set(id,{...event,id,op:event.tool,
          publisher:sourceIndex ? 'factory/builder/' + overview.tasks[sourceIndex-1].id : 'speaker'});
        if (event.kind==='tool') pending.set(event.tool,id); else pending.delete(event.tool);
      }
    }
    // Logical actions retain the observed caller's publisher. Compare exact
    // receipt IDs so independent calls with identical arguments remain visible.
    const mirrored = new Set();
    for (const action of combined.values()) {
      if (action.wire_id != null) continue;
      mirrored.add(wireKey(action,action.id));
      const receiptId = adapterReceiptId(action.receipt);
      if (receiptId != null) mirrored.add(wireKey(action,receiptId));
    }
    return [...combined.values()].filter(action => action.wire_id == null ||
      !mirrored.has(wireKey(action,action.wire_id)));
  }
  function actionTitle(action) {
    return [action.op, action.status ?? 'pending', action.code,
      Number.isFinite(action.latency_ms) ? milliseconds(action.latency_ms) : null].filter(value => value != null).join(' · ');
  }
  function actionChip(action) {
    const node = details(actionTitle(action),action,'action:' + action.id);
    node.className = 'receipt' + (failedStatus(action.status) ? ' bad' : '');
    node.dataset.tone = statusTone(action.status);
    node.firstChild.insertBefore(feedMark(actionLayer(action) === 'ops' ? '◆' : '⚙','Operation'),node.firstChild.firstChild);
    node.firstChild.append(make('span','●','status-dot'));
    return node;
  }
  function bubble(message) {
    const user = message.role === 'user', thought = message.role === 'thought' || message.type === 'chat.thought';
    const node = make('article',undefined,'bubble ' + (thought ? 'thought' : user ? 'user' : 'cogent'));
    const label = thought ? '💭 Thinking' : message.receipt === true || message.role === 'shown' ? '✓' :
      message.role === 'delegation' || message.type === 'delegation' ? 'Task delegation' : user ? 'You' :
      list(overview.bodies).find(body => message.body != null && body.body === message.body)?.name ?? 'Helper';
    const header = make('header');
    node.dataset.tone = thought ? 'thinking' : message.type === 'error' || message.role === 'error' ? 'error' : user ? 'user' : 'reply';
    header.append(feedMark(thought ? '·' : user ? '↑' : '✦',thought ? 'Thought' : user ? 'User turn' : 'Helper reply'),make('strong',label,'sender-label'),make('small',time(message.time ?? message.at)));
    if (user) {
      const turn=list(overview.latency).find(t=>t.id===message.id);
      if(turn){const ack=make('small');ack.dataset.turnAck=turn.id;header.append(ack);node.turnAck=ack;node.turn=turn;}
    }
    if (user && message.steering === true) header.append(make('small','steering','steering-badge'));
    if (label === '✓') header.setAttribute('aria-label','Shown receipt');
    node.append(header,markdown(message.text ?? message.title ?? message.task));
    return node;
  }
  function chatRows() {
    const rows = [...list(overview.chat), ...list(overview.thoughts)].map((message,index) => ({key:'chat:' + (message.id ?? message.seq ?? index),
      visible:layers.thought || (message.role !== 'thought' && message.type !== 'chat.thought'),
      value:message, kind:'chat', time:stamp(message), order:message.seq ?? index}));
    for (const action of timelineActions()) {
      const body = action.body ?? action.args?.body;
      const visible = layers[actionLayer(action)] && (layers.scope || body == null || body === selectedId());
      rows.push({key:'op:' + action.id,value:action,kind:'op',body,visible,time:stamp(action),order:Number(action.first_event) || 0});
    }
    for (const entry of messages) {
      const data = object(entry.data), body = data.body ?? null;
      const visible = layers.hud && (layers.scope || (body != null && body === selectedId()));
      const milestone = entry.type === 'presence.update' && data.milestoneText;
      if (!milestone && (entry.type !== 'hud.update' || typeof data.text !== 'string')) continue;
      const label = (milestone || data.text).trim();
      if (!label || label.toLowerCase() === 'clear') {
        rows.push({kind:'hud-clear',visible:false,time:stamp(entry),order:Number(entry.id) || 0});
        continue;
      }
      rows.push({key:'hud:' + (entry.id ?? rows.length),visible,value:{body,label,milestone:!!milestone,mood:data.mood ?? (milestone ? 'done' : 'working')},
        kind:'hud',time:stamp(entry),order:Number(entry.id) || 0});
    }
    // Hidden rows still mark boundaries in the ordered timeline.
    rows.sort((a,b) => a.time-b.time || a.order-b.order);
    const display = [];
    const builder = row => row?.kind === 'op' ? /^factory\/builder\/([^/]+)$/.exec(row.value.publisher ?? '')?.[1] : null;
    for (let i = 0; i < rows.length;) {
      const first = rows[i++], task = builder(first), burst = [first];
      if (!first.visible) continue;
      if (first.kind === 'hud' && !first.value.milestone) {
        let latest = first;
        while (rows[i]?.visible && rows[i].kind === 'hud' && !rows[i].value.milestone && rows[i].value.body === first.value.body) latest = rows[i++];
        display.push({...first,value:latest.value});
        continue;
      }
      if (task) while (rows[i]?.visible && builder(rows[i]) === task && rows[i].body === first.body) burst.push(rows[i++]);
      if (burst.length === 1) display.push(first);
      else {
        display.push({key:'burst:' + first.key,kind:'burst',value:{task,steps:burst.map(row => row.value)}});
        display.push(...burst.filter(row => failedStatus(row.value.status)));
      }
    }
    return display;
  }
  const chatNodes = new Map(), settledTurns = new Map();
  function turnAckText(turn) {
    const fmt=n=>Number.isFinite(n)?Math.round(n)+'ms':'—';
    if(Number.isFinite(turn.submit_to_first_reply_ms))return 'Received · Reply '+fmt(turn.submit_to_first_reply_ms);
    const message=list(overview.chat).find(m=>m.id===turn.id), body=turn.body;
    let outcome=turn.outcome ?? settledTurns.get(turn.id);
    const later=list(overview.chat).find(m=>m.body===body && m.role!=='user' &&
      ['cogent','shown','error'].includes(m.role) && stamp(m)>=turn.acked_at &&
      (!turn.job_id || m.message_id===turn.id || m.message_id===turn.job_id));
    const helper=list(overview.bodies).find(b=>b.body===body);
    // Only use body-local idle evidence for admitted jobs/steers, never a stale
    // selected-helper idle snapshot while a new Fast request is in flight.
    const idle=(turn.job_id || message?.steering) && (helper?.assignment==='idle' ||
      overview.status?.body===body && overview.status?.busy===false);
    if(!outcome && (turn.settled_at!=null || later || idle))outcome=later?.role==='error'?'failed':'settled';
    if(outcome){
      settledTurns.set(turn.id,outcome);
      while(settledTurns.size>600)settledTurns.delete(settledTurns.keys().next().value);
      return 'Received · '+(outcome==='failed'?'Failed':outcome==='cancelled'?'Cancelled':message?.steering?'Steered':'Settled');
    }
    return 'Received · 💭 Thinking… '+fmt(Math.max(0,Date.now()-(turn.submitted_at ?? turn.acked_at)));
  }
  function renderChat() {
    const target = $('chat-list');
    const atBottom = target.scrollHeight - target.scrollTop - target.clientHeight <= 48;
    const top = target.scrollTop;
    const rows = chatRows();
    if (!rows.length) rows.push({key:'empty',kind:'empty',value:'No messages yet'});
    let cursor = target.firstChild;
    const retained = new Set();
    let changed = false;
    for (const row of rows) {
      const signature = JSON.stringify(row.value);
      let cached = chatNodes.get(row.key);
      if (row.kind === 'hud' && cached && cached.signature !== signature) {
        cached.node.dataset.tone = statusTone(row.value.mood);
        cached.node.replaceChildren(feedMark('●',row.value.mood),make('span',row.value.label));
        cached.signature = signature;
        changed = true;
      }
      if (cached?.signature !== signature) {
        const old = cached?.node;
        if (old) {
          rememberDetails(old);
          if (old.dataset.key) expanded.set(old.dataset.key, old.open);
        }
        let node;
        if (row.kind === 'chat') node = bubble(row.value);
        else if (row.kind === 'op') node = actionChip(row.value);
        else if (row.kind === 'burst') {
          const {task,steps} = row.value;
          const ok = steps.filter(step => step.status === 'done').length;
          const failed = steps.filter(step => failedStatus(step.status)).length;
          node = details('Builder ' + task + ' · ' + steps.length + ' steps (' + ok + ' ok / ' + failed +
            ' refused) · latest: ' + actionTitle(steps.at(-1)),undefined,row.key);
          node.replaceChildren(node.firstChild,...steps.filter(step => !failedStatus(step.status)).map(actionChip));
          node.className = 'receipt burst';
        } else if (row.kind === 'hud') {
          node = make('p',undefined,'hud-chip'); node.dataset.tone = statusTone(row.value.mood);
          node.append(feedMark('●',row.value.mood),make('span',row.value.label));
        } else node = make('p',row.value,'empty');
        if (old) {
          if (cursor === old) cursor = old.nextSibling;
          old.remove();
        }
        cached = {node,signature};
        chatNodes.set(row.key,cached);
      }
      retained.add(row.key);
      if (cached.node === cursor) cursor = cursor.nextSibling;
      else { target.insertBefore(cached.node,cursor); changed = true; }
    }
    for (const [key,{node}] of chatNodes) if (!retained.has(key)) {
      if (node.dataset.key) expanded.set(node.dataset.key,node.open);
      rememberDetails(node);
      node.remove(); chatNodes.delete(key); changed = true;
    }
    if (changed) target.scrollTop = atBottom ? target.scrollHeight : top;
  }
  function renderWhisper() {
    const status = object(overview.status);
    const whisper = (status.hud_source === 'voice' ? status.hud : overview.presence?.label || status.hud)?.trim();
    const verb = rosterVerb(selectedBody());
    $('hud-whisper').hidden = !whisper || whisper === 'clear' || whisper === verb;
    $('hud-whisper').textContent = whisper ?? '';
  }
  let voiceMode;
  function syncVoice() {
    const mode = $('voice-mode').value || 'off';
    if (mode !== voiceMode || mode === 'ptt' && $('voice-record').getAttribute('aria-pressed') !== 'true')
      if (mode === 'ptt') $('voice-record').textContent = '🎙 Hold V';
    voiceMode = mode;
    $('voice-record').hidden = mode !== 'ptt';
    $('voice-mute').hidden = mode === 'off';
    $('duplex-controls').hidden = mode !== 'duplex';
    $('voice-status').hidden = mode === 'off';
    const names = list(overview.bodies).map(body => body.name).filter(Boolean);
    $('wake-label').textContent = names.length ? 'Wake word (' + names.join(', ') + ')' : 'Wake word';
  }
  $('voice-mode').addEventListener('change',syncVoice);
  const input = $('chat-input');
  function resizeInput() {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight,120) + 'px';
  }
  input.addEventListener('input',resizeInput);
  input.addEventListener('keydown',event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault(); $('chat-form').requestSubmit();
    }
  });
  let sending = false, steerTarget = null;
  const bboxText = box => box ? [box.min.x,box.min.y,box.min.z].join(',') + '..' + [box.max.x,box.max.y,box.max.z].join(',') : 'unknown';
  function setSteerTarget(target) {
    steerTarget = target ?? null;
    $('steer-context').hidden = !steerTarget;
    $('steer-pill').textContent = steerTarget ? 'Steer · ' + steerTarget.name + ' · ' + bboxText(steerTarget.bbox) : '';
    if (steerTarget) { input.focus(); }
  }
  $('steer-clear').addEventListener('click',() => setSteerTarget(null));
  $('chat-form').addEventListener('submit',async event => {
    event.preventDefault();
    const typed = input.value.trim(), target = steerTarget;
    if (!typed || sending) return;
    if (target && !currentSteer(target.request)) {
      $('chat-notice').textContent = 'Steering target changed. Select it again or clear it.';
      return;
    }
    sending = true; $('send').disabled = true;
    $('chat-notice').textContent = 'Sending…';
    voice.interrupt();
    try {
      await post('/api/chat',{text:typed,...(target ? {steer:{...target.request,mode:'steer'}} : {})});
      if (input.value.trim() === typed) { input.value = ''; resizeInput(); if (steerTarget === target) setSteerTarget(null); }
      $('chat-notice').textContent = '';
    } catch(error) {
      $('chat-notice').textContent = error.message;
      localError('Chat request failed',error.message);
    } finally { sending = false; $('send').disabled = false; }
  });
`;
