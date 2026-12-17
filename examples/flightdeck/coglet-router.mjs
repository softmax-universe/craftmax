import { readFileSync } from 'node:fs';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { randomBytes } from 'node:crypto';
import { StringDecoder } from 'node:string_decoder';
import { mountTelemetry } from './ui/telemetry.mjs';
import { mountViews } from './ui/views.mjs';
import { mountCoglets } from './ui/coglets.mjs';
import { deckStyles } from './ui/styles.mjs';

function loadBuildPalette() {
  try {
    const parsed = JSON.parse(readFileSync(new URL('../../minds/core/build-palette.json', import.meta.url), 'utf8'));
    return parsed?.blocks && typeof parsed.blocks === 'object' ? parsed.blocks : {};
  } catch {
    return {};
  }
}

const BUILD_PALETTE = loadBuildPalette();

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
    if (!((req.method === 'GET' && ['/health', '/api/stream', '/api/overview', '/api/trace'].includes(path)) ||
          (req.method === 'POST' && ['/api/command', '/api/helper', '/api/voice/hud', '/api/voice/stt', '/api/voice/pcm', '/api/chat'].includes(path)))) {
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
            if (size > (path === '/api/voice/stt' ? 24_000_000 : 32768)) { res.writeHead(413); res.end(); return; }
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
            turn.submitted = true; // no retry even if the upstream outcome is uncertain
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
        if (!res.destroyed) res.end(status === 413 ? '' : JSON.stringify({ ok: false, error: 'Daemon unavailable; command outcome is uncertain. Never replay automatically.' }));
      } else if (!res.destroyed) {
        res.destroy();
      }
    } finally { res.off('close', cancel); }
  };
}

