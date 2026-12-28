import { pipeline } from 'node:stream/promises';
import { mountTelemetry } from './ui/telemetry.mjs';
import { mountSettings } from './ui/settings.mjs';
import { mountViews } from './ui/views.mjs';
import { BUILD_PALETTE, CURATED_KB, mountKb } from './ui/kb.mjs';
import { deckStyles } from './ui/styles.mjs';
import { createWorkspaceBridge } from '../macos-app/workspace-bridge.mjs';

// Same-origin read-mostly HTTP facade; the daemon owns all voice and Face presence. No policy reducer, receipt writer,
// planner, model port or scheduler belongs on the server side of Flightdeck.
export function daemonHandler(client, { origin, html }) {
  return async (req, res) => {
    let url;
    try { url = new URL(req.url, origin); }
    catch { res.writeHead(400); res.end(); return; }
    if (req.headers.host !== new URL(origin).host ||
        (req.headers.origin && req.headers.origin !== origin)) {
      res.writeHead(403); res.end(); return;
    }
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8',
        'content-security-policy': "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'",
        'cache-control': 'no-store' });
      res.end(html); return;
    }
    const path = url.pathname;
    if (req.method === 'GET' && path === '/api/stream' && url.searchParams.size !== 0) { res.writeHead(400); res.end(); return; }
    if (!((req.method === 'GET' && ['/health', '/api/stream', '/api/overview', '/api/trace', '/api/settings'].includes(path)) ||
          (req.method === 'POST' && ['/api/settings', '/api/command', '/api/helper', '/api/chat'].includes(path)))) {
      res.writeHead(404); res.end(); return;
    }
    const abort = new AbortController();
    const cancel = () => abort.abort();
    res.once('close', cancel);
    try {
      let body;
      const headers = {};
      for (const name of ['content-type']) {
        if (typeof req.headers[name] === 'string') headers[name] = req.headers[name];
      }
      if (req.method === 'POST') {
        const media = req.headers['content-type']?.split(';')[0].trim().toLowerCase();
        if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
          res.writeHead(415); res.end(); return;
        }
        const chunks = []; let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > (path === '/api/settings' ? 8192 : 32768)) { res.writeHead(413); res.end(); return; }
          chunks.push(chunk);
        }
        body = Buffer.concat(chunks);
        if (path === '/api/chat') {
          let chat;
          try { chat = JSON.parse(body); } catch { res.writeHead(400); res.end(); return; }
          if (chat && Object.hasOwn(chat, 'turn_id')) { res.writeHead(400); res.end(); return; }
        }
      }
      // Never forward browser Origin/Host, cookies, credentials or Last-Event-ID.
      // Each SSE connection is a fresh daemon subscription, not a replay request.
      const upstream = await client.request(path, { method: req.method, headers, body, signal: abort.signal });
      res.writeHead(upstream.statusCode, { 'content-type': upstream.headers['content-type'] ?? 'application/json',
        'cache-control': 'no-store', ...(path === '/api/stream' ? { 'x-accel-buffering': 'no' } : {}) });
      await pipeline(upstream, res);
    } catch (error) {
      if (!res.headersSent) {
        const status = error?.status === 413 ? 413 : 502;
        res.writeHead(status, { 'content-type': 'application/json' });
        if (!res.destroyed) res.end(status === 413 ? '' : JSON.stringify({ ok: false, error: 'Daemon unavailable; command outcome may be unknown. Never replay automatically.' }));
      } else if (!res.destroyed) {
        res.destroy();
      }
    } finally { res.off('close', cancel); }
  };
}

