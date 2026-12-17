export function mountCoglets({ window = {}, document, queryRoute, scheduleFlush, palette = {}, onOpenMemories } = {}) {
  const node = id => document?.getElementById?.(id);
  const canBuildDom = typeof document?.createElement === 'function';
  const IDS = ['product', 'coworld', 'memory', 'face', 'fast', 'slow', 'factory'];
  const bodyStates = new Map();
  const spokenReplies = [];
  let cogletMap = new Map();
  let pausedState = false;
  let busyState = false;
  let currentVoxels = [];
  let selectedY = null;
  let activeCoglet = 'product';
  let switcherOpen = false;
  let missionKey = '';

  const cleanText = raw => String(raw ?? '')
    .replace(/\bunknown\b/gi, 'unverified')
    .replace(/\bnot observed\b/gi, 'unobserved')
    .replace(/\bavailable\s*:\s*false\b/gi, 'unavailable')
    .replace(/\b(\d+)\.\d+\s*ms\b/gi, '$1 ms');

  const cleanName = raw => String(raw ?? '').replace(/^\[AI\]\s*/i, '').trim();

  const readPref = key => {
    try { return window?.localStorage?.getItem?.(key); } catch { return null; }
  };
  const savePref = (key, val) => {
    try { window?.localStorage?.setItem?.(key, val); } catch {}
  };

  const saved = readPref('craftmax.deck.coglet');
  if (IDS.includes(saved)) activeCoglet = saved;

  function selectCoglet(name, { focus = false } = {}) {
    if (!IDS.includes(name)) return;
    activeCoglet = name;
    savePref('craftmax.deck.coglet', name);
    for (const id of IDS) {
      const sel = id === name;
      const tab = node(`coglet-tab-${id}`);
      const panel = node(`coglet-panel-${id}`);
      tab?.setAttribute?.('aria-selected', String(sel));
      if (tab) tab.tabIndex = sel ? 0 : -1;
      if (panel) panel.hidden = !sel;
      if (sel && focus) tab?.focus?.();
    }
  }

  for (let i = 0; i < IDS.length; i++) {
    const id = IDS[i];
    const tab = node(`coglet-tab-${id}`);
    tab?.addEventListener?.('click', () => selectCoglet(id));
    tab?.addEventListener?.('keydown', e => {
      let next = null;
      if (e.key === 'ArrowRight') next = IDS[(i + 1) % IDS.length];
      else if (e.key === 'ArrowLeft') next = IDS[(i - 1 + IDS.length) % IDS.length];
      else if (e.key === 'Home') next = IDS[0];
      else if (e.key === 'End') next = IDS[IDS.length - 1];
      if (next) { e.preventDefault?.(); selectCoglet(next, { focus: true }); }
    });
  }
  selectCoglet(activeCoglet);

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }

  function blockColor(block) {
    const b = typeof block === 'string' ? block : '';
    const p = palette?.[b] ?? palette?.[b.replace(/^minecraft:/, '')] ?? palette?.[`minecraft:${b}`];
    return Array.isArray(p) && p.length === 3 ? `rgb(${p[0]},${p[1]},${p[2]})` : '#62a9cd';
  }

  function fmtBytes(n) {
    if (!Number.isFinite(n) || n <= 0) return '0 B';
    if (n < 1024) return `${Math.round(n)} B`;
    if (n < 1048576) return `${Math.round(n / 1024)} KB`;
    return `${Math.round(n / 1048576)} MB`;
  }

  function fmtDurationUs(us) {
    if (!Number.isFinite(us) || us < 0) return '—';
    if (us < 1000) return `${Math.round(us)} µs`;
    return `${Math.max(1, Math.round(us / 1000))} ms`;
  }

  function activeBodyId() {
    const explicit = String(node('body')?.value ?? '').trim();
    if (explicit) return explicit;
    const cow = cogletMap.get('coworld')?.detail;
    if (typeof cow?.selected_body === 'string' && cow.selected_body) return cow.selected_body;
    if (bodyStates.size === 1) return bodyStates.keys().next().value;
    let latest = null, bestAt = -1;
    for (const [id, st] of bodyStates.entries()) {
      if ((st.at ?? 0) >= bestAt) { bestAt = st.at ?? 0; latest = id; }
    }
    return latest;
  }

  function syncBodyList() {
    const list = node('body-list');
    if (!canBuildDom || typeof list?.replaceChildren !== 'function') return;
    const opts = [...bodyStates.keys()].map(id => {
      const o = document.createElement('option');
      o.value = id;
      return o;
    });
    list.replaceChildren(...opts);
  }

  function renderPresenceAndHelperPill() {
    const id = activeBodyId();
    const st = id ? bodyStates.get(id) : null;
    const pill = node('helper-pill');
    if (pill) {
      if (!st) {
        pill.textContent = id ? `Helper ${id}` : 'No helper telemetry';
      } else {
        const label = st.name ? `${cleanName(st.name)} (${id})` : id;
        const pos = st.pos && Number.isFinite(st.pos.x) && Number.isFinite(st.pos.y) && Number.isFinite(st.pos.z)
          ? `(${Math.round(st.pos.x)},${Math.round(st.pos.y)},${Math.round(st.pos.z)})`
          : 'xyz ?';
        const hp = Number.isFinite(st.hp) ? `hp ${Math.round(st.hp)}` : '';
        pill.textContent = [label, pos, hp].filter(Boolean).join(' · ');
      }
    }

    const chip = node('presence-chip');
    const labelNode = node('presence-label');
    if (chip) {
      const stateMode = pausedState ? 'paused' : busyState ? 'working' : st ? 'idle' : 'offline';
      chip.setAttribute?.('data-state', stateMode);
      const displayName = cleanName(st?.name) || (id ? 'Pip' : 'Pip · waiting');
      const coords = st?.pos && Number.isFinite(st.pos.x) && Number.isFinite(st.pos.y) && Number.isFinite(st.pos.z)
        ? ` · ${Math.round(st.pos.x)}, ${Math.round(st.pos.y)}, ${Math.round(st.pos.z)}`
        : '';
      const suffix = bodyStates.size > 1 ? ' ▾' : '';
      const full = `${displayName}${coords}${suffix}`;
      if (labelNode) labelNode.textContent = full;
      else chip.textContent = full;
    }

    const switcher = node('helper-switcher');
    if (canBuildDom && typeof switcher?.replaceChildren === 'function') {
      if (!switcherOpen || bodyStates.size <= 1) {
        switcher.hidden = true;
      } else {
        switcher.hidden = false;
        const btns = [...bodyStates.entries()].map(([bid, bst]) => {
          const b = el('button', '', cleanName(bst.name) || 'Helper');
          b.type = 'button';
          b.setAttribute('aria-pressed', String(bid === id));
          b.addEventListener('click', async () => {
            if (node('body')) node('body').value = bid;
            switcherOpen = false;
            renderPresenceAndHelperPill();
            renderFloorplan();
            renderCoworld();
            try { await queryRoute?.('/api/helper', 'POST', { body: bid }); } catch {}
          });
          return b;
        });
        switcher.replaceChildren(...btns);
      }
    }
  }

  node('presence-chip')?.addEventListener?.('click', () => {
    if (bodyStates.size <= 1) return;
    switcherOpen = !switcherOpen;
    renderPresenceAndHelperPill();
  });

  function updateMission(data) {
    const cap = data?.capability ?? data?.op;
    const args = data?.args ?? data;
    const card = node('mission-card');
    const key = String(data?.correlation_id || args?.mission || args?.intent || '').trim();
    if (key && key !== missionKey) {
      missionKey = key;
      if (node('mission-thought')) node('mission-thought').textContent = '';
    }
    if (cap === 'product.report' || args?.intent != null || args?.progress != null) {
      const phase = cleanText(args?.progress?.phase ?? args?.phase ?? 'working');
      const done = args?.progress?.done, total = args?.progress?.total;
      const unit = cleanText(args?.progress?.unit ?? 'steps');
      const status = args?.intent_status ? cleanText(args.intent_status) : '';
      if (args?.intent && node('mission-intent')) node('mission-intent').textContent = cleanText(args.intent);
      if (node('mission-phase')) node('mission-phase').textContent = `${phase}${status ? ` (${status})` : ''}`;
      if (phase === 'idle' && node('mission-thought')) node('mission-thought').textContent = '';
      if (Number.isFinite(done) && Number.isFinite(total) && total > 0 && node('mission-progress')) {
        node('mission-progress').max = total;
        node('mission-progress').value = Math.max(0, Math.min(total, done));
        if (node('mission-step-label')) node('mission-step-label').textContent = `${done}/${total} ${unit}`;
      } else if (phase === 'idle') {
        if (node('mission-progress')) { node('mission-progress').max = 1; node('mission-progress').value = 0; }
        if (node('mission-step-label')) node('mission-step-label').textContent = '';
      }
      card?.setAttribute?.('data-idle', String(phase === 'idle'));
    }
    if (cap === 'product.thought' || args?.goal_title !== undefined) {
      const title = args?.goal_title, text = args?.text;
      if (typeof title === 'string' && title && node('mission-intent')) {
        node('mission-intent').textContent = cleanText(title);
      }
      if (typeof text === 'string' && text && node('mission-thought')) {
        node('mission-thought').textContent = cleanText(text);
      }
      card?.setAttribute?.('data-idle', 'false');
    }
  }

  function renderMaterials() {
    const list = node('material-list');
    if (!canBuildDom || typeof list?.replaceChildren !== 'function') return;
    if (!currentVoxels.length) {
      list.replaceChildren(el('span', 'muted', 'No blocks in active projection.'));
      return;
    }
    const counts = new Map();
    for (const c of currentVoxels) {
      const raw = String(c.block ?? 'block');
      counts.set(raw, (counts.get(raw) ?? 0) + 1);
    }
    const chips = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 18).map(([block, n]) => {
      const chip = el('span', 'chip');
      const sw = el('span', 'swatch');
      sw.style.background = blockColor(block);
      chip.append(sw, document.createTextNode(`${cleanText(block.replace(/^minecraft:/, ''))} ×${n}`));
      return chip;
    });
    list.replaceChildren(...chips);
  }

  function autoY(st) {
    if (st?.pos && Number.isFinite(st.pos.y)) return Math.floor(st.pos.y);
    const ys = currentVoxels.map(c => c.y).filter(Number.isFinite).sort((a, b) => a - b);
    return ys.length ? ys[Math.floor(ys.length / 2)] : 0;
  }

  function drawTopDown(canvasId, cells, st, entities = []) {
    const canvas = node(canvasId);
    const ctx = canvas?.getContext?.('2d');
    if (!ctx) return;
    const w = canvas.width || 360, h = canvas.height || 240;
    ctx.clearRect(0, 0, w, h);
    const ptsX = cells.map(c => c.x), ptsZ = cells.map(c => c.z);
    const finitePos = st?.pos && Number.isFinite(st.pos.x) && Number.isFinite(st.pos.z);
    if (finitePos) { ptsX.push(Math.floor(st.pos.x)); ptsZ.push(Math.floor(st.pos.z)); }
    for (const ent of entities) {
      if (ent?.pos && Number.isFinite(ent.pos.x) && Number.isFinite(ent.pos.z)) {
        ptsX.push(Math.floor(ent.pos.x)); ptsZ.push(Math.floor(ent.pos.z));
      }
    }
    if (!ptsX.length) return;
    const pad = finitePos ? 4 : 1;
    const minX = Math.min(...ptsX) - pad, maxX = Math.max(...ptsX) + pad;
    const minZ = Math.min(...ptsZ) - pad, maxZ = Math.max(...ptsZ) + pad;
    const cell = Math.max(4, Math.min(20, Math.floor(Math.min((w - 20) / (maxX - minX + 1), (h - 20) / (maxZ - minZ + 1)))));
    const ox = Math.floor((w - (maxX - minX + 1) * cell) / 2);
    const oz = Math.floor((h - (maxZ - minZ + 1) * cell) / 2);
    for (const c of cells) {
      ctx.fillStyle = blockColor(c.block);
      ctx.fillRect(ox + (c.x - minX) * cell + 1, oz + (c.z - minZ) * cell + 1, Math.max(2, cell - 2), Math.max(2, cell - 2));
    }
    for (const ent of entities) {
      if (ent?.pos && Number.isFinite(ent.pos.x) && Number.isFinite(ent.pos.z)) {
        ctx.fillStyle = '#fcd34d';
        const ex = ox + (ent.pos.x - minX + 0.5) * cell;
        const ez = oz + (ent.pos.z - minZ + 0.5) * cell;
        ctx.fillRect(ex - 3, ez - 3, 6, 6);
      }
    }
    const look = st?.owner?.snapshot?.looking_at ?? st?.owner?.looking_at;
    if (finitePos) {
      const hx = ox + (st.pos.x - minX + 0.5) * cell;
      const hz = oz + (st.pos.z - minZ + 0.5) * cell;
      ctx.strokeStyle = 'rgba(110, 231, 183, 0.36)';
      ctx.beginPath();
      ctx.arc(hx, hz, 4 * cell, 0, Math.PI * 2);
      ctx.stroke();
      if (look && Number.isFinite(look.x) && Number.isFinite(look.z)) {
        const lx = ox + (look.x - minX + 0.5) * cell;
        const lz = oz + (look.z - minZ + 0.5) * cell;
        ctx.strokeStyle = '#fcd34d';
        ctx.beginPath();
        ctx.moveTo(hx, hz);
        ctx.lineTo(lx, lz);
        ctx.stroke();
        ctx.strokeRect(ox + (Math.floor(look.x) - minX) * cell, oz + (Math.floor(look.z) - minZ) * cell, cell, cell);
      }
      ctx.fillStyle = '#6ee7b7';
      ctx.beginPath();
      ctx.arc(hx, hz, Math.max(3, cell * 0.34), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function renderFloorplan() {
    const id = activeBodyId(), st = id ? bodyStates.get(id) : null;
    const targetY = selectedY ?? autoY(st);
    if (node('floor-y-label')) node('floor-y-label').textContent = `Y=${targetY}${selectedY == null ? ' (auto)' : ''}`;
    const slice = currentVoxels.filter(c => c.y === targetY);
    drawTopDown('build-floor', slice, st);
  }

  function renderRail() {
    const subs = {
      product: () => {
        const d = cogletMap.get('product')?.detail;
        return d ? `${d.commits ?? 0} commits · ${currentVoxels.length} voxels` : `${currentVoxels.length} voxels`;
      },
      coworld: () => {
        const id = activeBodyId(), st = id ? bodyStates.get(id) : null;
        return st ? `${Number.isFinite(st.hp) ? `${Math.round(st.hp)} HP` : 'Online'} · ${st.ops?.length ?? 0} ops` : 'Standby';
      },
      memory: () => {
        const d = cogletMap.get('memory')?.detail;
        const n = (d?.recent_requests?.length ?? 0) + (d?.goal_receipts?.length ?? 0) + (d?.learned_recipes?.length ?? 0);
        return `${n} records`;
      },
      face: () => {
        const d = cogletMap.get('face')?.detail;
        return d?.rcon_enabled ? 'RCON HUD Active' : 'Voice & Subtitle';
      },
      fast: () => {
        const d = cogletMap.get('fast')?.detail;
        return `${d?.queue_len ?? 0}/32 queued`;
      },
      slow: () => {
        const d = cogletMap.get('slow')?.detail;
        return `Round ${d?.active_round ?? 0}/64`;
      },
      factory: () => {
        const d = cogletMap.get('factory')?.detail;
        const t = Array.isArray(d?.tasks) ? d.tasks.length : 0;
        return d?.active_trial ? 'Trial active' : `${t} tasks · ${d?.learned_recipes?.length ?? 0} skills`;
      },
    };
    for (const id of IDS) {
      const sub = node(`coglet-sub-${id}`);
      if (sub) sub.textContent = subs[id]();
    }
  }

  function renderProductMetrics() {
    const box = node('product-metrics');
    if (!canBuildDom || typeof box?.replaceChildren !== 'function') return;
    const d = cogletMap.get('product')?.detail ?? {};
    const usage = d.last_usage ?? {};
    const compute = Number(usage.compute ?? 0);
    const computePct = Math.min(100, Math.round((compute / 100_000_000) * 100));
    const wallStr = fmtDurationUs(Number(usage.wall_time_us));
    const grid = el('div', 'mind-grid');

    const t1 = el('div', 'stat-tile');
    t1.append(el('h3', '', 'WASI Commits & WAL'), el('div', 'stat-val mono', `${d.commits ?? 0} commits · ${fmtBytes(d.wal_bytes ?? 0)}`),
      el('span', 'muted mono', d.last_record_hash ? `Hash ${String(d.last_record_hash).slice(0, 12)}…` : 'Clean bootstrap'));

    const t2 = el('div', 'stat-tile');
    const bar = el('div', 'gauge-bar');
    const fill = el('div', 'gauge-fill');
    fill.style.width = `${computePct}%`;
    bar.append(fill);
    t2.append(el('h3', '', 'Step Compute & Wall Time'), el('div', 'stat-val mono', `${computePct}% of 100M · ${wallStr}`), bar);

    const verify = d.active?.blueprint_verify ?? d.settled?.blueprint_verify;
    const t3 = el('div', 'stat-tile');
    if (verify) {
      t3.append(el('h3', '', 'Blueprint Verification'),
        el('div', 'stat-val mono', `${verify.correct ?? 0} / ${verify.total ?? 0} blocks verified`),
        el('span', 'muted', `${verify.missing_count ?? 0} remaining · ${verify.wrong_count ?? 0} mismatched`));
    } else {
      t3.append(el('h3', '', 'Standing Goal'),
        el('div', 'stat-val', cleanText(d.goal || 'No active architectural goal')),
        el('span', 'muted', d.surprises?.length ? `${d.surprises.length} world surprise(s)` : 'World state consistent'));
    }
    grid.append(t1, t2, t3);

    const hist = Array.isArray(d.usage_history) ? d.usage_history : [];
    if (hist.length > 1) {
      const maxC = Math.max(1, ...hist.map(h => Number(h.compute ?? 1)));
      const spark = el('div', 'spark-bars');
      for (const h of hist.slice(-20)) {
        const col = el('div', 'spark-col');
        col.style.height = `${Math.max(12, Math.round((Number(h.compute ?? 0) / maxC) * 100))}%`;
        col.title = `Commit #${h.commit}: ${fmtDurationUs(Number(h.wall_time_us))}`;
        spark.append(col);
      }
      box.replaceChildren(grid, spark);
    } else {
      box.replaceChildren(grid);
    }
  }

  function renderCoworld() {
    const id = activeBodyId(), st = id ? bodyStates.get(id) : null;
    const d = cogletMap.get('coworld')?.detail ?? {};
    const slice = st?.localSlice?.length ? st.localSlice : (Array.isArray(d.nearby?.local_slice) ? d.nearby.local_slice : []);
    const entities = st?.entities?.length ? st.entities : (Array.isArray(d.nearby?.entities) ? d.nearby.entities : []);
    drawTopDown('coworld-radar', slice, st, entities);

    const vitals = node('coworld-vitals');
    if (!canBuildDom || typeof vitals?.replaceChildren !== 'function') return;
    const hp = Number.isFinite(st?.hp) ? Math.round(st.hp) : (Number.isFinite(d.body?.hp) ? Math.round(d.body.hp) : null);
    const pos = st?.pos ?? d.body?.pos;
    const posStr = pos && Number.isFinite(pos.x) ? `(${Math.round(pos.x)}, ${Math.round(pos.y)}, ${Math.round(pos.z)})` : 'Awaiting coordinates';
    const kind = cleanText(st?.kind ?? d.body?.kind ?? 'allay');
    const moves = cleanText(st?.moves ?? d.body?.moves ?? 'fly');

    const g = el('div', 'mind-grid');
    const c1 = el('div', 'stat-tile');
    const hpBar = el('div', 'gauge-bar');
    const hpFill = el('div', 'gauge-fill');
    hpFill.style.width = `${hp != null ? Math.min(100, Math.round((hp / 20) * 100)) : 0}%`;
    hpBar.append(hpFill);
    c1.append(el('h3', '', 'Helper Body Vitals'), el('div', 'stat-val mono', `${hp != null ? `${hp} / 20 HP` : 'Standby'} · ${posStr}`), hpBar, el('span', 'muted', `${kind} · locomotion: ${moves}`));

    const c2 = el('div', 'stat-tile');
    const ownerOnline = st?.owner?.online ?? d.owner?.online;
    const look = st?.owner?.snapshot?.looking_at ?? st?.owner?.looking_at ?? d.owner?.looking_at;
    const lookStr = look && Number.isFinite(look.x) ? `Looking at (${Math.round(look.x)}, ${Math.round(look.y)}, ${Math.round(look.z)})` : 'No targeted block';
    c2.append(el('h3', '', 'Owner Custody'), el('div', 'stat-val', ownerOnline ? 'Owner Online & Linked' : 'Owner Offline'), el('span', 'muted', lookStr));

    const c3 = el('div', 'stat-tile');
    const inv = st?.inventory ?? d.body?.inventory ?? [];
    c3.append(el('h3', '', 'Inventory & Receiver'),
      el('div', 'stat-val', inv.length ? inv.map(i => `${cleanText(i.item)} ×${i.count ?? 1}`).join(', ') : 'Empty hand / creative'),
      el('span', 'muted mono', `Host Projected · Standby WAL: ${fmtBytes(d.standby_receiver?.wal_bytes ?? 0)}`));
    g.append(c1, c2, c3);

    const blocks = Array.isArray(d.nearby?.block_counts) ? d.nearby.block_counts : [];
    const blockWrap = el('div', 'chips');
    for (const b of blocks.slice(0, 10)) {
      const chip = el('span', 'chip');
      const sw = el('span', 'swatch');
      sw.style.background = blockColor(b.block);
      chip.append(sw, document.createTextNode(`${cleanText(b.block)} ×${b.count}`));
      blockWrap.append(chip);
    }

    const ops = st?.ops ?? d.body?.ops ?? [];
    const opsWrap = el('div', 'chips');
    for (const op of ops) opsWrap.append(el('span', 'chip mono', cleanText(op)));

    vitals.replaceChildren(g, ...(blocks.length ? [el('h3', '', 'Nearby Terrain Composition'), blockWrap] : []), ...(ops.length ? [el('h3', '', 'Granted Adapter Capabilities'), opsWrap] : []));
  }

  function renderMemoryCoglet() {
    const box = node('coglet-memory-body');
    if (!canBuildDom || typeof box?.replaceChildren !== 'function') return;
    const d = cogletMap.get('memory')?.detail ?? {};
    const reqs = Array.isArray(d.recent_requests) ? d.recent_requests : [];
    const recs = Array.isArray(d.goal_receipts) ? d.goal_receipts : [];
    const skills = Array.isArray(d.learned_recipes) ? d.learned_recipes : [];

    const g = el('div', 'mind-grid');
    const addTile = (title, val, sub) => {
      const t = el('div', 'stat-tile');
      t.append(el('h3', '', title), el('div', 'stat-val', val), el('span', 'muted', sub));
      g.append(t);
    };
    addTile('Episodic Requests', `${reqs.length} recent`, cleanText(d.goal || 'No pinned standing goal'));
    addTile('Action Receipts', `${recs.length} retained`, `${d.retained_events_count ?? 0} live memory stream events`);
    addTile('Learned Skills & WAL', `${skills.length} recipes`, `Host Projected · Standby WAL: ${fmtBytes(d.standby_receiver?.wal_bytes ?? 0)}`);

    const list = el('div', 'card');
    const head = el('div', 'between');
    head.append(el('h2', '', 'Recent Committed Memory Records'));
    const jump = el('button', 'link-chip', 'Browse All Memories →');
    jump.type = 'button';
    jump.addEventListener('click', () => onOpenMemories?.());
    head.append(jump);
    list.append(head);

    const rows = [
      ...recs.slice(-4).reverse().map(r => `Receipt · ${cleanText(r.args_summary)} (${cleanText(r.status)})`),
      ...reqs.slice(-3).reverse().map(r => `Owner turn · “${cleanText(r)}”`),
    ];
    if (!rows.length) list.append(el('p', 'muted', 'No committed memory records in this session yet.'));
    else for (const r of rows) list.append(el('div', 'trace-row', r));
    box.replaceChildren(g, list);
  }

  function renderFaceCoglet() {
    const box = node('coglet-face-body');
    if (!canBuildDom || typeof box?.replaceChildren !== 'function') return;
    const d = cogletMap.get('face')?.detail ?? {};
    const hud = d.active_hud;
    const g = el('div', 'mind-grid');

    const t1 = el('div', 'stat-tile');
    t1.append(el('h3', '', 'Option-PTT Stage'),
      el('div', 'stat-val', hud?.state ? `${cleanText(hud.state)}: “${cleanText(hud.text ?? '')}”` : 'Idle · ready for Option key'),
      el('span', 'muted', `${d.voice_attempts ?? 0} admitted voice turn(s)`));

    const t2 = el('div', 'stat-tile');
    t2.append(el('h3', '', 'In-Game RCON HUD Bridge'),
      el('div', 'stat-val', d.rcon_enabled ? 'Connected to Minecraft Actionbar' : 'Flightdeck Subtitle Mode'),
      el('span', 'muted mono', `Host Projected · Standby WAL: ${fmtBytes(d.standby_receiver?.wal_bytes ?? 0)}`));
    g.append(t1, t2);

    const speechCard = el('div', 'card');
    speechCard.append(el('h2', '', 'Recent Spoken Utterances & Voice Turns'));
    const turns = Array.isArray(d.recent_turns) ? d.recent_turns : [];
    const items = [
      ...turns.slice(0, 4).map(v => `🎙 You (PTT): “${cleanText(v.text)}”`),
      ...spokenReplies.slice(-4).reverse().map(s => `◈ Pip: “${cleanText(s)}”`),
    ];
    if (!items.length) speechCard.append(el('p', 'muted', 'No voice turns recorded yet. Hold Option in Minecraft to speak.'));
    else for (const line of items) speechCard.append(el('div', 'trace-row', line));
    box.replaceChildren(g, speechCard);
  }

  function renderFastCoglet() {
    const box = node('coglet-fast-body');
    if (!canBuildDom || typeof box?.replaceChildren !== 'function') return;
    const d = cogletMap.get('fast')?.detail ?? {};
    const qLen = Number(d.queue_len ?? 0);
    const pct = Math.min(100, Math.round((qLen / 32) * 100));

    const g = el('div', 'mind-grid');
    const t1 = el('div', 'stat-tile');
    t1.append(el('h3', '', 'In-Flight Actuator'),
      el('div', 'stat-val', d.in_flight?.summary ? cleanText(d.in_flight.summary) : 'Idle · no active wire call'),
      el('span', 'muted mono', d.in_flight?.op ? cleanText(d.in_flight.op) : 'Awaiting batch'));

    const t2 = el('div', 'stat-tile');
    const bar = el('div', 'gauge-bar');
    const fill = el('div', 'gauge-fill');
    fill.style.width = `${pct}%`;
    bar.append(fill);
    t2.append(el('h3', '', 'Validated Fast Batch Queue'), el('div', 'stat-val mono', `${qLen} / 32 steps queued`), bar,
      el('span', 'muted mono', `Host Projected · Standby fast.wal: ${fmtBytes(d.standby_guest?.wal_bytes ?? 0)} (50 ms ceiling)`));
    g.append(t1, t2);

    const traceCard = el('div', 'card');
    traceCard.append(el('h2', '', 'Recent Wire Dispatches & Adapter Receipts'));
    const traces = Array.isArray(d.recent_traces) ? d.recent_traces : [];
    if (!traces.length) {
      traceCard.append(el('p', 'muted', 'No adapter wire calls recorded yet.'));
    } else {
      for (const tr of traces.slice(0, 10)) {
        const pos = tr.pos && Number.isFinite(tr.pos.x) ? ` @ (${Math.round(tr.pos.x)}, ${Math.round(tr.pos.y)}, ${Math.round(tr.pos.z)})` : '';
        const status = tr.status ? cleanText(tr.status) : cleanText(tr.phase);
        const code = tr.code ? ` · ${cleanText(tr.code)}` : '';
        traceCard.append(el('div', 'trace-row mono', `${cleanText(tr.op)} → ${status}${code}${pos}`));
      }
    }
    box.replaceChildren(g, traceCard);
  }

  function renderSlowCoglet() {
    const box = node('coglet-slow-body');
    if (!canBuildDom || typeof box?.replaceChildren !== 'function') return;
    const d = cogletMap.get('slow')?.detail ?? {};
    const round = Number(d.active_round ?? 0);
    const pct = Math.min(100, Math.round((round / 64) * 100));

    const g = el('div', 'mind-grid');
    const t1 = el('div', 'stat-tile');
    const bar = el('div', 'gauge-bar');
    const fill = el('div', 'gauge-fill');
    fill.style.width = `${pct}%`;
    bar.append(fill);
    t1.append(el('h3', '', 'Deliberative Planner Round'), el('div', 'stat-val mono', `Round ${round} / 64`), bar);

    const t2 = el('div', 'stat-tile');
    t2.append(el('h3', '', 'Model Gateway State'),
      el('div', 'stat-val', d.model_pending ? 'Awaiting planner decision…' : 'Ready'),
      el('span', 'muted', `Host Projected · Profile: ${cleanText(d.play_profile || 'creative-sandbox')} · Standby slow.wal: ${fmtBytes(d.standby_guest?.wal_bytes ?? 0)}`));
    g.append(t1, t2);

    const commits = Array.isArray(d.planner_commits) ? d.planner_commits : [];
    const card = el('div', 'card');
    card.append(el('h2', '', 'Recent Planner Commit Timings'));
    if (!commits.length) {
      card.append(el('p', 'muted', 'No planner commits recorded yet.'));
    } else {
      for (const c of commits.slice(-8).reverse()) {
        const kinds = Array.isArray(c.events) ? c.events.map(cleanText).join(', ') : 'step';
        card.append(el('div', 'trace-row mono', `Commit #${c.commit} · ${fmtDurationUs(Number(c.wall_time_us))} · ${fmtBytes(Number(c.host_bytes ?? 0))} · ${kinds}`));
      }
    }
    box.replaceChildren(g, card);
  }

  function renderFactoryCoglet() {
    const box = node('coglet-factory-body');
    if (!canBuildDom || typeof box?.replaceChildren !== 'function') return;
    const d = cogletMap.get('factory')?.detail ?? {};
    const tasks = Array.isArray(d.tasks) ? d.tasks : [];
    const skills = Array.isArray(d.learned_recipes) ? d.learned_recipes : [];

    const g = el('div', 'mind-grid');
    const t1 = el('div', 'stat-tile');
    t1.append(el('h3', '', 'Factory Runtime WAL'),
      el('div', 'stat-val mono', d.wal_present ? `Active · ${fmtBytes(d.wal_bytes ?? 0)}` : 'Standby'),
      el('span', 'muted', d.active_trial ? 'Skill trial in probation' : 'No active probation trial'));

    const t2 = el('div', 'stat-tile');
    t2.append(el('h3', '', 'Synthesized Skills & Tasks'),
      el('div', 'stat-val mono', `${skills.length} installed · ${tasks.length} tasks`),
      el('span', 'muted', 'Deterministic reviewed recipes'));
    g.append(t1, t2);

    const card = el('div', 'card');
    card.append(el('h2', '', 'Factory Synthesis Queue & Installed Recipes'));
    if (!tasks.length && !skills.length) {
      card.append(el('p', 'muted', 'No Factory synthesis tasks or custom recipes installed yet.'));
    } else {
      for (const tk of tasks.slice(-8).reverse()) {
        card.append(el('div', 'trace-row mono', `Task ${cleanText(tk.id)} · ${cleanText(tk.status)}`));
      }
      for (const sk of skills) {
        card.append(el('div', 'trace-row', `Recipe: ${cleanText(sk.title)} (${sk.steps_count ?? 0} steps)`));
      }
    }
    box.replaceChildren(g, card);
  }

  const currentFloorY = () => {
    const id = activeBodyId();
    return selectedY ?? autoY(id ? bodyStates.get(id) : null);
  };
  node('floor-down')?.addEventListener?.('click', () => { selectedY = currentFloorY() - 1; scheduleFlush(renderFloorplan); });
  node('floor-up')?.addEventListener?.('click', () => { selectedY = currentFloorY() + 1; scheduleFlush(renderFloorplan); });
  node('floor-auto')?.addEventListener?.('click', () => { selectedY = null; scheduleFlush(renderFloorplan); });
  node('body')?.addEventListener?.('input', () => scheduleFlush(() => { renderPresenceAndHelperPill(); renderFloorplan(); renderCoworld(); }));

  node('load-diagnostics')?.addEventListener?.('click', async () => {
    if (typeof queryRoute !== 'function') return;
    try {
      const [overview, trace] = await Promise.all([queryRoute('/api/overview'), queryRoute('/api/trace')]);
      if (Array.isArray(overview?.coglets)) ingestCoglets(overview.coglets, overview.deck);
      if (Array.isArray(overview?.bodies)) {
        for (const b of overview.bodies) {
          if (!b?.body) continue;
          const d = b.data ?? b;
          const prev = bodyStates.get(b.body) ?? {};
          bodyStates.set(b.body, {
            ...prev,
            name: d.name ?? prev.name,
            kind: d.kind ?? prev.kind,
            moves: d.capabilities?.moves ?? prev.moves,
            ops: d.capabilities?.ops ?? prev.ops,
            pos: d.pos ?? d.position ?? prev.pos,
            hp: d.hp ?? prev.hp,
            owner: d.owner ?? prev.owner,
            at: b.at ?? prev.at ?? 1,
          });
        }
      }
      if (overview?.selected_body && node('body') && !String(node('body').value ?? '').trim()) {
        node('body').value = overview.selected_body;
      }
      const entries = Array.isArray(trace?.entries) ? trace.entries : [];
      if (node('trace-summary')) {
        node('trace-summary').textContent = entries.length
          ? entries.slice(-12).map(e => `#${e.seq ?? '?'} ${e.op ?? e.kind ?? ''} ${e.phase ?? ''} ${e.status ?? ''}`).join('\n')
          : 'No trace entries returned.';
      }
      flushAll();
    } catch (err) {
      if (node('trace-summary')) node('trace-summary').textContent = `Diagnostics unavailable: ${cleanText(err?.message ?? err)}`;
    }
  });

  function ingestFabric(data) {
    const method = data?.method;
    const body = data?.params?.body;
    if ((method === 'mc.state' || method === 'body.appeared') && body) {
      const d = data?.params?.data ?? data?.params ?? {};
      const prev = bodyStates.get(body) ?? {};
      const pos = d.pos ?? d.position ?? prev.pos;
      let localSlice = prev.localSlice ?? [];
      const rawCells = Array.isArray(d.scan) ? d.scan : (Array.isArray(d.near) ? d.near : null);
      if (rawCells && pos && Number.isFinite(pos.y)) {
        const ry = Math.floor(pos.y);
        localSlice = [];
        for (let i = 0; i < rawCells.length && localSlice.length < 96; i++) {
          const c = rawCells[i];
          const b = c?.block;
          if (!b || b === 'minecraft:air' || b === 'minecraft:cave_air' || b === 'minecraft:void_air') continue;
          const x = c.pos?.x ?? c.x, y = c.pos?.y ?? c.y, z = c.pos?.z ?? c.z;
          if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z) && Math.abs(y - ry) <= 2) {
            localSlice.push({ x, y, z, block: b.replace(/^minecraft:/, '') });
          }
        }
      }
      bodyStates.set(body, {
        at: data?.params?.at ?? (prev.at ?? 0) + 1,
        name: d.name ?? prev.name,
        kind: d.kind ?? prev.kind,
        moves: d.capabilities?.moves ?? prev.moves,
        ops: d.capabilities?.ops ?? prev.ops,
        pos,
        hp: d.hp ?? prev.hp,
        inventory: Array.isArray(d.inventory) ? d.inventory : prev.inventory,
        entities: Array.isArray(d.entities) ? d.entities : prev.entities,
        owner: d.owner ?? prev.owner,
        localSlice,
      });
      syncBodyList();
    } else if ((method === 'body.vanished' || method === 'body.gone') && body) {
      bodyStates.delete(body);
      syncBodyList();
    }
  }

  function ingestCoglets(list, deck) {
    if (Array.isArray(list)) {
      cogletMap = new Map(list.filter(c => c?.name).map(c => [c.name, c]));
      const cow = cogletMap.get('coworld')?.detail;
      if (cow) {
        if (Array.isArray(cow.roster)) {
          for (const r of cow.roster) {
            if (!r?.body) continue;
            const prev = bodyStates.get(r.body) ?? {};
            bodyStates.set(r.body, {
              ...prev,
              name: r.name ?? prev.name,
              kind: r.kind ?? prev.kind,
              moves: r.moves ?? prev.moves,
            });
          }
        }
        if (cow.body?.id) {
          const b = cow.body;
          const prev = bodyStates.get(b.id) ?? {};
          bodyStates.set(b.id, {
            ...prev,
            name: b.name ?? prev.name,
            kind: b.kind ?? prev.kind,
            moves: b.moves ?? prev.moves,
            ops: Array.isArray(b.ops) && b.ops.length ? b.ops : prev.ops,
            pos: b.pos && typeof b.pos === 'object' ? b.pos : prev.pos,
            hp: Number.isFinite(b.hp) ? b.hp : prev.hp,
            inventory: Array.isArray(b.inventory) ? b.inventory : prev.inventory,
            owner: cow.owner ?? prev.owner,
            localSlice: Array.isArray(cow.nearby?.local_slice) && cow.nearby.local_slice.length ? cow.nearby.local_slice : prev.localSlice,
            entities: Array.isArray(cow.nearby?.entities) ? cow.nearby.entities : prev.entities,
          });
        }
        syncBodyList();
      }
      const prod = cogletMap.get('product')?.detail;
      if (prod?.active) {
        if (node('mission-intent') && prod.goal) node('mission-intent').textContent = cleanText(prod.goal);
      }
    }
    if (deck && typeof deck === 'object') {
      pausedState = deck.paused === true;
      busyState = deck.pip_state?.busy === true;
    }
  }

  function flushAll() {
    renderPresenceAndHelperPill();
    renderRail();
    renderProductMetrics();
    renderMaterials();
    renderFloorplan();
    renderCoworld();
    renderMemoryCoglet();
    renderFaceCoglet();
    renderFastCoglet();
    renderSlowCoglet();
    renderFactoryCoglet();
  }

  return {
    selectCoglet,
    reset() {
      bodyStates.clear();
      cogletMap.clear();
      spokenReplies.length = 0;
      currentVoxels = [];
      pausedState = false;
      busyState = false;
      switcherOpen = false;
      missionKey = '';
      if (node('mission-intent')) node('mission-intent').textContent = 'Idle · awaiting mission';
      if (node('mission-phase')) node('mission-phase').textContent = 'idle';
      if (node('mission-step-label')) node('mission-step-label').textContent = '';
      if (node('mission-thought')) node('mission-thought').textContent = '';
      if (node('mission-progress')) { node('mission-progress').max = 1; node('mission-progress').value = 0; }
      node('mission-card')?.setAttribute?.('data-idle', 'true');
      flushAll();
    },
    ingestCoglets,
    ingestSnapshot(panels, coglets, deck) {
      spokenReplies.length = 0;
      for (const entry of panels?.chat ?? []) {
        const d = entry?.data ?? entry;
        const txt = d?.args?.text ?? (d?.role !== 'user' ? d?.text : null);
        if (typeof txt === 'string' && txt) spokenReplies.push(txt);
      }
      for (const entry of panels?.['build-plan'] ?? []) {
        updateMission(entry?.data ?? entry);
      }
      ingestCoglets(coglets, deck);
    },
    ingestEvent(type, data) {
      if (type === 'fabric.event') ingestFabric(data);
      if (type === 'fabric.disconnected') bodyStates.clear();
      if (type === 'build-plan' || type === 'action') updateMission(data);
      if (type === 'action' && ['face.say', 'speech.speak_chunk'].includes(data?.capability) && typeof data?.args?.text === 'string') {
        spokenReplies.push(data.args.text);
        if (spokenReplies.length > 32) spokenReplies.shift();
      }
      if (type === 'voice.hud' && data?.scope === 'daemon_ui') {
        const face = cogletMap.get('face');
        if (face?.detail) {
          face.detail.active_hud = data.state === 'clear' ? null : { body: data.body, state: data.state, text: data.text, turn: data.turn };
        }
      }
      if (type === 'coglet.state') ingestCoglets(data?.coglets, data?.deck);
    },
    setVoxels(cells) { currentVoxels = Array.isArray(cells) ? cells : []; },
    flushAll,
  };
}
