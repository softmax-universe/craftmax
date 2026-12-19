import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { randomBytes } from 'node:crypto';
import { StringDecoder } from 'node:string_decoder';
import { mountTelemetry } from './ui/telemetry.mjs';
import { mountSettings } from './ui/settings.mjs';
import { mountViews } from './ui/views.mjs';
import { BUILD_PALETTE, CURATED_KB, mountKb } from './ui/kb.mjs';
import { deckStyles } from './ui/styles.mjs';
import { createWorkspaceBridge } from '../macos-app/workspace-bridge.mjs';

// Same-origin HTTP facade with opt-in Softmax speech presentation. No policy reducer, receipt writer,
// planner, model port or scheduler belongs on the server side of Flightdeck.
export function daemonHandler(client, { origin, html }) {
  // Ephemeral presentation correlation only; never a task queue or replay ledger.
  const turns = new Map();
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
    if (req.method === 'GET' && path === '/api/stream' && url.searchParams.has('turn_id')) {
      const id = url.searchParams.get('turn_id');
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(id) || url.searchParams.size !== 1 || turns.has(id)) {
        res.writeHead(400); res.end(); return;
      }
      if (turns.size >= 16) { res.writeHead(503); res.end(); return; }
      const turn = { correlation: randomBytes(16).toString('hex'), submitted: false };
      turns.set(id, turn);
      const abort = new AbortController();
      const cleanup = () => { abort.abort(); if (turns.get(id) === turn) turns.delete(id); };
      res.once('close', cleanup);
      const timer = setTimeout(() => { res.destroy(); cleanup(); }, 60000);
      try {
        const upstream = await client.request('/api/stream', { signal: abort.signal });
        if (upstream.statusCode !== 200) { upstream.destroy(); res.writeHead(502); res.end(); return; }
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }); res.flushHeaders();
        const decoder = new StringDecoder('utf8');
        let pending = '', speech, chunk = 0, total = 0;
        const emit = event => {
          const line = `data: ${JSON.stringify({ ...event, turn_id: id })}\n\n`;
          total += Buffer.byteLength(line);
          if (total > 512 * 1024 || !res.write(line)) throw Error('Companion output limit');
        };
        for await (const bytes of upstream) {
          pending += decoder.write(bytes);
          if (Buffer.byteLength(pending) > 1048576) throw Error('Oversized daemon event');
          let newline;
          while ((newline = pending.indexOf('\n')) >= 0) {
            const line = pending.slice(0, newline); pending = pending.slice(newline + 1);
            if (!line.startsWith('data:')) continue;
            const frame = JSON.parse(line.slice(5));
            // Only live committed speech for this connection's admitted turn.
            const action = frame.data;
            if (!turn.submitted || !['action', 'build-plan'].includes(frame.type) || action?.correlation_id !== turn.correlation) continue;
            if (action.capability === 'face.say') {
              const text = action.args?.text;
              if (typeof text !== 'string' || !text || Buffer.byteLength(text) > 4096 || chunk >= 63) throw Error('Invalid speech');
              if (speech) emit({ type: 'speech_reply', text: speech, chunk: chunk++, final_chunk: false });
              speech = text;
            } else if (action.capability === 'face.mood') {
              const { name, intensity, duration_ms } = action.args ?? {};
              if (['neutral','listening','thinking','speaking','happy','concerned'].includes(name) && Number.isInteger(intensity) && intensity >= 0 && intensity <= 1000 && Number.isInteger(duration_ms) && duration_ms >= 0 && duration_ms <= 60000)
                emit({ type: 'face_mood', name, intensity, duration_ms });
            } else if (action.capability === 'product.report' && ['done','answered','needs_help','uncertain','cancelled','failed'].includes(action.args?.status)) {
              if (!speech) throw Error('No speech reply');
              emit({ type: 'speech_reply', text: speech, chunk, final_chunk: true });
              res.end(); return;
            }
          }
        }
        throw Error('Daemon stream ended');
      } catch {
        if (!res.headersSent) { res.writeHead(502); res.end(); }
        else res.destroy();
      } finally { clearTimeout(timer); cleanup(); }
      return;
    }
    if (!((req.method === 'GET' && ['/health', '/api/stream', '/api/overview', '/api/trace', '/api/settings'].includes(path)) ||
          (req.method === 'POST' && ['/api/settings', '/api/command', '/api/helper', '/api/voice/hud', '/api/voice/stt', '/api/voice/pcm', '/api/chat', '/api/habit'].includes(path)))) {
      res.writeHead(404); res.end(); return;
    }
    const abort = new AbortController();
    const cancel = () => abort.abort();
    res.once('close', cancel);
    try {
      let body;
      const headers = {};
      for (const name of ['content-type', 'x-craftmax-voice-turn', 'x-craftmax-ptt-press', 'x-craftmax-ptt-release']) {
        if (typeof req.headers[name] === 'string') headers[name] = req.headers[name];
      }
      if (req.method === 'POST') {
        const media = req.headers['content-type']?.split(';')[0].trim().toLowerCase();
        const expected = path === '/api/voice/stt' ? 'audio/wav' : path === '/api/voice/pcm' ? 'application/x-ndjson' : 'application/json';
        if (media !== expected) {
          res.writeHead(415); res.end(); return;
        }
        if (path === '/api/voice/pcm') {
          let size = 0;
          const cap = new Transform({
            transform(chunk, _enc, cb) {
              size += chunk.length;
              if (size > 24_000_000) {
                const err = Error('Voice stream too large');
                err.status = 413;
                cb(err);
                return;
              }
              cb(null, chunk);
            },
          });
          req.on('error', err => cap.destroy(err));
          body = req.pipe(cap);
        } else {
          const chunks = []; let size = 0;
          for await (const chunk of req) {
            size += chunk.length;
            if (size > (path === '/api/settings' ? 8192 : path === '/api/voice/stt' ? 24_000_000 : 32768)) { res.writeHead(413); res.end(); return; }
            chunks.push(chunk);
          }
          body = Buffer.concat(chunks);
        }
        if (path === '/api/chat') {
          let chat;
          try { chat = JSON.parse(body); } catch { res.writeHead(400); res.end(); return; }
          if (chat && Object.hasOwn(chat, 'turn_id')) {
            const turn = turns.get(chat.turn_id);
            if (!turn || turn.submitted || !['text','voice'].includes(chat.source) || typeof chat.text !== 'string' || !chat.text.trim() || Buffer.byteLength(chat.text) > 4096 || Object.keys(chat).some(k => !['text','turn_id','source'].includes(k))) {
              res.writeHead(400); res.end(); return;
            }
            turn.submitted = true; // no retry even if the upstream outcome is unknown
            body = Buffer.from(JSON.stringify({ text: chat.text, correlation_id: turn.correlation, steering: false, source: chat.source }));
          }
        }
      }
      // Never forward browser Origin/Host, cookies, credentials or Last-Event-ID.
      // Each SSE connection is a fresh daemon subscription, not a replay request.
      const upstream = await client.request(path, { method: req.method, headers, body, signal: abort.signal });
      res.writeHead(upstream.statusCode, { 'content-type': upstream.headers['content-type'] ?? 'application/json',
        'cache-control': 'no-store', ...(path === '/api/stream' || path === '/api/voice/pcm' ? { 'x-accel-buffering': 'no' } : {}) });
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
export function mountDaemonDeck({ window, document, fetch, mountVoice, telemetry = mountTelemetry, views = mountViews, settings = mountSettings, kb = mountKb, kbData = [], palette = {}, workspace = createWorkspaceBridge }) {
  const bridge = workspace(window);
  const $ = id => document.getElementById(id);
  const panels = { memory: [], 'build-plan': [], spend: [], chat: [], events: [] };
  const dirty = new Set();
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
    for (const data of pendingRendered.splice(0)) bridge.rendered(data);
  };
  const ingest = (key, value, { render = true, raw = value } = {}) => {
    panels[key].push(formatLine(key, value));
    if (panels[key].length > 128) panels[key].shift();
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
  const voice = mountVoice({ window, display: text => { $('voice-status').textContent = text; },
    onTranscript: text => submit('voice', text),
    onCapture: async () => {
      try { await command({ op: 'voice_capture', turn: activeTurn }); }
      catch (error) { $('admission').textContent = error.message + ' · no automatic retry'; }
    } });
  $('ptt').addEventListener('pointerdown', event => {
    $('ptt').setPointerCapture(event.pointerId);
    voice.start();
  });
  $('ptt').addEventListener('pointerup', () => voice.stop());
  $('ptt').addEventListener('lostpointercapture', () => voice.stop());
  $('ptt').addEventListener('pointercancel', () => voice.cancel());
  $('duplex').addEventListener('click', () => voice.start(true));
  $('voice-off').addEventListener('click', () => voice.cancel());
  let incomplete = false;
  let sequence = -1, pid;
  const panelKeys = ['memory', 'build-plan', 'spend', 'chat'];
  const showHud = data => {
    if (data?.scope === 'daemon_ui' && typeof data.text === 'string')
      $('voice-subtitle').textContent = data.text;
  };
  const clear = ({ paint = true } = {}) => {
    renderEpoch++; cancelFrame(); dirty.clear(); pendingRendered.length = 0;
    for (const key of Object.keys(panels)) panels[key].length = 0;
    projection.reset({ paint });
    viewDeck.reset();
    if (paint) { for (const key of Object.keys(panels)) show(key); }
    $('voice-subtitle').textContent = '';
  };
  const setConn = msg => {
    const el = $('connection');
    if (!el) return;
    el.textContent = msg;
    el.title = msg;
  };
  const gap = message => { bridge.lost(); incomplete = true; setConn(message); };
  const stream = new window.EventSource('/api/stream');
  stream.addEventListener('open', () => { setConn(incomplete ? 'Connected · history incomplete; no replay' : 'Connected · live events only, no history replay'); });
  stream.addEventListener('error', () => { bridge.lost(); showUndo(null); incomplete = true; setConn('Disconnected · history may be incomplete'); });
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
      clear({ paint: false });
      for (const key of panelKeys) for (const entry of snapshot.panels[key]) {
        const data = entry?.data ?? entry;
        ingest(key, key === 'chat' ? (data?.args?.text ?? data?.text ?? data) : data, { render: false, raw: data });
      }
      // Optional on older daemons. Restore presentation only, never speech or admission.
      for (const entry of snapshot.panels['voice.hud'] ?? []) showHud(entry?.data ?? entry);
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
    bridge.lost(); incomplete = true;
    setConn('Stream gap · displayed history incomplete; no replay available');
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
      if (type === 'voice.hud') showHud(data);
      if (type === 'fabric.disconnected') bridge.lost();
      if (type === 'chat') {
        bridge.admitted({ accepted: data?.role === 'user', id: data?.id, text: data?.text });
        pendingRendered.push(data);
        ingest('chat', data?.text ?? data);
      }
      // Only explicit speech actions are chat. LLM requests and build reports
      // are not replies and never trigger JS orchestration or fabricated receipts.
      if (type === 'action' && ['face.say', 'speech.speak_chunk'].includes(data.capability)) {
        const text = data.args?.text;
        if (typeof text === 'string') { ingest('chat', text); voice.reply({ text }); }
      }
    } catch { gap('Invalid daemon event · history incomplete'); }
  }
  for (const type of ['event', 'message', 'memory', 'build-plan', 'spend', 'chat', 'action', 'voice.hud', 'fabric.event', 'fabric.receipt', 'fabric.disconnected', 'creative.undo'])
    stream.addEventListener(type, event => receive(type, event));
  for (const key of Object.keys(panels)) show(key);
  window.addEventListener('pagehide', () => { renderEpoch++; cancelFrame(); projection.cancel?.(); stream.close(); voice.cancel(); });
  return { stream, panels, projection };
}