// Serialized into the daemon-only page. Every panel changes only on SSE ingress.
export function mountDaemonDeck({ window, document, fetch, telemetry = mountTelemetry, views = mountViews, settings = mountSettings, kb = mountKb, kbData = [], palette = {}, workspace = createWorkspaceBridge }) {
  const bridge = workspace(window);
  const $ = id => document.getElementById(id);
  const panels = { memory: [], 'build-plan': [], spend: [], chat: [], events: [] };
  const dirty = new Set();
  // One delivery slot per retained chat line, including speech-only lines.
  // Keep only bridge identity, never the original SSE payload or evicted work.
  const pendingRendered = [];
  let rafId = null, viewRafId = null, renderEpoch = 0;

  const cancelFrame = () => {
    if (rafId != null && typeof window?.cancelAnimationFrame === 'function') window.cancelAnimationFrame(rafId);
    if (viewRafId != null && typeof window?.cancelAnimationFrame === 'function') window.cancelAnimationFrame(viewRafId);
    rafId = null; viewRafId = null;
  };
  const scheduleFlush = fn => {
    if (typeof window?.requestAnimationFrame !== 'function') { fn(); return; }
    if (rafId != null) return;
    const tag = renderEpoch;
    rafId = window.requestAnimationFrame(() => { rafId = null; if (tag === renderEpoch) fn(); });
  };
  let pendingViewFn = null;
  const scheduleViewFlush = fn => {
    if (typeof window?.requestAnimationFrame !== 'function') { fn(); return; }
    pendingViewFn = fn;
    if (viewRafId != null) return;
    const tag = renderEpoch;
    viewRafId = window.requestAnimationFrame(() => {
      viewRafId = null;
      const run = pendingViewFn; pendingViewFn = null;
      if (tag === renderEpoch && run) run();
    });
  };
  const queryRoute = async (path, method = 'GET', payload) => {
    const opts = method === 'GET' ? { method }
      : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload ?? {}) };
    const r = await fetch(path, opts);
    const text = typeof r.text === 'function' ? await r.text() : '';
    let data = null;
    if (text.trim()) {
      try { data = JSON.parse(text); } catch (err) { if (r.ok) throw err; }
    } else if (typeof r.json === 'function' && typeof r.text !== 'function') {
      data = await r.json();
    }
    if (!r.ok) {
      const err = Error(data?.error ?? (text.trim() || `HTTP ${r.status}`));
      err.status = r.status;
      throw err;
    }
    return data;
  };
  const settingsDeck = settings({ document, queryRoute });
  const viewDeck = views({ window, document, queryRoute, scheduleFlush: scheduleViewFlush, palette,
    onTabSelect: name => { if (name === 'settings') return settingsDeck.load(); } });
  const projection = telemetry({ window, document, onVoxels: cells => viewDeck.setVoxels(cells), palette });
  kb({ document, kbData });

  const compactEvent = (type, data) => {
    if (type === 'fabric.event' && data?.method === 'mc.state') {
      const d = data?.params?.data ?? data?.params ?? {};
      return {
        type: 'fabric.event', method: 'mc.state', body: data?.params?.body, pos: d.pos, hp: d.hp,
        owner: d.owner ? { player: d.owner.player, online: d.owner.online, looking_at: d.owner.snapshot?.looking_at ?? d.owner.looking_at } : undefined,
        scan_count: Array.isArray(d.scan) ? d.scan.length : undefined,
        near_count: Array.isArray(d.near) ? d.near.length : undefined,
        entities_count: Array.isArray(d.entities) ? d.entities.length : undefined,
        inventory_count: Array.isArray(d.inventory) ? d.inventory.length : undefined,
      };
    }
    if (type === 'event' && data && typeof data === 'object') {
      const j = data.committed?.journal;
      return {
        type: 'event', guest: data.guest ?? data.target,
        status: j?.status ?? data.status, usage: j?.usage,
        event_kinds: Array.isArray(j?.events) ? j.events.map(e => e?.kind).filter(Boolean) : undefined,
        action_caps: Array.isArray(j?.actions) ? j.actions.map(a => a?.capability).filter(Boolean) : undefined,
      };
    }
    return { type, data };
  };
  const formatLine = (key, value) => {
    if (typeof value === 'string') return value;
    return (key === 'events' || key === 'build-plan') ? JSON.stringify(value) : JSON.stringify(value, null, 2);
  };
  const show = key => { $(key).textContent = panels[key].length ? panels[key].join('\n') : 'Unknown · no daemon events received'; };
  const flushDirty = () => {
    for (const key of dirty) show(key);
    dirty.clear();
    viewDeck.flushAll();
    for (let i = 0; i < pendingRendered.length; i++) {
      const data = pendingRendered[i];
      pendingRendered[i] = null;
      if (data) bridge.rendered(data);
    }
  };
  const ingest = (key, value, { render = true, raw = value, delivery = null } = {}) => {
    panels[key].push(formatLine(key, value));
    if (panels[key].length > 128) panels[key].shift();
    if (key === 'chat') {
      pendingRendered.push(delivery);
      if (pendingRendered.length > 128) pendingRendered.shift();
    }
    if (render) {
      dirty.add(key);
      projection.update(key, raw);
      scheduleFlush(flushDirty);
    } else {
      projection.ingest(key, raw);
    }
  };
  const turn = () => window.crypto.randomUUID().replaceAll('-', '');
  let activeTurn = turn();
  let submitted = 0, admitted = 0;
  async function command(value) {
    const response = await fetch('/api/command', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(value) });
    const result = await response.json();
    if (!response.ok || !result.ok) throw Error(result.error ?? 'Command refused');
    if (['chat', 'voice', 'steer'].includes(value.op)) bridge.admitted({ accepted: true, id: value.turn, text: value.text });
    $('admission').textContent = 'Daemon accepted command · not evidence of completion';
    return result;
  }
  let undoBody;
  function undoButton(key, part, count) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = part == null ? 'Undo Task' : 'Revert Part';
    button.disabled = count <= 0;
    button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        const { result } = await command({ op: 'creative_restore', turn: activeTurn, job_id: key.job, task_id: key.task, part_id: part });
        $('admission').textContent = `Restored ${result.restored}/${result.total} cells · ${result.skipped} skipped · ${result.complete ? 'finished' : 'interrupted'}`;
        if (part != null) { $('input').value = 'Re-steer ' + part + '…'; $('input').focus?.(); }
      } catch (error) { $('admission').textContent = error.message + ' · no automatic retry'; }
    });
    return button;
  }
  const showUndo = snapshot => {
    const box = $('creative-undo'), work = $('undo-tasks');
    if (!box || !work) return;
    const ledger = snapshot?.creative_undo;
    undoBody = ledger?.body;
    box.hidden = !ledger;
    work.hidden = true;
    box.textContent = work.textContent = '';
    if (!ledger) return;
    const label = document.createElement('p');
    label.textContent = `Creative undo · ${ledger.cells}/${ledger.limit} cells · process-local; unknown cells skipped${ledger.overflow ? ' · cap reached, partial undo only' : ''}`;
    box.append(label);
    const tasks = new Map();
    for (const group of ledger.parts ?? []) {
      const { key, cells, unknown, attempted } = group;
      const count = group.restorable ?? (cells - unknown - attempted);
      const line = document.createElement('div');
      line.textContent = `${key.part} · ${key.task.slice(0, 8)} · ${count}/${cells} restorable, ${unknown} unknown · `;
      line.append(undoButton(key, key.part, count));
      box.append(line);
      if (group.terminal === true) {
        const id = JSON.stringify([key.job, key.task]);
        tasks.set(id, { key, count: group.task_restorable ?? ((tasks.get(id)?.count ?? 0) + count) });
      }
    }
    for (const { key, count } of tasks.values()) {
      const line = document.createElement('div');
      line.textContent = `Task ${key.task.slice(0, 8)} · `;
      line.append(undoButton(key, null, count));
      work.append(line);
      work.hidden = false;
    }
  };
  async function submit(op, text) {
    const held = viewDeck.selectionBlock?.();
    if (held) { $('admission').textContent = `Not sent · ${held}`; return; }
    const candidate = op === 'steer' ? activeTurn : turn();
    const order = ++submitted;
    try {
      await command({ op, turn: candidate, text });
      if (op !== 'steer' && order > admitted) { activeTurn = candidate; admitted = order; }
      if ($('input') && $('input').value === text) $('input').value = '';
    } catch (error) { $('admission').textContent = error.message + ' · no automatic retry'; }
  }
  $('chat-form').addEventListener('submit', event => {
    event.preventDefault(); const text = $('input').value;
    if (text.trim()) void submit($('input-kind').value, text);
  });
  for (const op of ['pause', 'stop', 'resume']) $(op).addEventListener('click', async () => {
    try { await command({ op, turn: activeTurn, ...(op !== 'resume' && $('body').value ? { body: $('body').value } : {}) }); }
    catch (error) { $('admission').textContent = error.message + ' · no automatic retry'; }
  });
  let incomplete = false;
  let sequence = -1, pid;
  const panelKeys = ['memory', 'build-plan', 'spend', 'chat'];
  const showPresence = data => {
    const pill = $('presence-pill');
    if (pill && data && typeof data.face_present === 'boolean') {
      pill.textContent = data.face_present ? 'Face: present' : 'Face: absent';
      pill.setAttribute?.('data-present', String(data.face_present));
    }
  };
  const clear = ({ paint = true, preserveSafety = false } = {}) => {
    renderEpoch++; cancelFrame(); dirty.clear(); pendingRendered.length = 0;
    for (const key of Object.keys(panels)) panels[key].length = 0;
    projection.reset({ paint });
    viewDeck.reset({ preserveSafety });
    if (paint) { for (const key of Object.keys(panels)) show(key); }
    showPresence({ face_present: false });
  };
  const setConn = msg => {
    const el = $('connection');
    if (!el) return;
    el.textContent = msg;
    el.title = msg;
    const state = /Disconnected|Invalid/i.test(msg) ? 'err' : /gap|incomplete/i.test(msg) ? 'warn' : /Connected/i.test(msg) ? 'ok' : 'init';
    el.setAttribute?.('data-conn', state);
  };
  const gap = message => { bridge.lost(); viewDeck.invalidateBodies?.(); incomplete = true; setConn(message); };
  const stream = new window.EventSource('/api/stream');
  stream.addEventListener('open', () => { setConn(incomplete ? 'Connected · history incomplete; no replay' : 'Connected · live events only, no history replay'); });
  stream.addEventListener('error', () => { showUndo(null); gap('Disconnected · history may be incomplete'); });
  stream.addEventListener('snapshot', event => {
    try {
      const envelope = JSON.parse(event.data), snapshot = envelope.data ?? envelope;
      const { panels: _panels, ...summary } = snapshot;
      $('daemon').textContent = JSON.stringify(summary);
      if (pid != null && snapshot.pid != null && pid !== snapshot.pid) { clear(); settingsDeck.invalidate(); sequence = -1; incomplete = true; }
      pid = snapshot.pid ?? pid;
      if (snapshot.sequence < sequence) return;
      showUndo(snapshot);
      const complete = Number.isSafeInteger(snapshot.pid) && snapshot.pid > 0 &&
        Number.isSafeInteger(snapshot.sequence) && snapshot.sequence >= 0 &&
        snapshot.retention?.scope === 'daemon_process' && snapshot.retention.per_panel === 128 &&
        panelKeys.every(key => Array.isArray(snapshot.panels?.[key]) && snapshot.panels[key].length <= 128) &&
        (snapshot.panels['voice.hud'] === undefined ||
          (Array.isArray(snapshot.panels['voice.hud']) && snapshot.panels['voice.hud'].length <= 128));
      if (!complete) {
        gap('Connected · history incomplete; metadata-only snapshot cannot restore panels'); return;
      }
      clear({ paint: false, preserveSafety: true });
      for (const key of panelKeys) for (const entry of snapshot.panels[key]) {
        const data = entry?.data ?? entry;
        ingest(key, key === 'chat' ? (data?.args?.text ?? data?.text ?? data) : data, { render: false, raw: data });
      }
      // Read-only Face presence owned by the daemon; absent on older daemons.
      showPresence(snapshot.presence ?? { face_present: false });
      viewDeck.ingestSnapshot(snapshot.panels);
      for (const key of Object.keys(panels)) show(key);
      projection.flush({ sync: true, force: true });
      viewDeck.flushAll();
      sequence = snapshot.sequence; incomplete = false;
      for (const entry of snapshot.panels.chat) bridge.rendered(entry?.data ?? entry);
      if (snapshot.overview) bridge.health(snapshot.overview);
      setConn('Connected · retained panels recovered (up to 128 each, daemon process only); not durable history');
    } catch { gap('Invalid daemon snapshot · history incomplete'); }
  });
  stream.addEventListener('workspace.health', event => {
    try { if (!incomplete) bridge.health(JSON.parse(event.data)); } catch { gap('Invalid workspace health'); }
  });
  stream.addEventListener('stream.gap', () => {
    gap('Stream gap · displayed history incomplete; no replay available');
  });
  function receive(type, event) {
    try {
      const envelope = JSON.parse(event.data), data = envelope.data ?? envelope;
      type = envelope.type ?? type;
      if (type === 'stream.gap') gap('Stream gap · displayed history incomplete; waiting for retained snapshot');
      if (envelope.sequence != null) {
        if (!Number.isSafeInteger(envelope.sequence) || envelope.sequence < 0) throw Error('Invalid sequence');
        if (envelope.sequence <= sequence) return;
        if (sequence >= 0 && envelope.sequence > sequence + 1) gap('Stream gap · history incomplete; waiting for retained snapshot');
        sequence = envelope.sequence;
      }
      if (type === 'creative.undo') { showUndo(data); return; }
      if (type === 'fabric.disconnected' || (type === 'fabric.event' && data?.params?.body === undoBody &&
          (['body.gone', 'body.vanished'].includes(data.method) ||
           (data.method === 'body.appeared' && data.params.data?.capabilities?.creative !== true)))) showUndo(null);
      const evSummary = compactEvent(type, data);
      ingest('events', evSummary, { raw: { type, data } });
      if (['memory', 'build-plan', 'spend'].includes(type)) ingest(type, data);
      viewDeck.ingestEvent(type, data, envelope.sequence, evSummary);
      if (type === 'presence.changed') showPresence(data);
      if (type === 'fabric.disconnected') bridge.lost();
      if (type === 'chat') {
        bridge.admitted({ accepted: data?.role === 'user', id: data?.id, text: data?.text });
        ingest('chat', data?.text ?? data, { delivery: data?.role === 'user' && typeof data.id === 'string'
          ? { role: data.role, id: data.id, text: data.text } : null });
      }
      // Only explicit speech actions are chat. LLM requests and build reports
      // are not replies and never trigger JS orchestration or fabricated receipts.
      if (type === 'action' && ['face.say', 'speech.speak_chunk'].includes(data.capability)) {
        const text = data.args?.text;
        if (typeof text === 'string') ingest('chat', text);
      }
    } catch { gap('Invalid daemon event · history incomplete'); }
  }
  for (const type of ['event', 'message', 'memory', 'build-plan', 'spend', 'chat', 'action', 'voice.hud', 'presence.changed', 'fabric.event', 'fabric.receipt', 'fabric.disconnected', 'creative.undo'])
    stream.addEventListener(type, event => receive(type, event));
  for (const key of Object.keys(panels)) show(key);
  window.addEventListener('pagehide', () => {
    renderEpoch++; cancelFrame(); dirty.clear(); pendingRendered.length = 0;
    projection.cancel?.(); stream.close();
  });
  return { stream, panels, projection,
    get pendingDeliveryCount() { return pendingRendered.filter(Boolean).length; } };
}

