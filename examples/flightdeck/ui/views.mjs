export function mountViews({ window = {}, document, queryRoute, scheduleFlush, palette = {}, onTabSelect } = {}) {
  const node = id => document?.getElementById?.(id);
  const canBuildDom = typeof document?.createElement === 'function';
  const TABS = ['build', 'memory', 'events', 'kb', 'diagnostics', 'settings'];
  const bodyStates = new Map();
  const observedBodies = new Set();
  let lastSafety = null;
  function pinSafety(entry) {
    if (!entry || (lastSafety && (entry.seq ?? -1) <= (lastSafety.seq ?? -1))) return;
    lastSafety = entry;
    if (node('safety-notice')) {
      node('safety-notice').hidden = false;
      node('safety-notice').textContent = `Last safety/operation outcome · ${entry.text}`;
    }
  }
  const chatEntries = [];
  const memoryEntries = [];
  const eventEntries = [];
  let currentVoxels = [];
  let selectedY = null;
  let busFilter = 'all';
  let activeTab = 'build';
  let chatInitialized = false;
  const filters = { ops: true, tools: true, thoughts: true, hud: false };

  const readStore = key => {
    try { return window?.localStorage?.getItem?.(key); } catch { return null; }
  };
  const writeStore = (key, val) => {
    try { window?.localStorage?.setItem?.(key, val); } catch {}
  };

  try {
    const saved = readStore('craftmax.deck.filters');
    if (saved) Object.assign(filters, JSON.parse(saved));
  } catch {}
  const savedTab = readStore('craftmax.deck.tab');
  if (savedTab !== 'settings' && TABS.includes(savedTab)) activeTab = savedTab;

  let splitRatio = Number(readStore('craftmax.deck.split'));
  const workspace = node('workspace'), splitter = node('splitter');
  const applySplit = pct => {
    if (!Number.isFinite(pct)) return;
    const clamped = Math.max(30, Math.min(65, pct));
    workspace?.style?.setProperty?.('--split', `${clamped.toFixed(1)}%`);
    return clamped;
  };
  if (splitRatio >= 30 && splitRatio <= 65) applySplit(splitRatio);

  let splitDrag = null, splitRect = null;
  splitter?.addEventListener?.('pointerdown', e => {
    if (typeof workspace?.getBoundingClientRect !== 'function') return;
    splitRect = workspace.getBoundingClientRect();
    splitDrag = e.pointerId ?? true;
    splitter.setPointerCapture?.(e.pointerId);
  });
  splitter?.addEventListener?.('pointermove', e => {
    if (!splitDrag || !splitRect || splitRect.width <= 0) return;
    const pct = ((e.clientX - splitRect.left) / splitRect.width) * 100;
    scheduleFlush(() => {
      const clamped = applySplit(pct);
      if (clamped != null) writeStore('craftmax.deck.split', String(clamped));
    });
  });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    splitter?.addEventListener?.(ev, () => { splitDrag = null; splitRect = null; });
  }

  function selectTab(name, { focus = false } = {}) {
    if (!TABS.includes(name)) return;
    activeTab = name;
    writeStore('craftmax.deck.tab', name);
    for (const t of TABS) {
      const selected = t === name;
      const tab = node(`tab-${t}`);
      const panel = node(`panel-${t}`);
      tab?.setAttribute?.('aria-selected', String(selected));
      if (tab) tab.tabIndex = selected ? 0 : -1;
      if (panel) panel.hidden = !selected;
      if (selected && focus) tab?.focus?.();
    }
  }
  for (let i = 0; i < TABS.length; i++) {
    const t = TABS[i];
    const tab = node(`tab-${t}`);
    tab?.addEventListener?.('click', () => { selectTab(t); return onTabSelect?.(t); });
    tab?.addEventListener?.('keydown', e => {
      let next = null;
      if (e.key === 'ArrowRight') next = TABS[(i + 1) % TABS.length];
      else if (e.key === 'ArrowLeft') next = TABS[(i - 1 + TABS.length) % TABS.length];
      else if (e.key === 'Home') next = TABS[0];
      else if (e.key === 'End') next = TABS[TABS.length - 1];
      if (next) { e.preventDefault?.(); selectTab(next, { focus: true }); return onTabSelect?.(next); }
    });
  }
  selectTab(activeTab);

  // Telemetry repaints every frame. Nodes that are still wanted stay attached, so a receipt
  // stays open and a focused control keeps focus.
  function syncChildren(parent, wanted) {
    const current = Array.from(parent.children ?? []);
    if (current.length === wanted.length && current.every((child, i) => child === wanted[i])) return false;
    if (typeof parent.insertBefore !== 'function') { parent.replaceChildren(...wanted); return true; }
    const keep = new Set(wanted);
    for (const child of current) if (!keep.has(child)) child.remove();
    wanted.forEach((child, i) => {
      if (parent.children[i] !== child) parent.insertBefore(child, parent.children[i] ?? null);
    });
    return true;
  }

  function blockColor(block) {
    const b = typeof block === 'string' ? block : '';
    const p = palette?.[b] ?? palette?.[b.replace(/^minecraft:/, '')] ?? palette?.[`minecraft:${b}`];
    return Array.isArray(p) && p.length === 3 ? `rgb(${p[0]},${p[1]},${p[2]})` : '#62a9cd';
  }

  function appendInline(parent, text) {
    const parts = String(text ?? '').split(/(`[^`]+`|\*\*[^*]+\*\*|\bmc\.[a-z0-9_]+\b)/g);
    for (const part of parts) {
      if (!part) continue;
      if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
        const code = document.createElement('code');
        code.textContent = part.slice(1, -1);
        parent.append(code);
      } else if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
        const strong = document.createElement('strong');
        strong.textContent = part.slice(2, -2);
        parent.append(strong);
      } else if (part.startsWith('mc.')) {
        const chip = document.createElement('code');
        chip.className = 'mc-chip';
        chip.textContent = part;
        parent.append(chip);
      } else {
        parent.append(document.createTextNode(part));
      }
    }
  }

  function renderMarkdown(container, text) {
    container.className = 'markdown';
    const lines = String(text ?? '').split(/\r?\n/);
    let list = null;
    for (const raw of lines) {
      const line = raw.trimEnd();
      const bullet = line.match(/^\s*[-*]\s+(.*)$/);
      if (bullet) {
        if (!list) { list = document.createElement('ul'); container.append(list); }
        const li = document.createElement('li');
        appendInline(li, bullet[1]);
        list.append(li);
      } else {
        list = null;
        if (!line.trim()) continue;
        const p = document.createElement('p');
        appendInline(p, line);
        container.append(p);
      }
    }
  }

  function activeBodyId() {
    const explicit = String(node('body')?.value ?? '').trim();
    if (explicit) return explicit;
    if (bodyStates.size === 1) return bodyStates.keys().next().value;
    let latest = null, bestAt = -1;
    for (const [id, st] of bodyStates.entries()) {
      if ((st.at ?? 0) >= bestAt) { bestAt = st.at ?? 0; latest = id; }
    }
    return latest;
  }

  function renderHelperPill() {
    // Pause/Stop send the input value unchanged, so verify exactly that string.
    const sent = String(node('body')?.value ?? '');
    const verified = sent && observedBodies.has(sent);
    if (node('stop-target')) node('stop-target').textContent = verified
      ? `Stop target: ${bodyStates.get(sent).name || sent} (${sent}) · observed helper`
      : `Stop target: ${sent !== sent.trim() ? JSON.stringify(sent) : sent || 'none'} · unverified; enter an observed helper body ID`;
    const evidence = bodyStates.get(activeBodyId())?.evidence;
    const count = evidence?.blocks_placed, present = evidence?.placed_blocks_present;
    if (node('placement-evidence')) node('placement-evidence').textContent = Number.isSafeInteger(count) && count >= 0
      ? `Confirmed placements: ${count} · currently readable: ${Number.isSafeInteger(present) && present >= 0 ? present : 'unknown'} · adapter evidence, not completion`
      : 'Confirmed placements: unknown · no adapter evidence';
    const pill = node('helper-pill');
    if (!pill) return;
    const id = activeBodyId();
    const st = id ? bodyStates.get(id) : null;
    if (!st) { pill.textContent = id ? `Helper ${id}` : 'No helper telemetry'; pill.title = ''; return; }
    const label = st.name || id;
    const pos = st.pos && Number.isFinite(st.pos.x) && Number.isFinite(st.pos.y) && Number.isFinite(st.pos.z)
      ? `(${Math.round(st.pos.x)},${Math.round(st.pos.y)},${Math.round(st.pos.z)})`
      : 'xyz ?';
    const hp = Number.isFinite(st.hp) ? `hp ${Math.round(st.hp)}` : '';
    pill.textContent = [label, pos, hp].filter(Boolean).join(' · ');
    pill.title = `${st.name ? `${st.name} (${id})` : id}${pos ? ` · ${pos}` : ''}${hp ? ` · ${hp}` : ''}`;
  }

  function syncBodyList() {
    const list = node('body-list');
    if (!canBuildDom || typeof list?.replaceChildren !== 'function') return;
    const ids = [...bodyStates.keys()], listed = Array.from(list.children ?? []);
    if (listed.length === ids.length && listed.every((o, i) => o.value === ids[i])) return;
    const opts = ids.map(id => {
      const o = document.createElement('option');
      o.value = id; return o;
    });
    list.replaceChildren(...opts);
  }

  // A chip click is only a request. Chat and Steer go to the daemon's own selection, so they
  // are held until the daemon acknowledges the latest click. One request is in flight at a
  // time, so an older one cannot reach the daemon after a newer one.
  let selection = null, selectionBusy = false;
  const unresolved = () => selection !== null && selection.state !== 'confirmed';
  function selectionText() {
    if (!selection) return '';
    const { name, state, detail } = selection;
    if (state === 'confirmed') return `Daemon confirmed selection of ${name}.`;
    const what = state === 'pending' ? `Selection of ${name} pending; waiting for the daemon.`
      : state === 'refused' ? `Daemon refused to select ${name}: ${detail}. Select a helper chip again.`
      : `Selection of ${name} unknown: ${detail}. Not retried. Select a helper chip again.`;
    return `${what} Chat and Steer are blocked.`;
  }
  function renderSelection() {
    const status = node('selection-status');
    if (status) { status.textContent = selectionText(); status.hidden = !selection; }
    renderHelperPill(); renderRosterChips();
  }
  async function selectHelper(id) {
    selection = { id, name: bodyStates.get(id)?.name || id, state: 'pending' };
    renderSelection();
    if (selectionBusy) return;
    selectionBusy = true;
    for (;;) {
      const sent = selection;
      let outcome;
      try {
        const reply = await queryRoute?.('/api/helper', 'POST', { body: sent.id });
        outcome = reply?.ok === true ? { state: 'confirmed' } : { state: 'unknown', detail: 'no daemon acknowledgement' };
      } catch (error) {
        outcome = { state: error?.status >= 400 && error.status < 500 ? 'refused' : 'unknown', detail: String(error?.message ?? error) };
      }
      // A newer click replaces this result: send that choice once, now.
      if (sent !== selection) continue;
      selection = { ...sent, ...outcome };
      break;
    }
    selectionBusy = false;
    renderSelection();
  }

  const chips = new Map();
  function helperChip(id) {
    let btn = chips.get(id);
    if (btn) return btn;
    btn = document.createElement('button');
    btn.type = 'button';
    btn.addEventListener('click', () => {
      if (node('body')) node('body').value = id;
      renderFloorplan();
      return selectHelper(id);
    });
    chips.set(id, btn);
    return btn;
  }

  function renderRosterChips() {
    syncBodyList();
    const roster = node('roster-chips');
    if (!canBuildDom || typeof roster?.replaceChildren !== 'function') return;
    const active = activeBodyId();
    for (const id of chips.keys()) if (!bodyStates.has(id)) chips.delete(id);
    const buttons = [...bodyStates.entries()].map(([id, st]) => {
      const btn = helperChip(id);
      btn.setAttribute?.('aria-pressed', String(!unresolved() && id === active));
      const label = st.name || String(id).slice(0, 12);
      const open = unresolved() && selection.id === id ? selection.state : '';
      const text = open ? `${label} · ${open === 'refused' ? 'not selected' : open}` : label;
      if (btn.textContent !== text) btn.textContent = text;
      const finite = st.pos && Number.isFinite(st.pos.x) && Number.isFinite(st.pos.y) && Number.isFinite(st.pos.z);
      btn.title = `${st.name ? `${st.name} (${id})` : id}${finite ? ` @ (${Math.round(st.pos.x)},${Math.round(st.pos.y)},${Math.round(st.pos.z)})` : ''}`;
      return btn;
    });
    syncChildren(roster, buttons);
  }

  const isRefused = data => (data?.capability ?? data?.op) === 'product.report' && (data?.args ?? data)?.status === 'refused';
  const refusalText = args => {
    const reason = typeof args?.reason === 'string' ? args.reason.trim() : '';
    return `Plan refused by safety/skill validator${reason ? `: ${reason}` : ''}`;
  };

  function updateMission(data) {
    const cap = data?.capability ?? data?.op;
    const args = data?.args ?? data;
    const card = node('mission-card');
    if (cap === 'product.report' || args?.intent != null || args?.progress != null) {
      const phase = isRefused(data) ? 'blocked' : args?.progress?.phase ?? args?.phase ?? 'working';
      const thought = isRefused(data) ? refusalText(args).slice(0, 240) : '';
      if (node('mission-thought')) {
        node('mission-thought').textContent = thought;
        node('mission-thought').title = thought;
      }
      const done = args?.progress?.done, total = args?.progress?.total;
      const unit = args?.progress?.unit ?? 'steps';
      if (args?.intent && node('mission-intent')) node('mission-intent').textContent = String(args.intent);
      if (node('mission-phase')) node('mission-phase').textContent = `${phase}${args?.intent_status ? ` (${args.intent_status})` : ''}`;
      if (Number.isFinite(done) && Number.isFinite(total) && total > 0 && node('mission-progress')) {
        node('mission-progress').max = total;
        node('mission-progress').value = Math.max(0, Math.min(total, done));
        if (node('mission-step-label')) node('mission-step-label').textContent = `${done}/${total} ${unit}`;
      } else if (phase === 'idle') {
        if (node('mission-progress')) { node('mission-progress').max = 1; node('mission-progress').value = 0; }
        if (node('mission-step-label')) node('mission-step-label').textContent = '';
      }
      card?.setAttribute?.('data-idle', String(phase === 'idle'));
      card?.setAttribute?.('data-state', phase === 'idle' ? 'idle' : phase === 'blocked' ? 'blocked' : 'working');
    }
    if (cap === 'product.thought' || args?.goal_title !== undefined) {
      const title = args?.goal_title, text = args?.text;
      if (typeof title === 'string' && title && node('mission-intent') && !node('mission-intent').textContent.includes(title)) {
        node('mission-intent').textContent = title;
      }
      if (typeof text === 'string' && text && node('mission-thought')) {
        node('mission-thought').textContent = text;
        node('mission-thought').title = text;
      }
      card?.setAttribute?.('data-idle', 'false');
      card?.setAttribute?.('data-state', 'working');
    }
  }

  function formatActArgs(args) {
    const p = args?.parsed_args && typeof args.parsed_args === 'object' ? args.parsed_args
      : args?.args && typeof args.args === 'object' ? args.args : args;
    if (!p || typeof p !== 'object') return '';
    if (Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)) {
      const tail = Number.isFinite(p.x2) && Number.isFinite(p.y2) && Number.isFinite(p.z2) ? ` → (${p.x2},${p.y2},${p.z2})` : '';
      return [p.block?.replace?.(/^minecraft:/, ''), `(${p.x},${p.y},${p.z})${tail}`].filter(Boolean).join(' ');
    }
    const keys = Object.entries(p).filter(([k]) => !['args_json', 'parsed_args', 'op'].includes(k))
      .map(([k, v]) => `${k}=${typeof v === 'string' ? v : JSON.stringify(v)}`);
    return keys.join(' ').slice(0, 140);
  }

  function activeHelperName() {
    const id = activeBodyId();
    return (id && bodyStates.get(id)?.name) || 'Helper';
  }

  function toFeedEntry(type, data, sequence) {
    const cap = data?.capability;
    const args = data?.args ?? data ?? {};
    const receipt = data?.result ?? data;
    if (type === 'fabric.receipt' && ['rejected', 'failed', 'timed_out', 'cancelled'].includes(receipt?.status)) {
      return { seq: sequence, layer: 'ops', tone: 'error', label: receipt.status,
        text: `Adapter ${receipt.status}: ${receipt.code ?? 'unknown reason'}${receipt.note ? ` · ${receipt.note}` : ''}` };
    }
    if (['action', 'build-plan'].includes(type) && isRefused(data)) {
      return { seq: sequence, layer: 'ops', tone: 'error', label: 'refused', text: refusalText(args) };
    }
    if (type === 'chat' && (typeof data?.text === 'string' || typeof data === 'string')) {
      return { seq: sequence, layer: 'chat', tone: data?.role === 'user' ? 'user' : 'reply',
        label: data?.role === 'user' ? 'You' : activeHelperName(), text: typeof data === 'string' ? data : data.text };
    }
    if (type === 'voice.hud' && typeof data?.text === 'string') {
      return { seq: sequence, layer: 'hud', tone: 'listening', label: 'HUD', text: data.text };
    }
    // Routine progress belongs in Working On, not in the conversation history.
    // Keep help, refusal and terminal reports (including legacy status-only payloads).
    if (['action', 'build-plan'].includes(type) && cap === 'product.report' &&
        (args.intent_status === 'working' || (!args.intent_status && ['working', 'planning', 'steering'].includes(args.status)))) return null;
    if (['action', 'build-plan'].includes(type)) {
      if (cap === 'product.report') {
        return { seq: sequence, layer: 'ops', tone: 'working', label: 'report',
          text: `${args.intent ?? args.text ?? ''} [${args.progress?.phase ?? args.phase ?? args.status ?? ''}]`.trim() };
      }
      if (cap === 'product.thought' && (args.text || args.goal_title)) {
        return { seq: sequence, layer: 'thoughts', tone: 'thinking', label: args.goal_title ?? 'thought',
          text: String(args.text ?? args.goal_title ?? '') };
      }
    }
    if (type === 'action') {
      if (['face.say', 'speech.speak_chunk'].includes(cap) && typeof args.text === 'string') {
        return { seq: sequence, layer: 'chat', tone: 'reply', label: activeHelperName(), text: args.text };
      }
      if (cap) {
        return { seq: sequence, layer: 'tools', tone: 'info', label: cap,
          text: formatActArgs(args) || String(args.op ?? args.program ?? JSON.stringify(args).slice(0, 140)) };
      }
    }
    if (type === 'build-plan') {
      if (cap === 'product.thought' && (args.text || args.goal_title)) {
        return { seq: sequence, layer: 'thoughts', tone: 'thinking', label: args.goal_title ?? 'thought',
          text: String(args.text ?? args.goal_title ?? '') };
      }
      if (cap === 'product.report') {
        return { seq: sequence, layer: 'ops', tone: 'working', label: 'report',
          text: `${args.intent ?? args.text ?? ''} [${args.progress?.phase ?? args.phase ?? args.status ?? ''}]`.trim() };
      }
      if (cap === 'minecraft.act' || args.op || args.skill) {
        return { seq: sequence, layer: 'tools', tone: 'info', label: args.op ?? args.skill ?? 'minecraft.act',
          text: formatActArgs(args) };
      }
    }
    return null;
  }

  const feedNodes = new WeakMap();
  let emptyFeed = null;
  let carriedEntries = [];
  const entryKey = e => JSON.stringify([e.seq, e.layer, e.tone, e.label, e.text]);
  function feedItem(e) {
    if (e.layer === 'hud') {
      const chip = document.createElement('div');
      chip.className = 'hud-chip';
      chip.setAttribute('data-tone', e.tone);
      chip.textContent = `HUD · ${e.text}`;
      return chip;
    }
    if (e.layer === 'tools' || e.layer === 'ops') {
      const det = document.createElement('details');
      det.className = 'receipt';
      det.setAttribute('data-tone', e.tone);
      const sum = document.createElement('summary');
      sum.textContent = `${e.layer === 'ops' ? '◆' : '⚙'} ${e.label}${e.seq != null ? ` #${e.seq}` : ''} · ${e.label === 'refused' ? e.text.slice(0, 240) : e.text.slice(0, 72)}`;
      const body = document.createElement('div');
      renderMarkdown(body, e.text);
      det.append(sum, body);
      return det;
    }
    const box = document.createElement('article');
    box.className = e.tone === 'user' ? 'bubble user' : e.tone === 'thinking' ? 'bubble thought' : 'bubble';
    box.setAttribute('data-tone', e.tone);
    const head = document.createElement('header');
    const icon = document.createElement('span');
    icon.className = 'feed-icon';
    icon.textContent = e.tone === 'user' ? '▸' : e.tone === 'thinking' ? '◌' : '◈';
    const who = document.createElement('strong');
    who.textContent = e.label;
    const meta = document.createElement('span');
    meta.className = 'muted';
    meta.textContent = e.seq != null ? `#${e.seq}` : '';
    head.append(icon, who, meta);
    const body = document.createElement('div');
    renderMarkdown(body, e.text);
    box.append(head, body);
    return box;
  }

  function renderChatFeed() {
    const feed = node('chat-feed');
    if (!canBuildDom || typeof feed?.replaceChildren !== 'function') return;
    const hasScroll = Number.isFinite(feed.scrollHeight) && Number.isFinite(feed.clientHeight);
    const atBottom = !chatInitialized || !hasScroll || (feed.scrollHeight - (feed.scrollTop ?? 0) - feed.clientHeight) <= 36;
    const visible = chatEntries.filter(e =>
      e.layer === 'chat' || e.tone === 'error' ||
      (e.layer === 'ops' && filters.ops) ||
      (e.layer === 'tools' && filters.tools) ||
      (e.layer === 'thoughts' && filters.thoughts) ||
      (e.layer === 'hud' && filters.hud)
    ).slice(-80);
    const items = visible.map(e => {
      let item = feedNodes.get(e);
      if (!item) feedNodes.set(e, item = feedItem(e));
      return item;
    });
    if (!items.length) {
      if (!emptyFeed) {
        emptyFeed = document.createElement('p');
        emptyFeed.className = 'empty muted';
        emptyFeed.textContent = 'No formatted messages yet.';
      }
      syncChildren(feed, [emptyFeed]);
      return;
    }
    // A reader above the bottom stays on the same entry when rows above it come or go.
    const anchor = atBottom ? null : Array.from(feed.children ?? []).find(child =>
      items.includes(child) && child.getBoundingClientRect?.().bottom > feed.getBoundingClientRect?.().top);
    const anchorTop = anchor?.getBoundingClientRect().top;
    const changed = syncChildren(feed, items);
    chatInitialized = true;
    if (!changed) return;
    if (atBottom && Number.isFinite(feed.scrollHeight)) feed.scrollTop = feed.scrollHeight;
    else if (anchor) feed.scrollTop += anchor.getBoundingClientRect().top - anchorTop;
  }

  function renderMaterials() {
    const list = node('material-list');
    if (!canBuildDom || typeof list?.replaceChildren !== 'function') return;
    if (!currentVoxels.length) {
      const p = document.createElement('span');
      p.className = 'muted';
      p.textContent = 'No blocks in active projection.';
      list.replaceChildren(p);
      return;
    }
    const counts = new Map();
    for (const c of currentVoxels) {
      const raw = String(c.block ?? 'block');
      const prev = counts.get(raw) ?? { n: 0, block: raw };
      prev.n += 1;
      counts.set(raw, prev);
    }
    const chips = [...counts.values()].sort((a, b) => b.n - a.n).slice(0, 18).map(({ block, n }) => {
      const chip = document.createElement('span');
      chip.className = 'chip';
      const sw = document.createElement('span');
      sw.className = 'swatch';
      sw.style.background = blockColor(block);
      chip.append(sw, document.createTextNode(`${block.replace(/^minecraft:/, '')} ×${n} projected`));
      return chip;
    });
    list.replaceChildren(...chips);
  }

  function autoY(st) {
    if (st?.pos && Number.isFinite(st.pos.y)) return Math.floor(st.pos.y);
    const ys = currentVoxels.map(c => c.y).filter(Number.isFinite).sort((a, b) => a - b);
    return ys.length ? ys[Math.floor(ys.length / 2)] : 0;
  }

  function renderFloorplan() {
    const canvas = node('build-floor');
    const ctx = canvas?.getContext?.('2d');
    if (!ctx) return;
    const w = canvas.width || 360, h = canvas.height || 240;
    ctx.clearRect(0, 0, w, h);
    const id = activeBodyId(), st = id ? bodyStates.get(id) : null;
    const targetY = selectedY ?? autoY(st);
    if (node('floor-y-label')) node('floor-y-label').textContent = `Y=${targetY}${selectedY == null ? ' (auto)' : ''}`;
    const slice = currentVoxels.filter(c => c.y === targetY);
    const ptsX = slice.map(c => c.x), ptsZ = slice.map(c => c.z);
    const finitePos = st?.pos && Number.isFinite(st.pos.x) && Number.isFinite(st.pos.z);
    if (finitePos) { ptsX.push(Math.floor(st.pos.x)); ptsZ.push(Math.floor(st.pos.z)); }
    const look = st?.owner?.snapshot?.looking_at ?? st?.owner?.looking_at;
    const finiteLook = look && Number.isFinite(look.x) && Number.isFinite(look.z)
      && (!finitePos || Math.hypot(look.x - st.pos.x, look.z - st.pos.z) <= 24);
    if (finiteLook) { ptsX.push(Math.floor(look.x)); ptsZ.push(Math.floor(look.z)); }
    if (!ptsX.length) return;
    const pad = finitePos ? 4 : 1;
    const minX = Math.min(...ptsX) - pad, maxX = Math.max(...ptsX) + pad;
    const minZ = Math.min(...ptsZ) - pad, maxZ = Math.max(...ptsZ) + pad;
    const cell = Math.max(4, Math.min(20, Math.floor(Math.min((w - 20) / (maxX - minX + 1), (h - 20) / (maxZ - minZ + 1)))));
    const ox = Math.floor((w - (maxX - minX + 1) * cell) / 2);
    const oz = Math.floor((h - (maxZ - minZ + 1) * cell) / 2);
    for (const c of slice) {
      ctx.fillStyle = blockColor(c.block);
      ctx.fillRect(ox + (c.x - minX) * cell + 1, oz + (c.z - minZ) * cell + 1, Math.max(2, cell - 2), Math.max(2, cell - 2));
    }
    if (finitePos) {
      const hx = ox + (st.pos.x - minX + 0.5) * cell;
      const hz = oz + (st.pos.z - minZ + 0.5) * cell;
      ctx.strokeStyle = 'rgba(133, 223, 203, 0.35)';
      ctx.beginPath();
      ctx.arc(hx, hz, 4 * cell, 0, Math.PI * 2);
      ctx.stroke();
      if (look && Number.isFinite(look.x) && Number.isFinite(look.z)) {
        const lx = ox + (look.x - minX + 0.5) * cell;
        const lz = oz + (look.z - minZ + 0.5) * cell;
        ctx.strokeStyle = '#e8bc71';
        ctx.beginPath();
        ctx.moveTo(hx, hz);
        ctx.lineTo(lx, lz);
        ctx.stroke();
        ctx.strokeRect(ox + (Math.floor(look.x) - minX) * cell, oz + (Math.floor(look.z) - minZ) * cell, cell, cell);
      }
      ctx.fillStyle = '#85dfcb';
      ctx.beginPath();
      ctx.arc(hx, hz, Math.max(3, cell * 0.32), 0, Math.PI * 2);
      ctx.fill();
    } else if (look && Number.isFinite(look.x) && Number.isFinite(look.z)) {
      ctx.strokeStyle = '#e8bc71';
      ctx.strokeRect(ox + (Math.floor(look.x) - minX) * cell, oz + (Math.floor(look.z) - minZ) * cell, cell, cell);
    }
  }

  function memoryNarration(entry) {
    const args = entry?.args ?? entry?.data?.args ?? entry?.data ?? entry ?? {};
    const cmd = entry?.command ?? args?.command;
    const rawCat = String(args?.category ?? cmd?.op ?? entry?.method ?? entry?.capability ?? 'timeline').toLowerCase();
    const mem = rawCat.includes('skill') ? 'skills' : rawCat.includes('world') || rawCat.includes('place') ? 'world'
      : rawCat.includes('profile') || rawCat.includes('owner') ? 'profile'
      : rawCat.includes('update') || rawCat.includes('fact') ? 'updates' : 'timeline';
    const text = args?.fact ?? args?.summary ?? cmd?.text ?? args?.query ?? entry?.query
      ?? (typeof entry === 'string' ? entry : `${rawCat}: ${Object.keys(args).slice(0, 4).join(', ') || 'event'}`);
    const at = entry?.at ?? args?.at ?? args?.timestamp ?? '';
    return { mem, label: String(args?.category ?? cmd?.op ?? entry?.capability ?? mem), text: String(text), at: String(at).slice(0, 24) };
  }

  function renderMemoryFeed() {
    const badge = node('badge-memory');
    if (badge) badge.textContent = memoryEntries.length ? String(memoryEntries.length) : '';
    const buildBadge = node('badge-build');
    if (buildBadge) buildBadge.textContent = currentVoxels.length ? String(currentVoxels.length) : '';
    const feed = node('memory-feed');
    if (!canBuildDom || typeof feed?.replaceChildren !== 'function') return;
    const recent = memoryEntries.slice(-30).reverse();
    const nodes = recent.map(entry => {
      const n = memoryNarration(entry);
      const box = document.createElement('div');
      box.className = 'mem-card';
      box.setAttribute('data-mem', n.mem);
      const head = document.createElement('div');
      head.className = 'mem-head';
      const b = document.createElement('strong');
      b.textContent = n.label;
      const meta = document.createElement('span');
      meta.textContent = n.at || n.mem;
      head.append(b, meta);
      const body = document.createElement('div');
      renderMarkdown(body, n.text);
      box.append(head, body);
      return box;
    });
    if (!nodes.length) {
      const empty = document.createElement('p');
      empty.className = 'empty muted';
      empty.textContent = 'No narrated memory entries yet.';
      feed.replaceChildren(empty);
      return;
    }
    feed.replaceChildren(...nodes);
  }

  function renderEventFeed() {
    const badge = node('badge-events');
    if (badge) badge.textContent = eventEntries.length ? String(eventEntries.length) : '';
    const feed = node('event-feed');
    if (!canBuildDom || typeof feed?.replaceChildren !== 'function') return;
    const filtered = eventEntries.filter(e => busFilter === 'all' || e.cat === busFilter);
    const grouped = [];
    for (const e of filtered) {
      const prev = grouped[grouped.length - 1];
      if (prev && prev.groupKey === e.groupKey) { prev.count += 1; prev.summary = e.summary; }
      else grouped.push({ ...e, count: 1 });
    }
    const rows = grouped.slice(-35).reverse().map(e => {
      const row = document.createElement('div');
      row.className = 'bus-row';
      row.setAttribute('data-cat', e.cat);
      const tag = document.createElement('strong');
      tag.textContent = e.type;
      const msg = document.createElement('span');
      msg.className = 'bus-msg';
      msg.textContent = e.summary;
      row.append(tag, msg);
      if (e.count > 1) {
        const rep = document.createElement('span');
        rep.className = 'repeat-pill';
        rep.textContent = `×${e.count}`;
        row.append(rep);
      }
      return row;
    });
    if (!rows.length) {
      const empty = document.createElement('p');
      empty.className = 'empty muted';
      empty.textContent = 'No daemon events in this filter.';
      feed.replaceChildren(empty);
      return;
    }
    feed.replaceChildren(...rows);
  }

  for (const key of ['ops', 'tools', 'thoughts', 'hud']) {
    const btn = node(`filter-${key}`);
    btn?.setAttribute?.('aria-pressed', String(filters[key]));
    btn?.addEventListener?.('click', () => {
      filters[key] = !filters[key];
      btn.setAttribute?.('aria-pressed', String(filters[key]));
      writeStore('craftmax.deck.filters', JSON.stringify(filters));
      scheduleFlush(renderChatFeed);
    });
  }
  for (const cat of ['all', 'actions', 'plans', 'errors', 'state']) {
    const btn = node(`bus-${cat}`);
    btn?.addEventListener?.('click', () => {
      busFilter = cat;
      for (const other of ['all', 'actions', 'plans', 'errors', 'state']) {
        node(`bus-${other}`)?.setAttribute?.('aria-pressed', String(other === cat));
      }
      scheduleFlush(renderEventFeed);
    });
  }
  function selectMap(mode) {
    for (const key of ['3d', 'top']) {
      const pane = node(`map-${key}-pane`);
      if (pane) pane.hidden = key !== mode;
      node(`map-${key}`)?.setAttribute?.('aria-pressed', String(key === mode));
    }
    writeStore('craftmax.deck.map', mode);
    scheduleFlush(renderFloorplan);
  }
  for (const mode of ['3d', 'top']) node(`map-${mode}`)?.addEventListener?.('click', () => selectMap(mode));
  selectMap(readStore('craftmax.deck.map') === 'top' ? 'top' : '3d');

  const currentFloorY = () => {
    const id = activeBodyId();
    return selectedY ?? autoY(id ? bodyStates.get(id) : null);
  };
  node('floor-down')?.addEventListener?.('click', () => {
    selectedY = currentFloorY() - 1; scheduleFlush(renderFloorplan);
  });
  node('floor-up')?.addEventListener?.('click', () => {
    selectedY = currentFloorY() + 1; scheduleFlush(renderFloorplan);
  });
  node('floor-auto')?.addEventListener?.('click', () => {
    selectedY = null; scheduleFlush(renderFloorplan);
  });
  node('body')?.addEventListener?.('input', () => scheduleFlush(() => { renderHelperPill(); renderRosterChips(); renderFloorplan(); }));

  node('load-diagnostics')?.addEventListener?.('click', async () => {
    if (typeof queryRoute !== 'function') return;
    try {
      const [overview, trace] = await Promise.all([queryRoute('/api/overview'), queryRoute('/api/trace')]);
      const mergeBody = (entry, fallbackId) => {
        const id = entry?.body ?? fallbackId;
        if (!id) return;
        const d = entry?.data ?? entry ?? {};
        const prev = bodyStates.get(id) ?? {};
        bodyStates.set(id, {
          ...prev,
          name: d.name ?? prev.name,
          pos: d.pos ?? prev.pos,
          hp: d.hp ?? prev.hp,
          owner: d.owner ?? prev.owner,
          at: entry?.at ?? prev.at ?? Date.now(),
        });
      };
      if (Array.isArray(overview?.bodies)) for (const b of overview.bodies) mergeBody(b);
      if (overview?.state && typeof overview.state === 'object') mergeBody(overview.state, overview.selected_body);
      if (overview?.selected_body && node('body') && !String(node('body').value ?? '').trim()) {
        node('body').value = overview.selected_body;
      }
      renderHelperPill(); renderRosterChips(); renderFloorplan();
      const entries = Array.isArray(trace?.entries) ? trace.entries : [];
      if (node('trace-summary')) {
        node('trace-summary').textContent = entries.length
          ? entries.slice(-12).map(e => `#${e.seq ?? '?'} ${e.op ?? e.kind ?? ''} ${e.phase ?? ''} ${e.status ?? ''}`).join('\n')
          : 'No trace entries returned.';
      }
    } catch (err) {
      if (node('trace-summary')) node('trace-summary').textContent = `Diagnostics unavailable: ${err?.message ?? err}`;
    }
  });

  function ingestFabric(data) {
    const method = data?.method;
    const body = data?.params?.body;
    if ((method === 'mc.state' || method === 'body.appeared') && body) {
      const d = data?.params?.data ?? data?.params ?? {};
      observedBodies.add(body);
      const prev = bodyStates.get(body);
      bodyStates.set(body, {
        at: data?.params?.at ?? Date.now(),
        name: d.name ?? prev?.name,
        pos: d.pos ?? prev?.pos,
        hp: d.hp ?? prev?.hp,
        owner: d.owner ?? prev?.owner,
        evidence: method === 'mc.state' ? d.evidence : undefined,
      });
      syncBodyList();
    } else if ((method === 'body.vanished' || method === 'body.gone') && body) {
      observedBodies.delete(body);
      bodyStates.delete(body);
      syncBodyList();
    }
  }

  function summarizeBus(type, data, summaryObj) {
    if (summaryObj?.method === 'mc.state') {
      const p = summaryObj.pos ? `(${Math.round(summaryObj.pos.x)},${Math.round(summaryObj.pos.y)},${Math.round(summaryObj.pos.z)})` : '';
      return {
        groupKey: `mc.state:${summaryObj.body ?? ''}`,
        summary: `${summaryObj.body ?? 'helper'} ${p} hp:${summaryObj.hp ?? '?'} near:${summaryObj.near_count ?? 0}`,
      };
    }
    const text = summaryObj?.action_caps?.join(', ') || summaryObj?.event_kinds?.join(', ') || data?.capability || data?.op || JSON.stringify(summaryObj);
    const cleaned = String(text ?? type).slice(0, 140);
    return { groupKey: `${type}:${cleaned}`, summary: cleaned };
  }

  return {
    selectionBlock() { return unresolved() ? selectionText() : null; },
    invalidateBodies() { observedBodies.clear(); bodyStates.clear(); renderHelperPill(); renderRosterChips(); },
    reset({ preserveSafety = false } = {}) {
      observedBodies.clear();
      // An open selection stays held; only an old confirmation expires with its daemon.
      if (!preserveSafety && selection?.state === 'confirmed') { selection = null; renderSelection(); }
      if (!preserveSafety) lastSafety = null;
      // A same-process snapshot replaces the history in place: keep its entries to match.
      carriedEntries = preserveSafety ? chatEntries.slice() : [];
      if (!preserveSafety) chatInitialized = false;
      if (!preserveSafety && node('safety-notice')) { node('safety-notice').hidden = true; node('safety-notice').textContent = ''; }
      chatEntries.length = 0; memoryEntries.length = 0; eventEntries.length = 0;
      currentVoxels = []; bodyStates.clear();
      if (node('mission-intent')) node('mission-intent').textContent = 'Idle · awaiting mission';
      if (node('mission-phase')) node('mission-phase').textContent = 'idle';
      if (node('mission-step-label')) node('mission-step-label').textContent = '';
      if (node('mission-thought')) { node('mission-thought').textContent = ''; node('mission-thought').title = ''; }
      if (node('mission-progress')) { node('mission-progress').max = 1; node('mission-progress').value = 0; }
      node('mission-card')?.setAttribute?.('data-idle', 'true');
      node('mission-card')?.setAttribute?.('data-state', 'idle');
      renderHelperPill(); renderRosterChips();
      // The snapshot caller flushes after ingesting; painting empty here would drop open receipts.
      if (!preserveSafety) renderChatFeed();
      renderMaterials(); renderFloorplan(); renderMemoryFeed(); renderEventFeed();
    },
    ingestEvent(type, data, sequence, summaryObj) {
      if (type === 'fabric.event') ingestFabric(data);
      if (type === 'fabric.disconnected') { observedBodies.clear(); bodyStates.clear(); }
      if (type === 'build-plan' || type === 'action') updateMission(data);
      if (type === 'memory') { memoryEntries.push(data); if (memoryEntries.length > 128) memoryEntries.shift(); }
      const chat = toFeedEntry(type, data, sequence);
      if (chat) {
        if (chat.tone === 'error') pinSafety(chat);
        chatEntries.push(chat); if (chatEntries.length > 128) chatEntries.shift();
        if (chat.label === 'refused') scheduleFlush?.(renderChatFeed);
      }
      const cat = type === 'build-plan' ? 'plans' : type === 'action' ? 'actions'
        : (type === 'stream.gap' || data?.status === 'failed' || data?.error) ? 'errors' : 'state';
      const bus = summarizeBus(type, data, summaryObj);
      eventEntries.push({ type, cat, ...bus });
      if (eventEntries.length > 128) eventEntries.shift();
    },
    ingestSnapshot(panels) {
      chatEntries.length = 0; memoryEntries.length = 0;
      for (const entry of panels.memory ?? []) memoryEntries.push(entry?.data ?? entry);
      const merged = [];
      for (const entry of panels.chat ?? []) {
        const d = entry?.data ?? entry;
        const item = toFeedEntry(entry?.type ?? 'chat', d, entry?.sequence);
        if (item) merged.push(item);
      }
      for (const entry of panels['build-plan'] ?? []) {
        const d = entry?.data ?? entry;
        updateMission(d);
        const item = toFeedEntry(entry?.type ?? 'build-plan', d, entry?.sequence);
        if (item) merged.push(item);
      }
      merged.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
      const carried = new Map(carriedEntries.map(e => [entryKey(e), e]));
      carriedEntries = [];
      chatEntries.push(...merged.slice(-128).map(item => {
        const key = entryKey(item), previous = carried.get(key);
        carried.delete(key);
        return previous ?? item;
      }));
      const lastError = merged.filter(e => e.tone === 'error').at(-1);
      pinSafety(lastError);
    },
    setVoxels(cells) { currentVoxels = Array.isArray(cells) ? cells : []; },
    flushAll() {
      renderHelperPill(); renderRosterChips(); renderChatFeed(); renderMaterials(); renderFloorplan(); renderMemoryFeed(); renderEventFeed();
    },
  };
}