// Serialized into the daemon-only page. Every panel changes only on SSE ingress.
export function mountDaemonDeck({ window, document, fetch, mountVoice, telemetry = mountTelemetry, views = mountViews, coglets = mountCoglets, palette = {} }) {
  const $ = id => document.getElementById(id);
  const panels = { memory: [], 'build-plan': [], spend: [], chat: [], events: [] };
  const dirty = new Set();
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
    const data = await r.json();
    if (!r.ok) throw Error(data?.error ?? `HTTP ${r.status}`);
    return data;
  };
  let cogletDeck, projection;
  let flushingDirty = false;
  const viewDeck = views({
    window, document, scheduleFlush: scheduleViewFlush,
    onInspectBuild: () => cogletDeck?.selectCoglet?.('product'),
  });
  cogletDeck = coglets({
    window, document, queryRoute, scheduleFlush: scheduleViewFlush, palette,
    onOpenMemories: () => viewDeck.selectTab?.('memory'),
  });
  projection = telemetry({
    window, document,
    onVoxels: cells => {
      viewDeck.setVoxels(cells);
      cogletDeck.setVoxels(cells);
    },
    palette,
  });

  const compactEvent = (type, data) => {
    if (type === 'coglet.state') {
      return {
        type: 'coglet.state',
        paused: data?.deck?.paused === true,
        coglets_count: Array.isArray(data?.coglets) ? data.coglets.length : 0,
        errors_count: Array.isArray(data?.deck?.errors) ? data.deck.errors.length : 0,
      };
    }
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
  function flushDirty() {
    if (flushingDirty) return;
    flushingDirty = true;
    try {
      projection?.flush({ sync: true });
      for (const key of dirty) show(key);
      dirty.clear();
      viewDeck.flushAll();
      cogletDeck.flushAll();
    } finally {
      flushingDirty = false;
    }
  }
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
  const isHex32 = s => typeof s === 'string' && /^[0-9a-f]{32}$/.test(s);
  let activeTurn = turn();
  let daemonActiveTurn = null;
  let submitted = 0, admitted = 0;

  const syncDaemonTurn = (pipState, reportData) => {
    if (pipState && typeof pipState === 'object') {
      daemonActiveTurn = pipState.busy === true && isHex32(pipState.active_correlation) ? pipState.active_correlation : null;
    }
    if (reportData?.capability === 'product.report') {
      const st = reportData.args?.status;
      const m = reportData.args?.mission ?? reportData.correlation_id;
      if (['planning', 'working', 'steering'].includes(st) && isHex32(m)) daemonActiveTurn = m;
      else if (st && !['planning', 'working', 'steering'].includes(st)) daemonActiveTurn = null;
    }
  };

  async function command(value) {
    const response = await fetch('/api/command', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(value) });
    const result = await response.json();
    if (!response.ok || !result.ok) throw Error(result.error ?? 'Command refused');
    $('admission').textContent = 'Daemon accepted command · not evidence of completion';
    return result;
  }
  async function submit(op, text) {
    const resolvedOp = (op === 'chat' && daemonActiveTurn) ? 'steer' : op;
    const candidate = resolvedOp === 'steer' ? (daemonActiveTurn ?? activeTurn) : turn();
    const order = ++submitted;
    try {
      await command({ op: resolvedOp, turn: candidate, text });
      if (resolvedOp !== 'steer' && order > admitted) { activeTurn = candidate; admitted = order; }
      if ($('input') && $('input').value === text) $('input').value = '';
    } catch (error) {
      const cleanErr = String(error?.message ?? error).replace(/\bunknown\b/gi, 'uncertain');
      $('admission').textContent = cleanErr + ' · no automatic retry';
      viewDeck.recordClientError?.('command', 'Command refused', cleanErr);
      scheduleFlush(flushDirty);
    }
  }
  $('chat-form').addEventListener('submit', event => {
    event.preventDefault(); const text = $('input').value;
    if (text.trim()) void submit($('input-kind')?.value || 'chat', text);
  });
  for (const op of ['pause', 'stop', 'resume']) $(op).addEventListener('click', async () => {
    try {
      await command({ op, turn: daemonActiveTurn ?? activeTurn, ...(op !== 'resume' && $('body').value ? { body: $('body').value } : {}) });
      if (op !== 'resume') daemonActiveTurn = null;
    } catch (error) {
      const cleanErr = String(error?.message ?? error).replace(/\bunknown\b/gi, 'uncertain');
      $('admission').textContent = cleanErr + ' · no automatic retry';
    }
  });
  const voice = mountVoice({ window, display: text => { $('voice-status').textContent = text; },
    onTranscript: text => submit('voice', text) });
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
  const clear = ({ paint = true } = {}) => {
    renderEpoch++; cancelFrame(); dirty.clear();
    daemonActiveTurn = null;
    for (const key of Object.keys(panels)) panels[key].length = 0;
    projection.reset({ paint });
    viewDeck.reset();
    cogletDeck.reset();
    if (paint) { for (const key of Object.keys(panels)) show(key); }
    $('voice-subtitle').textContent = '';
  };
  const setConn = msg => {
    const el = $('connection');
    if (!el) return;
    el.textContent = msg;
    el.title = msg;
    const short = msg.startsWith('Connected')
      ? (msg.includes('incomplete') ? 'Degraded' : 'Live')
      : msg.startsWith('Disconnected') ? 'Offline' : msg.startsWith('Stream gap') ? 'Resyncing' : 'Connecting…';
    el.setAttribute?.('data-short', short);
  };
  const gap = message => { incomplete = true; setConn(message); };
  const stream = new window.EventSource('/api/stream');
  stream.addEventListener('open', () => { setConn(incomplete ? 'Connected · history incomplete; no replay' : 'Connected · live events only, no history replay'); });
  stream.addEventListener('error', () => { incomplete = true; setConn('Disconnected · history may be incomplete'); });
  stream.addEventListener('snapshot', event => {
    try {
      const envelope = JSON.parse(event.data), snapshot = envelope.data ?? envelope;
      const { panels: _panels, coglets: _coglets, deck: _deck, ...summary } = snapshot;
      $('daemon').textContent = JSON.stringify(summary);
      if (pid != null && snapshot.pid != null && pid !== snapshot.pid) { clear(); sequence = -1; incomplete = true; }
      pid = snapshot.pid ?? pid;
      const complete = Number.isSafeInteger(snapshot.pid) && snapshot.pid > 0 &&
        Number.isSafeInteger(snapshot.sequence) && snapshot.sequence >= 0 &&
        snapshot.retention?.scope === 'daemon_process' && snapshot.retention.per_panel === 128 &&
        (snapshot.coglets === undefined || Array.isArray(snapshot.coglets)) &&
        panelKeys.every(key => Array.isArray(snapshot.panels?.[key]) && snapshot.panels[key].length <= 128);
      if (!complete) {
        gap('Connected · history incomplete; metadata-only snapshot cannot restore panels'); return;
      }
      if (snapshot.sequence < sequence) return;
      clear({ paint: false });
      for (const key of panelKeys) for (const entry of snapshot.panels[key]) {
        const data = entry?.data ?? entry;
        ingest(key, key === 'chat' ? (data?.args?.text ?? data?.text ?? data) : data, { render: false, raw: data });
      }
      syncDaemonTurn(snapshot.deck?.pip_state, null);
      viewDeck.ingestSnapshot(snapshot.panels, snapshot.coglets, snapshot.deck);
      cogletDeck.ingestSnapshot(snapshot.panels, snapshot.coglets, snapshot.deck);
      for (const key of Object.keys(panels)) show(key);
      projection.flush({ sync: true, force: true });
      viewDeck.flushAll();
      cogletDeck.flushAll();
      sequence = snapshot.sequence; incomplete = false;
      setConn('Connected · retained panels recovered (up to 128 each, daemon process only); not durable history');
    } catch { gap('Invalid daemon snapshot · history incomplete'); }
  });
  stream.addEventListener('stream.gap', () => {
    incomplete = true;
    viewDeck.ingestEvent('stream.gap', {});
    scheduleFlush(flushDirty);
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
      if (type === 'coglet.state') syncDaemonTurn(data?.deck?.pip_state, null);
      if (type === 'build-plan' || type === 'action') syncDaemonTurn(null, data);
      const evSummary = compactEvent(type, data);
      ingest('events', evSummary, { raw: { type, data } });
      if (['memory', 'build-plan', 'spend'].includes(type)) ingest(type, data);
      viewDeck.ingestEvent(type, data);
      cogletDeck.ingestEvent(type, data);
      if (type === 'voice.hud' && data.scope === 'daemon_ui' && typeof data.text === 'string') {
        $('voice-subtitle').textContent = data.state === 'clear' ? '' : data.text;
      }
      if (type === 'chat') ingest('chat', data?.text ?? data);
      // Only explicit speech actions are chat. Planner turns and build reports
      // are not replies and never trigger JS orchestration or fabricated receipts.
      if (type === 'action' && ['face.say', 'speech.speak_chunk'].includes(data.capability)) {
        const text = data.args?.text;
        if (typeof text === 'string') { ingest('chat', text); voice.reply({ text }); }
      }
      scheduleFlush(flushDirty);
    } catch { gap('Invalid daemon event · history incomplete'); }
  }
  for (const type of ['event', 'message', 'memory', 'build-plan', 'spend', 'chat', 'action', 'voice.hud', 'coglet.state', 'fabric.event', 'fabric.receipt', 'fabric.disconnected'])
    stream.addEventListener(type, event => receive(type, event));
  for (const key of Object.keys(panels)) show(key);
  window.addEventListener('pagehide', () => { renderEpoch++; cancelFrame(); projection.cancel?.(); stream.close(); voice.cancel(); });
  return { stream, panels, projection };
}