export function daemonHTML() {
  const safeKb = JSON.stringify(CURATED_KB).replaceAll('<', '\\u003c');
  const safePalette = JSON.stringify(BUILD_PALETTE).replaceAll('<', '\\u003c');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>CraftMax Flightdeck</title><style>${deckStyles}</style>
<div class="craftmax-deck" data-layout="cockpit">
<header class="topbar">
<strong class="brand">CraftMax <span>Cockpit</span></strong>
<div class="control-group" role="group" aria-label="Execution controls"><button type="button" id="pause">Pause</button><button type="button" id="stop">Stop</button><button type="button" id="resume">Resume</button></div>
<div id="roster-chips" aria-label="Helper bodies"></div>
<div class="status-cluster">
<span id="presence-pill" class="pill status-dot" title="Read-only Face presence from the daemon" data-present="false">Face: absent</span>
<span id="connection" class="badge status-dot" data-conn="init" title="Connecting to resident Coglet daemon…">Connecting to resident Coglet daemon…</span>
<span id="spend-total" class="pill" title="no priced cost receipt (token counts are not dollars)">Spend $ unknown</span>
</div>
</header>
<div id="workspace">
<section id="conversation" aria-label="Conversation">
<div class="filter-strip"><span class="pane-title">Conversation</span><div class="seg-group" role="group" aria-label="Feed filters"><button type="button" id="filter-ops" aria-pressed="true">Ops</button><button type="button" id="filter-tools" aria-pressed="true">Tools</button><button type="button" id="filter-thoughts" aria-pressed="true">Thoughts</button><button type="button" id="filter-hud" aria-pressed="false">HUD</button></div></div>
<div class="control-note"><span id="stop-target">Stop target: unverified · enter a helper body ID</span><span>Pause/Stop cancel work. Resume permits new commands, not cancelled work.</span><span id="selection-status" role="status" aria-live="polite" hidden></span></div>
<div id="vitals"><span id="helper-pill">No helper telemetry</span><input id="body" list="body-list" placeholder="body id…" aria-label="Helper body"><datalist id="body-list"></datalist></div>
<div id="safety-notice" role="status" aria-live="polite" hidden></div>
<div id="chat-feed" role="log" aria-label="Conversation and receipts"></div>
<div class="composer">
<form id="chat-form"><select id="input-kind" aria-label="Command mode"><option value="chat">Chat</option><option value="steer">Steer</option></select><input id="input" maxlength="4096" placeholder="Ask, instruct, or steer… (Enter to send)" aria-label="Message" required><button class="primary">Send</button></form>
<div class="composer-meta"><span id="admission"></span><span>Read-only telemetry · Acceptance is not completion · Unknown costs remain unknown</span></div>
</div>
</section>
<div id="splitter" role="separator" aria-label="Resize workspace panes"></div>
<section id="instrument-rack" aria-label="Telemetry & Build">
<div id="undo-tasks" hidden></div><div id="current-work"><div id="mission-card" data-idle="true" data-state="idle"><div class="work-head"><span><span class="work-kicker">Mission</span> <span id="mission-intent">Idle · awaiting mission</span></span><span class="row"><span id="mission-phase" class="badge">idle</span><span id="mission-step-label"></span></span></div><progress id="mission-progress" max="1" value="0"></progress><p id="mission-thought" class="muted"></p></div></div>
<div id="rack-tabs" role="tablist" aria-label="Telemetry views">
<button type="button" role="tab" id="tab-build" aria-selected="true" aria-controls="panel-build">Build <span id="badge-build" class="rack-badge"></span></button>
<button type="button" role="tab" id="tab-memory" aria-selected="false" aria-controls="panel-memory" tabindex="-1">Memory <span id="badge-memory" class="rack-badge"></span></button>
<button type="button" role="tab" id="tab-events" aria-selected="false" aria-controls="panel-events" tabindex="-1">Events <span id="badge-events" class="rack-badge"></span></button>
<button type="button" role="tab" id="tab-kb" class="tab-utility" aria-selected="false" aria-controls="panel-kb" tabindex="-1">KB</button>
<button type="button" role="tab" id="tab-diagnostics" aria-selected="false" aria-controls="panel-diagnostics" tabindex="-1">Diagnostics</button>
<button type="button" role="tab" id="tab-settings" aria-selected="false" aria-controls="panel-settings" tabindex="-1">Models</button>
</div>
<div id="rack-content">
<div id="panel-build" class="instrument-body" role="tabpanel" aria-labelledby="tab-build">
<div class="panel-head"><h2>Build projection</h2><div class="seg-group" role="group" aria-label="Map view"><button type="button" id="map-3d" aria-pressed="true">3D</button><button type="button" id="map-top" aria-pressed="false">Top</button></div></div>
<p id="build-summary" class="muted"></p>
<p id="placement-evidence" class="muted">Confirmed placements: unknown · no adapter evidence</p>
<div class="build-canvases">
<div class="subpane" id="map-3d-pane"><div class="subpane-bar"><h3>3D Preview</h3><div class="row"><span class="muted">Drag · scroll zoom</span><button type="button" id="build-reset">Reset</button></div></div><canvas id="build-canvas" width="900" height="500" aria-label="Planned voxel preview"></canvas></div>
<div class="subpane" id="map-top-pane" hidden><div class="subpane-bar"><h3>Floorplan</h3><div class="row"><span id="floor-y-label" class="muted"></span><div class="seg-group"><button type="button" id="floor-down">Y-</button><button type="button" id="floor-up">Y+</button><button type="button" id="floor-auto">Auto</button></div></div></div><canvas id="build-floor" width="360" height="240" aria-label="2D Y-layer floorplan"></canvas></div>
</div>
<div id="material-list" class="chips"></div><div id="creative-undo" hidden></div>
</div>
<div id="panel-memory" class="instrument-body panel-fixed" role="tabpanel" aria-labelledby="tab-memory" hidden>
<div class="panel-head"><h2>Retained Memory</h2><div class="row"><span id="memory-window" class="muted"></span><button type="button" id="memory-reset">Reset</button></div></div>
<canvas id="memory-canvas" width="900" height="96" aria-label="Retained memory timeline"></canvas>
<div id="memory-feed" class="feed-list"></div>
</div>
<div id="panel-events" class="instrument-body panel-fixed" role="tabpanel" aria-labelledby="tab-events" hidden>
<div class="panel-head"><h2>Daemon Events</h2><div class="seg-group" role="group" aria-label="Event filters"><button type="button" id="bus-all" aria-pressed="true">All</button><button type="button" id="bus-actions">Actions</button><button type="button" id="bus-plans">Plans</button><button type="button" id="bus-errors">Errors</button><button type="button" id="bus-state">State</button></div></div>
<div id="event-feed" class="feed-list"></div>
</div>
<div id="panel-kb" class="instrument-body panel-fixed" role="tabpanel" aria-labelledby="tab-kb" hidden>
<div class="panel-head"><h2>Minecraft KB</h2><div id="kb-cats" class="seg-group" role="group" aria-label="KB categories"><button type="button" id="kb-cat-all" aria-pressed="true">All</button><button type="button" id="kb-cat-palette" aria-pressed="false">Palettes</button><button type="button" id="kb-cat-mechanic" aria-pressed="false">Mechanics</button><button type="button" id="kb-cat-recipe" aria-pressed="false">Recipes</button><button type="button" id="kb-cat-block" aria-pressed="false">Blocks</button></div></div>
<input id="kb-filter" placeholder="Filter palettes, mechanics, recipes, blocks…" aria-label="Filter KB">
<div id="kb-list" class="kb-grid"></div>
</div>
<div id="panel-settings" class="instrument-body" role="tabpanel" aria-labelledby="tab-settings" hidden>
<div class="settings-shell">
<div class="panel-head"><h2>Models</h2><div id="settings-providers" class="chips" aria-label="Provider availability"></div></div>
<form id="settings-form">
<div class="setting-row"><div class="setting-meta"><label for="setting-planner-model-preset">Planner</label><span id="setting-planner-model-badge" class="state-tag"></span></div><div class="setting-control"><select id="setting-planner-model-preset" aria-label="Planner model preset" disabled></select><input id="setting-planner-model" aria-label="Planner model override" placeholder="Enter model ID…" hidden disabled></div></div>
<div class="setting-row"><div class="setting-meta"><label for="setting-realtime-stt-model-preset">Realtime STT</label><span id="setting-realtime-stt-model-badge" class="state-tag"></span></div><div class="setting-control"><select id="setting-realtime-stt-model-preset" aria-label="Realtime speech model preset" disabled></select></div></div>
<div class="setting-row"><div class="setting-meta"><label for="setting-wav-stt-model-preset">Recorded STT</label><span id="setting-wav-stt-model-badge" class="state-tag"></span></div><div class="setting-control"><select id="setting-wav-stt-model-preset" aria-label="Recorded speech model preset" disabled></select></div></div>
<div class="settings-foot"><div class="row"><button id="settings-save" type="submit" class="primary" disabled>Save</button><button id="settings-reset" type="button" disabled>Reset defaults</button></div><p id="settings-status" class="muted" role="status" aria-live="polite">Select Models to load settings</p></div>
</form>
</div>
</div>
<div id="panel-diagnostics" class="instrument-body" role="tabpanel" aria-labelledby="tab-diagnostics" hidden>
<div class="panel-head"><h2>Diagnostics</h2><div class="row"><span class="muted">Pause/Stop cancel work; Resume admits new commands.</span><button type="button" id="load-diagnostics">Load Overview &amp; Trace</button></div></div>
<div class="diag-grid">
<details class="diag-card" open><summary>Spend &amp; Daemon Metadata</summary><pre id="spend"></pre><pre id="daemon"></pre></details>
<details class="diag-card" open><summary>Raw Build Plan &amp; Chat</summary><pre id="build-plan"></pre><pre id="chat"></pre></details>
<details class="diag-card" open><summary>Raw Memory &amp; Events</summary><pre id="memory-detail"></pre><pre id="memory"></pre><pre id="events"></pre></details>
<details class="diag-card" open><summary>Trace Summary</summary><pre id="trace-summary"></pre></details>
</div>
</div>
</div>
</section>
</div>
</div>
<script>(${mountDaemonDeck.toString()})({window,document,fetch,telemetry:(${mountTelemetry.toString()}),views:(${mountViews.toString()}),settings:(${mountSettings.toString()}),kb:(${mountKb.toString()}),kbData:${safeKb},palette:${safePalette},workspace:(${createWorkspaceBridge.toString()})});</script></html>`;
}
