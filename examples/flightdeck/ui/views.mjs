export function mountViews({ window, document, queryRoute, scheduleFlush }) {
  const node = id => document.getElementById(id);
  const canBuildDom = typeof document?.createElement === 'function';
  const bodyStates = new Map();
  const chatEntries = [];
  const memoryEntries = [];
  const eventEntries = [];
  let currentVoxels = [];
  let selectedY = null;
  let busFilter = 'all';
  const filters = { ops: true, tools: true, thoughts: true };
  try {
    const saved = window?.localStorage?.getItem?.('craftmax.deck.filters');
    if (saved) Object.assign(filters, JSON.parse(saved));
  } catch {}
  const saveFilters = () => {
    try { window?.localStorage?.setItem?.('craftmax.deck.filters', JSON.stringify(filters)); } catch {}
  };
  let splitRatio = null;
  try {
    const savedSplit = window?.localStorage?.getItem?.('craftmax.deck.split');
    if (savedSplit) splitRatio = Number(savedSplit);
  } catch {}
  const workspace = node('workspace'), splitter = node('splitter');
  if (workspace?.style?.setProperty && Number.isFinite(splitRatio) && splitRatio >= 28 && splitRatio <= 72) {
    workspace.style.setProperty('--split', `${splitRatio}%`);
  }
  let splitDrag = null, splitRect = null;
  splitter?.addEventListener?.('pointerdown', e => {
    if (typeof workspace?.getBoundingClientRect !== 'function') return;
    splitRect = workspace.getBoundingClientRect();
    splitDrag = e.pointerId ?? true;
    splitter.setPointerCapture?.(e.pointerId);
  });
  splitter?.addEventListener?.('pointermove', e => {
    if (!splitDrag || !splitRect || splitRect.width <= 0) return;
    const pct = Math.max(28, Math.min(72, ((e.clientX - splitRect.left) / splitRect.width) * 100));
    scheduleFlush(() => {
      workspace?.style?.setProperty?.('--split', `${pct.toFixed(1)}%`);
      try { window?.localStorage?.setItem?.('craftmax.deck.split', pct.toFixed(1)); } catch {}
    });
  });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    splitter?.addEventListener?.(ev, () => { splitDrag = null; splitRect = null; });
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
    const pill = node('helper-pill');
    if (!pill) return;
    const id = activeBodyId();
    const st = id ? bodyStates.get(id) : null;
    if (!st) { pill.textContent = id ? `Helper ${id}` : 'No helper telemetry'; return; }
    const pos = st.pos ? `xyz (${Math.round(st.pos.x)},${Math.round(st.pos.y)},${Math.round(st.pos.z)})` : 'xyz ?';
    const hp = Number.isFinite(st.hp) ? `hp ${st.hp}` : '';
    pill.textContent = [id, pos, hp].filter(Boolean).join(' · ');
  }

  function updateMission(data) {
    const cap = data?.capability ?? data?.op;
    const args = data?.args ?? data;
    if (cap === 'product.report' || args?.intent != null || args?.progress != null) {
      const phase = args?.progress?.phase ?? args?.phase ?? 'working';
      const done = args?.progress?.done, total = args?.progress?.total;
      const unit = args?.progress?.unit ?? 'steps';
      if (args?.intent) node('mission-intent').textContent = String(args.intent);
      node('mission-phase').textContent = `${phase}${args?.intent_status ? ` (${args.intent_status})` : ''}`;
      if (Number.isFinite(done) && Number.isFinite(total) && total > 0) {
        node('mission-progress').max = total;
        node('mission-progress').value = Math.max(0, Math.min(total, done));
        node('mission-step-label').textContent = `${done}/${total} ${unit}`;
      }
    }
    if (cap === 'product.thought' || args?.goal_title !== undefined) {
      const title = args?.goal_title, text = args?.text;
      if (typeof title === 'string' && title && !node('mission-intent').textContent.includes(title)) {
        node('mission-intent').textContent = title;
      }
      if (typeof text === 'string' && text) node('mission-thought').textContent = text;
    }
  }

  function toFeedEntry(type, data, sequence) {
    const cap = data?.capability;
    const args = data?.args ?? {};
    if (type === 'chat' && (typeof data?.text === 'string' || typeof data === 'string')) {
      return { seq: sequence, layer: 'chat', tone: data?.role === 'user' ? 'user' : 'reply',
        label: data?.role === 'user' ? 'You' : 'Helper', text: typeof data === 'string' ? data : data.text };
    }
    if (type === 'action') {
      if (['face.say', 'speech.speak_chunk'].includes(cap) && typeof args.text === 'string') {
        return { seq: sequence, layer: 'chat', tone: 'reply', label: cap, text: args.text };
      }
      if (cap === 'product.report') {
        return { seq: sequence, layer: 'ops', tone: 'tool', label: 'product.report',
          text: `${args.intent ?? args.text ?? ''} [${args.progress?.phase ?? args.phase ?? args.status ?? ''}]`.trim() };
      }
      if (cap === 'product.thought' && (args.text || args.goal_title)) {
        return { seq: sequence, layer: 'thoughts', tone: 'thinking', label: args.goal_title ?? 'thought',
          text: String(args.text ?? args.goal_title ?? '') };
      }
      if (cap) {
        return { seq: sequence, layer: 'tools', tone: 'tool', label: cap,
          text: String(args.op ?? args.program ?? JSON.stringify(args).slice(0, 140)) };
      }
    }
    if (type === 'build-plan') {
      if (cap === 'product.thought' && (args.text || args.goal_title)) {
        return { seq: sequence, layer: 'thoughts', tone: 'thinking', label: args.goal_title ?? 'thought',
          text: String(args.text ?? args.goal_title ?? '') };
      }
      if (cap === 'product.report') {
        return { seq: sequence, layer: 'ops', tone: 'tool', label: 'report',
          text: `${args.intent ?? args.text ?? ''} [${args.progress?.phase ?? args.phase ?? args.status ?? ''}]`.trim() };
      }
      if (cap === 'minecraft.act' || args.op || args.skill) {
        return { seq: sequence, layer: 'tools', tone: 'tool', label: args.op ?? args.skill ?? 'minecraft.act',
          text: JSON.stringify(args.args ?? args).slice(0, 140) };
      }
    }
    return null;
  }

  function renderChatFeed() {
    const feed = node('chat-feed');
    if (!canBuildDom || typeof feed?.replaceChildren !== 'function') return;
    const visible = chatEntries.filter(e =>
      e.layer === 'chat' ||
      (e.layer === 'ops' && filters.ops) ||
      (e.layer === 'tools' && filters.tools) ||
      (e.layer === 'thoughts' && filters.thoughts)
    ).slice(-60);
    const items = visible.map(e => {
      const box = document.createElement('div');
      box.className = 'bubble';
      box.setAttribute('data-tone', e.tone);
      const head = document.createElement('div');
      head.className = 'bubble-head';
      const who = document.createElement('strong');
      who.textContent = e.label;
      const meta = document.createElement('span');
      meta.textContent = e.seq != null ? `#${e.seq}` : '';
      head.append(who, meta);
      const body = document.createElement('div');
      body.className = 'bubble-body';
      body.textContent = e.text;
      box.append(head, body);
      return box;
    });
    if (!items.length) {
      const empty = document.createElement('p');
      empty.className = 'muted';
      empty.textContent = 'No formatted messages yet.';
      feed.replaceChildren(empty);
      return;
    }
    feed.replaceChildren(...items);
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
      const name = String(c.block ?? 'block').replace(/^minecraft:/, '');
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    const chips = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 18).map(([name, n]) => {
      const chip = document.createElement('span');
      chip.className = 'chip';
      chip.textContent = `${name} ×${n}`;
      return chip;
    });
    list.replaceChildren(...chips);
  }

  function renderFloorplan() {
    const canvas = node('build-floor');
    const ctx = canvas?.getContext?.('2d');
    if (!ctx) return;
    const w = canvas.width || 320, h = canvas.height || 220;
    ctx.clearRect(0, 0, w, h);
    const id = activeBodyId(), st = id ? bodyStates.get(id) : null;
    const ys = currentVoxels.map(c => c.y).sort((a, b) => a - b);
    const targetY = selectedY ?? (st?.pos ? Math.floor(st.pos.y) : (ys.length ? ys[Math.floor(ys.length / 2)] : 0));
    node('floor-y-label').textContent = `Y=${targetY}${selectedY == null ? ' (auto)' : ''}`;
    const slice = currentVoxels.filter(c => c.y === targetY);
    const ptsX = slice.map(c => c.x), ptsZ = slice.map(c => c.z);
    if (st?.pos) { ptsX.push(Math.floor(st.pos.x)); ptsZ.push(Math.floor(st.pos.z)); }
    if (!ptsX.length) return;
    const minX = Math.min(...ptsX) - 1, maxX = Math.max(...ptsX) + 1;
    const minZ = Math.min(...ptsZ) - 1, maxZ = Math.max(...ptsZ) + 1;
    const cell = Math.max(4, Math.min(18, Math.floor(Math.min((w - 20) / (maxX - minX + 1), (h - 20) / (maxZ - minZ + 1)))));
    const ox = Math.floor((w - (maxX - minX + 1) * cell) / 2);
    const oz = Math.floor((h - (maxZ - minZ + 1) * cell) / 2);
    for (const c of slice) {
      ctx.fillStyle = '#62a9cd';
      ctx.fillRect(ox + (c.x - minX) * cell + 1, oz + (c.z - minZ) * cell + 1, Math.max(2, cell - 2), Math.max(2, cell - 2));
    }
    if (st?.pos) {
      ctx.fillStyle = '#85dfcb';
      ctx.beginPath();
      ctx.arc(ox + (Math.floor(st.pos.x) - minX + 0.5) * cell, oz + (Math.floor(st.pos.z) - minZ + 0.5) * cell, Math.max(3, cell * 0.35), 0, Math.PI * 2);
      ctx.fill();
    }
    const look = st?.owner?.snapshot?.looking_at ?? st?.owner?.looking_at;
    if (look && Number.isFinite(look.x) && Number.isFinite(look.z)) {
      ctx.strokeStyle = '#e8bc71';
      ctx.strokeRect(ox + (Math.floor(look.x) - minX) * cell, oz + (Math.floor(look.z) - minZ) * cell, cell, cell);
    }
  }

  function renderMemoryFeed() {
    const feed = node('memory-feed');
    if (!canBuildDom || typeof feed?.replaceChildren !== 'function') return;
    const recent = memoryEntries.slice(-30).reverse();
    const nodes = recent.map(entry => {
      const box = document.createElement('div');
      box.className = 'bubble';
      const args = entry?.args ?? entry?.data?.args ?? entry?.data ?? entry;
      const cmd = entry?.command ?? args?.command;
      const label = args?.category ?? cmd?.op ?? entry?.method ?? entry?.capability ?? 'memory';
      const text = args?.fact ?? cmd?.text ?? args?.query ?? entry?.query ?? JSON.stringify(entry).slice(0, 160);
      const head = document.createElement('div');
      head.className = 'bubble-head';
      const b = document.createElement('strong');
      b.textContent = String(label);
      head.append(b);
      const body = document.createElement('div');
      body.className = 'bubble-body';
      body.textContent = String(text);
      box.append(head, body);
      return box;
    });
    if (!nodes.length) {
      const empty = document.createElement('p');
      empty.className = 'muted';
      empty.textContent = 'No narrated memory entries yet.';
      feed.replaceChildren(empty);
      return;
    }
    feed.replaceChildren(...nodes);
  }

  function renderEventFeed() {
    const feed = node('event-feed');
    if (!canBuildDom || typeof feed?.replaceChildren !== 'function') return;
    const filtered = eventEntries.filter(e => busFilter === 'all' || e.cat === busFilter).slice(-35).reverse();
    const chips = filtered.map(e => {
      const row = document.createElement('div');
      row.className = 'chip';
      row.textContent = `${e.type}: ${e.summary}`;
      return row;
    });
    feed.replaceChildren(...chips);
  }

  for (const key of ['ops', 'tools', 'thoughts']) {
    const btn = node(`filter-${key}`);
    btn?.setAttribute?.('aria-pressed', String(filters[key]));
    btn?.addEventListener?.('click', () => {
      filters[key] = !filters[key];
      btn.setAttribute?.('aria-pressed', String(filters[key]));
      saveFilters();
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
  node('floor-down')?.addEventListener?.('click', () => {
    const cur = selectedY ?? (currentVoxels[0]?.y ?? 0);
    selectedY = cur - 1; scheduleFlush(renderFloorplan);
  });
  node('floor-up')?.addEventListener?.('click', () => {
    const cur = selectedY ?? (currentVoxels[0]?.y ?? 0);
    selectedY = cur + 1; scheduleFlush(renderFloorplan);
  });
  node('floor-auto')?.addEventListener?.('click', () => {
    selectedY = null; scheduleFlush(renderFloorplan);
  });
  node('body')?.addEventListener?.('input', () => scheduleFlush(() => { renderHelperPill(); renderFloorplan(); }));

  node('load-diagnostics')?.addEventListener?.('click', async () => {
    if (typeof queryRoute !== 'function') return;
    try {
      const [overview, trace] = await Promise.all([queryRoute('/api/overview'), queryRoute('/api/trace')]);
      const roster = node('roster-chips');
      if (canBuildDom && typeof roster?.replaceChildren === 'function') {
        const bodies = Array.isArray(overview?.bodies) ? overview.bodies : [];
        const buttons = bodies.map(b => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.textContent = `${b.data?.name ?? b.body} (${b.body})`;
          btn.addEventListener('click', async () => {
            if (node('body')) node('body').value = b.body;
            renderHelperPill(); renderFloorplan();
            try { await queryRoute('/api/helper', 'POST', { body: b.body }); } catch {}
          });
          return btn;
        });
        roster.replaceChildren(...buttons);
      }
      const entries = Array.isArray(trace?.entries) ? trace.entries : [];
      node('trace-summary').textContent = entries.length
        ? entries.slice(-12).map(e => `#${e.seq ?? '?'} ${e.op ?? e.kind ?? ''} ${e.phase ?? ''} ${e.status ?? ''}`).join('\n')
        : 'No trace entries returned.';
    } catch (err) {
      node('trace-summary').textContent = `Diagnostics unavailable: ${err?.message ?? err}`;
    }
  });

  function ingestFabric(data) {
    const method = data?.method;
    if (method === 'mc.state') {
      const body = data?.params?.body;
      const d = data?.params?.data ?? data?.params ?? {};
      if (body) {
        bodyStates.set(body, { at: data?.params?.at ?? Date.now(), pos: d.pos, hp: d.hp, owner: d.owner });
        const list = node('body-list');
        if (canBuildDom && typeof list?.replaceChildren === 'function') {
          const opts = [...bodyStates.keys()].map(id => {
            const o = document.createElement('option');
            o.value = id; return o;
          });
          list.replaceChildren(...opts);
        }
      }
    } else if (method === 'body.vanished' && data?.params?.body) {
      bodyStates.delete(data.params.body);
    }
  }

  return {
    reset() {
      chatEntries.length = 0; memoryEntries.length = 0; eventEntries.length = 0;
      currentVoxels = []; bodyStates.clear();
      renderHelperPill();
      renderChatFeed(); renderMaterials(); renderFloorplan(); renderMemoryFeed(); renderEventFeed();
    },
    ingestEvent(type, data, sequence, summaryObj) {
      if (type === 'fabric.event') ingestFabric(data);
      if (type === 'fabric.disconnected') bodyStates.clear();
      if (type === 'build-plan' || type === 'action') updateMission(data);
      if (type === 'memory') { memoryEntries.push(data); if (memoryEntries.length > 128) memoryEntries.shift(); }
      const chat = toFeedEntry(type, data, sequence);
      if (chat) { chatEntries.push(chat); if (chatEntries.length > 128) chatEntries.shift(); }
      const cat = type === 'build-plan' ? 'plans' : type === 'action' ? 'actions'
        : (type === 'stream.gap' || data?.status === 'failed' || data?.error) ? 'errors' : 'state';
      eventEntries.push({ type, cat, summary: JSON.stringify(summaryObj).slice(0, 140) });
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
      chatEntries.push(...merged.slice(-128));
    },
    setVoxels(cells) { currentVoxels = Array.isArray(cells) ? cells : []; },
    flushAll() {
      renderHelperPill(); renderChatFeed(); renderMaterials(); renderFloorplan(); renderMemoryFeed(); renderEventFeed();
    },
  };
}