export function daemonHTML(mountVoice) {
  const safePalette = JSON.stringify(BUILD_PALETTE).replaceAll('<', '\\u003c');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>CraftMax Flightdeck</title><style>${deckStyles}</style>
<div class="craftmax-deck">
<header class="topbar">
<div class="brand-cluster">
<div class="presence-wrap">
<button type="button" id="presence-chip" data-state="offline" aria-label="Active helper presence"><span class="status-dot"></span><span id="presence-label">Pip</span></button>
<div id="helper-switcher" hidden></div>
</div>
</div>
<nav id="nav-tabs" role="tablist" aria-label="Flightdeck views">
<button type="button" role="tab" id="tab-transcript" aria-selected="true" aria-controls="panel-transcript">Transcript</button>
<button type="button" role="tab" id="tab-intentions" aria-selected="false" aria-controls="panel-intentions" tabindex="-1">Intentions <span id="badge-intentions" class="nav-badge"></span></button>
<button type="button" role="tab" id="tab-memory" aria-selected="false" aria-controls="panel-memory" tabindex="-1">Memories <span id="badge-memory" class="nav-badge"></span></button>
<button type="button" role="tab" id="tab-coglets" aria-selected="false" aria-controls="panel-coglets" tabindex="-1">Coglets</button>
<button type="button" role="tab" id="tab-errors" aria-selected="false" aria-controls="panel-errors" tabindex="-1">Errors <span id="badge-errors" class="nav-badge"></span></button>
</nav>
<div class="control-cluster">
<span id="connection" data-short="Connecting…" title="Connecting to resident Coglet daemon…">Connecting…</span>
<button type="button" id="resume" data-paused="false">Resume</button>
<button type="button" id="stop">Stop</button>
</div>
</header>
<main id="stage">
<section id="panel-transcript" class="stage-view" role="tabpanel" aria-labelledby="tab-transcript">
<div id="pip-state-hud" data-busy="false" data-trouble="none">
<div class="hud-top">
<div class="hud-goal-wrap"><span id="hud-phase" class="phase-pill">idle</span><span id="hud-goal">Ready — hold Option in Minecraft or type below</span></div>
<div class="row"><span id="hud-progress-label">Idle</span><button type="button" id="open-intentions" class="link-chip">Mind &amp; Log →</button></div>
</div>
<div class="hud-track"><div id="hud-bar"></div></div>
<div class="hud-meta"><span id="hud-doing"></span><span id="hud-why"></span><span id="hud-next"></span><span id="hud-trouble"></span></div>
</div>
<div class="transcript-body">
<div id="chat-feed"></div>
<button type="button" id="jump-live" hidden>↓ Live activity</button>
</div>
<div class="composer">
<form id="chat-form"><input id="input" maxlength="4096" placeholder="Message or steer Pip… (or hold Option in Minecraft)" aria-label="Message" required><button class="primary">Send</button></form>
<span id="admission"></span>
</div>
</section>
<section id="panel-intentions" class="stage-view" role="tabpanel" aria-labelledby="tab-intentions" hidden>
<div class="scroll-pane">
<div class="between"><h2>Pip State &amp; Goal Reasoning</h2><span class="muted">Live cognitive state &amp; committed intentions ledger</span></div>
<div id="mind-summary"></div>
<h2>Intentions Log</h2>
<div id="intentions-log" style="display:grid;gap:10px"></div>
</div>
</section>
<section id="panel-memory" class="stage-view" role="tabpanel" aria-labelledby="tab-memory" hidden>
<div class="scroll-pane">
<div class="filter-bar">
<div class="pill-group" aria-label="Memory categories">
<button type="button" id="mem-cat-all" aria-pressed="true">All</button>
<button type="button" id="mem-cat-goals" aria-pressed="false">Goals &amp; Requests</button>
<button type="button" id="mem-cat-world" aria-pressed="false">World &amp; Receipts</button>
<button type="button" id="mem-cat-skills" aria-pressed="false">Learned Skills</button>
<button type="button" id="mem-cat-stream" aria-pressed="false">Surprises &amp; Stream</button>
</div>
<input id="memories-filter" placeholder="Search Pip’s memories…" aria-label="Filter memories">
</div>
<div class="card">
<div class="between"><h3>Memory Timeline</h3><div class="row"><span id="memory-window" class="muted"></span><button type="button" id="memory-reset" class="link-chip">Reset</button></div></div>
<canvas id="memory-canvas" width="900" height="88" aria-label="Retained memory timeline"></canvas>
</div>
<div id="memory-feed" style="display:grid;gap:8px"></div>
</div>
</section>
<section id="panel-coglets" class="stage-view" role="tabpanel" aria-labelledby="tab-coglets" hidden>
<div class="scroll-pane">
<div id="coglet-rail" role="tablist" aria-label="Resident Coglets">
<button type="button" role="tab" class="coglet-tab" id="coglet-tab-product" aria-selected="true" aria-controls="coglet-panel-product"><div class="coglet-tab-top"><span>Product</span><span class="prov-tag" data-active="true">WASI</span></div><span id="coglet-sub-product" class="coglet-sub">0 voxels</span></button>
<button type="button" role="tab" class="coglet-tab" id="coglet-tab-coworld" aria-selected="false" aria-controls="coglet-panel-coworld" tabindex="-1"><div class="coglet-tab-top"><span>Coworld</span><span class="prov-tag">Sensor</span></div><span id="coglet-sub-coworld" class="coglet-sub">Standby</span></button>
<button type="button" role="tab" class="coglet-tab" id="coglet-tab-memory" aria-selected="false" aria-controls="coglet-panel-memory" tabindex="-1"><div class="coglet-tab-top"><span>Memory</span><span class="prov-tag">Store</span></div><span id="coglet-sub-memory" class="coglet-sub">0 records</span></button>
<button type="button" role="tab" class="coglet-tab" id="coglet-tab-face" aria-selected="false" aria-controls="coglet-panel-face" tabindex="-1"><div class="coglet-tab-top"><span>Face</span><span class="prov-tag">Voice</span></div><span id="coglet-sub-face" class="coglet-sub">HUD</span></button>
<button type="button" role="tab" class="coglet-tab" id="coglet-tab-fast" aria-selected="false" aria-controls="coglet-panel-fast" tabindex="-1"><div class="coglet-tab-top"><span>Fast Loop</span><span class="prov-tag">50 ms</span></div><span id="coglet-sub-fast" class="coglet-sub">0/32 queued</span></button>
<button type="button" role="tab" class="coglet-tab" id="coglet-tab-slow" aria-selected="false" aria-controls="coglet-panel-slow" tabindex="-1"><div class="coglet-tab-top"><span>Slow Loop</span><span class="prov-tag">Planner</span></div><span id="coglet-sub-slow" class="coglet-sub">Round 0/64</span></button>
<button type="button" role="tab" class="coglet-tab" id="coglet-tab-factory" aria-selected="false" aria-controls="coglet-panel-factory" tabindex="-1"><div class="coglet-tab-top"><span>Factory</span><span class="prov-tag" data-active="true">WASI</span></div><span id="coglet-sub-factory" class="coglet-sub">0 tasks</span></button>
</div>
<div id="coglet-panel-product" role="tabpanel" aria-labelledby="coglet-tab-product" style="display:grid;gap:10px">
<div class="card" id="mission-card" data-idle="true">
<div class="between"><span><strong>Mission:</strong> <span id="mission-intent">Idle · awaiting mission</span></span><span class="row"><span id="mission-phase" class="phase-pill">idle</span><span id="mission-step-label" class="mono muted"></span></span></div>
<progress id="mission-progress" max="1" value="0"></progress>
<p id="mission-thought" class="muted"></p>
</div>
<div id="product-metrics" style="display:grid;gap:8px"></div>
<div class="card">
<div class="between"><h2>3D Voxel Blueprint &amp; Y-Slice Floorplan</h2><span id="build-summary" class="muted"></span></div>
<div class="build-canvases">
<div><canvas id="build-canvas" width="900" height="500" aria-label="Planned voxel preview"></canvas><div class="row" style="margin-top:6px"><button type="button" id="build-reset" class="link-chip">Reset camera</button><span class="muted">Drag to orbit · wheel zoom</span></div></div>
<div><canvas id="build-floor" width="360" height="240" aria-label="2D Y-layer floorplan"></canvas><div class="row" style="margin-top:6px"><button type="button" id="floor-down" class="link-chip">Y-</button><button type="button" id="floor-up" class="link-chip">Y+</button><button type="button" id="floor-auto" class="link-chip">Auto Y</button><span id="floor-y-label" class="muted mono"></span></div></div>
</div>
<div id="material-list" class="chips"></div>
</div>
</div>
<div id="coglet-panel-coworld" role="tabpanel" aria-labelledby="coglet-tab-coworld" style="display:grid;gap:10px" hidden>
<div class="card">
<div class="between"><h2>Tactical Spatial Radar &amp; Gaze Vector</h2><span id="helper-pill" class="mono muted">No helper telemetry</span></div>
<canvas id="coworld-radar" width="360" height="240" aria-label="Nearby blocks, reach circle, and owner gaze"></canvas>
</div>
<div id="coworld-vitals" class="card"></div>
</div>
<div id="coglet-panel-memory" role="tabpanel" aria-labelledby="coglet-tab-memory" style="display:grid;gap:10px" hidden>
<div id="coglet-memory-body" style="display:grid;gap:10px"></div>
</div>
<div id="coglet-panel-face" role="tabpanel" aria-labelledby="coglet-tab-face" style="display:grid;gap:10px" hidden>
<div id="coglet-face-body" style="display:grid;gap:10px"></div>
<div class="card">
<div class="between"><h2>Browser Speech Test Controls</h2><span id="voice-status" class="muted">Voice off · browser speech recognition</span></div>
<div class="row"><button type="button" id="ptt">Hold to talk</button><button type="button" id="duplex">Continuous voice</button><button type="button" id="voice-off">Voice off</button><span id="voice-subtitle" role="status" class="mono"></span></div>
</div>
</div>
<div id="coglet-panel-fast" role="tabpanel" aria-labelledby="coglet-tab-fast" style="display:grid;gap:10px" hidden>
<div id="coglet-fast-body" style="display:grid;gap:10px"></div>
</div>
<div id="coglet-panel-slow" role="tabpanel" aria-labelledby="coglet-tab-slow" style="display:grid;gap:10px" hidden>
<div id="coglet-slow-body" style="display:grid;gap:10px"></div>
</div>
<div id="coglet-panel-factory" role="tabpanel" aria-labelledby="coglet-tab-factory" style="display:grid;gap:10px" hidden>
<div id="coglet-factory-body" style="display:grid;gap:10px"></div>
</div>
<details id="raw-details" class="card">
<summary>Raw Stream, Controls &amp; Diagnostics</summary>
<div class="row" style="margin-bottom:8px">
<button type="button" id="pause">Pause</button>
<select id="input-kind" aria-label="Command mode"><option value="chat" selected>Chat</option><option value="steer">Steer</option></select>
<input id="body" list="body-list" placeholder="helper body id" aria-label="Helper body"><datalist id="body-list"></datalist>
<button type="button" id="load-diagnostics">Load Overview &amp; Trace</button>
<span id="spend-total" class="mono muted">Spend $ unknown</span>
</div>
<pre id="spend"></pre>
<pre id="daemon"></pre>
<pre id="build-plan"></pre>
<pre id="chat"></pre>
<pre id="memory-detail"></pre>
<pre id="memory"></pre>
<pre id="events"></pre>
<pre id="trace-summary"></pre>
</details>
</div>
</section>
<section id="panel-errors" class="stage-view" role="tabpanel" aria-labelledby="tab-errors" hidden>
<div class="scroll-pane">
<div class="between"><h2>Exceptions &amp; Friction Log</h2><span class="muted">Runtime errors, validator rejections &amp; stream gaps</span></div>
<div id="errors-feed" style="display:grid;gap:8px"></div>
</div>
</section>
</main>
</div>
<script>(${mountDaemonDeck.toString()})({window,document,fetch,mountVoice:(${mountVoice.toString()}),telemetry:(${mountTelemetry.toString()}),views:(${mountViews.toString()}),coglets:(${mountCoglets.toString()}),palette:${safePalette}});</script></html>`;
}