export function daemonHTML(mountVoice) {
  const safeKb = JSON.stringify(CURATED_KB).replaceAll('<', '\\u003c');
  const safePalette = JSON.stringify(BUILD_PALETTE).replaceAll('<', '\\u003c');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>CraftMax Flightdeck</title><style>${deckStyles}</style>
<div class="craftmax-deck">
<header class="topbar">
<button type="button" id="pause">Pause</button><button type="button" id="stop">Stop</button><button type="button" id="resume">Resume</button>
<div id="roster-chips" aria-label="Helper bodies"></div>
<span id="connection" class="badge" title="Connecting to resident Coglet daemon…">Connecting to resident Coglet daemon…</span>
<span id="spend-total" class="pill" title="no priced cost receipt (token counts are not dollars)">Spend $ unknown</span>
</header>
<div id="workspace">
<section id="conversation" aria-label="Conversation">
<div class="filter-strip"><span><strong>Conversation</strong></span><div class="row"><button type="button" id="filter-ops" aria-pressed="true">Ops</button><button type="button" id="filter-tools" aria-pressed="true">Tools</button><button type="button" id="filter-thoughts" aria-pressed="true">Thoughts</button><button type="button" id="filter-hud" aria-pressed="false">HUD</button></div></div>
<div id="vitals"><span id="helper-pill">No helper telemetry</span><input id="body" list="body-list" placeholder="helper body id" aria-label="Helper body"><datalist id="body-list"></datalist></div>
<div id="chat-feed"></div>
<div class="composer">
<form id="chat-form"><select id="input-kind" aria-label="Command mode"><option value="chat">Chat</option><option value="steer">Steer</option></select><input id="input" maxlength="4096" placeholder="Ask, instruct, or steer… (Enter to send)" aria-label="Message" required><button class="primary">Send</button></form>
<div class="voice-bar"><button type="button" id="ptt">Hold to talk</button><button type="button" id="duplex">Continuous voice</button><button type="button" id="voice-off">Voice off</button><span id="voice-subtitle" role="status"></span></div>
<div class="composer-meta"><span id="admission"></span><span id="voice-status">Voice off · browser speech recognition</span><span>Read-only telemetry · Acceptance is not completion · Unknown costs remain unknown</span></div>
</div>
</section>
<div id="splitter" role="separator" aria-label="Resize workspace panes"></div>
<section id="instrument-rack" aria-label="Telemetry & Build">
<div id="undo-tasks" hidden></div><div id="current-work"><div id="mission-card" data-idle="true"><div class="work-head"><span><strong>Working On:</strong> <span id="mission-intent">Idle · awaiting mission</span></span><span class="row"><span id="mission-phase" class="badge">idle</span><span id="mission-step-label"></span></span></div><progress id="mission-progress" max="1" value="0"></progress><p id="mission-thought" class="muted"></p></div></div>
<div id="rack-tabs" role="tablist" aria-label="Telemetry views">
<button type="button" role="tab" id="tab-build" aria-selected="true" aria-controls="panel-build">Build <span id="badge-build" class="rack-badge"></span></button>
<button type="button" role="tab" id="tab-memory" aria-selected="false" aria-controls="panel-memory" tabindex="-1">Memory <span id="badge-memory" class="rack-badge"></span></button>
<button type="button" role="tab" id="tab-events" aria-selected="false" aria-controls="panel-events" tabindex="-1">Events <span id="badge-events" class="rack-badge"></span></button>
<button type="button" role="tab" id="tab-kb" aria-selected="false" aria-controls="panel-kb" tabindex="-1">Minecraft KB</button>
<button type="button" role="tab" id="tab-diagnostics" aria-selected="false" aria-controls="panel-diagnostics" tabindex="-1">Diagnostics</button>
<button type="button" role="tab" id="tab-settings" aria-selected="false" aria-controls="panel-settings" tabindex="-1">Model Settings</button>
</div>
<div id="rack-content">
<div id="panel-build" class="instrument-body" role="tabpanel" aria-labelledby="tab-build">
<div class="card">
<div class="row" style="justify-content:space-between"><h2>Build Plan · 3D &amp; Floorplan</h2><span id="build-summary" class="muted"></span></div>
<div class="build-canvases"><div><canvas id="build-canvas" width="900" height="500" aria-label="Planned voxel preview"></canvas><div class="row" style="margin-top:6px"><button type="button" id="build-reset">Reset view</button><span class="muted">Drag to rotate · wheel zoom</span></div></div><div><canvas id="build-floor" width="360" height="240" aria-label="2D Y-layer floorplan"></canvas><div class="row" style="margin-top:6px"><button type="button" id="floor-down">Y-</button><button type="button" id="floor-up">Y+</button><button type="button" id="floor-auto">Auto Y</button><span id="floor-y-label" class="muted"></span></div></div></div>
<div id="material-list" class="chips"></div><div id="creative-undo" hidden></div>
</div>
</div>
<div id="panel-memory" class="instrument-body" role="tabpanel" aria-labelledby="tab-memory" hidden>
<div class="card">
<div class="row" style="justify-content:space-between"><h2>Retained Memory</h2><div class="row"><span id="memory-window" class="muted"></span><button type="button" id="memory-reset">Reset timeline</button></div></div>
<canvas id="memory-canvas" width="900" height="96" aria-label="Retained memory timeline"></canvas>
<div id="memory-feed" class="feed-list"></div>
</div>
</div>
<div id="panel-events" class="instrument-body" role="tabpanel" aria-labelledby="tab-events" hidden>
<div class="card">
<div class="row" style="justify-content:space-between"><h2>Daemon Event Bus</h2><div class="row"><button type="button" id="bus-all" aria-pressed="true">All</button><button type="button" id="bus-actions">Actions</button><button type="button" id="bus-plans">Plans</button><button type="button" id="bus-errors">Errors</button><button type="button" id="bus-state">State</button></div></div>
<div id="event-feed" class="feed-list"></div>
</div>
</div>
<div id="panel-kb" class="instrument-body" role="tabpanel" aria-labelledby="tab-kb" hidden>
<div class="card">
<h2>Minecraft KB Reference (read-only)</h2>
<input id="kb-filter" placeholder="Filter palettes, mechanics, recipes, blocks…" aria-label="Filter KB">
<div id="kb-list" class="kb-grid"></div>
</div>
</div>
<div id="panel-settings" class="instrument-body" role="tabpanel" aria-labelledby="tab-settings" hidden>
<div class="card"><h2>Model Settings</h2><p class="muted">Configure resident daemon models. Empty values use defaults. Provider availability is read-only.</p>
<div id="settings-providers" class="chips" aria-label="Provider availability"></div>
<form id="settings-form">
<div class="setting-row"><label for="setting-planner-model">Planner model</label><span id="setting-planner-model-badge" class="muted"></span><select id="setting-planner-model-preset" aria-label="Planner model preset" disabled></select><input id="setting-planner-model" aria-label="Planner model override" placeholder="Use default" disabled></div>
<div class="setting-row"><label for="setting-realtime-stt-model">Realtime speech model</label><span id="setting-realtime-stt-model-badge" class="muted"></span><select id="setting-realtime-stt-model-preset" aria-label="Realtime speech model preset" disabled></select><input id="setting-realtime-stt-model" aria-label="Realtime speech model override" placeholder="Use default" disabled></div>
<div class="setting-row"><label for="setting-wav-stt-model">Recorded speech model</label><span id="setting-wav-stt-model-badge" class="muted"></span><select id="setting-wav-stt-model-preset" aria-label="Recorded speech model preset" disabled></select><input id="setting-wav-stt-model" aria-label="Recorded speech model override" placeholder="Use default" disabled></div>
<div class="row"><button id="settings-save" type="submit" class="primary" disabled>Save</button><button id="settings-reset" type="button" disabled>Reset to defaults</button></div>
</form><p id="settings-status" role="status" aria-live="polite">Select this tab to load settings</p></div>
</div>
<div id="panel-diagnostics" class="instrument-body" role="tabpanel" aria-labelledby="tab-diagnostics" hidden>
<div class="card">
<div class="row" style="justify-content:space-between"><h2>Diagnostics &amp; Raw Logs</h2><button type="button" id="load-diagnostics">Load Overview &amp; Trace</button></div>
<p class="muted">Pause/Stop cancel work. Resume permits new commands; it does not resume cancelled work.</p>
<details open><summary>Spend &amp; Daemon Metadata</summary><pre id="spend"></pre><pre id="daemon" style="margin-top:6px"></pre></details>
<details open><summary>Raw Build Plan &amp; Chat</summary><pre id="build-plan"></pre><pre id="chat" style="margin-top:6px"></pre></details>
<details open><summary>Raw Memory &amp; Events</summary><pre id="memory-detail"></pre><pre id="memory" style="margin-top:6px"></pre><pre id="events" style="margin-top:6px"></pre></details>
<details open><summary>Trace Summary</summary><pre id="trace-summary"></pre></details>
</div>
</div>
</div>
</section>
</div>
</div>
<script>(${mountDaemonDeck.toString()})({window,document,fetch,mountVoice:(${mountVoice.toString()}),telemetry:(${mountTelemetry.toString()}),views:(${mountViews.toString()}),settings:(${mountSettings.toString()}),kb:(${mountKb.toString()}),kbData:${safeKb},palette:${safePalette},workspace:(${createWorkspaceBridge.toString()})});</script></html>`;
}
