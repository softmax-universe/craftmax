import { pipeline } from 'node:stream/promises';
import { mountTelemetry } from './ui/telemetry.mjs';

// Same-origin, byte-preserving HTTP facade. No event reducer, receipt writer,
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
    if (!((req.method === 'GET' && ['/health', '/api/stream', '/api/overview', '/api/trace'].includes(path)) ||
          (req.method === 'POST' && ['/api/command', '/api/helper', '/api/voice/hud', '/api/voice/stt', '/api/chat'].includes(path)))) {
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
        if (media !== (path === '/api/voice/stt' ? 'audio/wav' : 'application/json')) {
          res.writeHead(415); res.end(); return;
        }
        const chunks = []; let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > (path === '/api/voice/stt' ? 24_000_000 : 32768)) { res.writeHead(413); res.end(); return; }
          chunks.push(chunk);
        }
        body = Buffer.concat(chunks);
      }
      // Never forward browser Origin/Host, cookies, credentials or Last-Event-ID.
      // Each SSE connection is a fresh daemon subscription, not a replay request.
      const upstream = await client.request(path, { method: req.method, headers, body, signal: abort.signal });
      res.writeHead(upstream.statusCode, { 'content-type': upstream.headers['content-type'] ?? 'application/json',
        'cache-control': 'no-store', ...(path === '/api/stream' ? { 'x-accel-buffering': 'no' } : {}) });
      await pipeline(upstream, res);
    } catch {
      if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json' });
      if (!res.destroyed) res.end(JSON.stringify({ ok: false, error: 'Daemon unavailable; command outcome may be unknown. Never replay automatically.' }));
    } finally { res.off('close', cancel); }
  };
}

// Serialized into the daemon-only page. Every panel changes only on SSE ingress.
export function mountDaemonDeck({ window, document, fetch, mountVoice, telemetry = mountTelemetry }) {
  const $ = id => document.getElementById(id);
  const panels = { memory: [], 'build-plan': [], spend: [], chat: [], events: [] };
  const projection = telemetry({ document });
  const show = key => { $(key).textContent = panels[key].length ? panels[key].join('\n') : 'Unknown · no daemon events received'; };
  const append = (key, value) => { panels[key].push(typeof value === 'string' ? value : JSON.stringify(value, null, 2));
    if (panels[key].length > 128) panels[key].shift(); show(key); projection.update(key, value); };
  const turn = () => window.crypto.randomUUID().replaceAll('-', '');
  let activeTurn = turn();
  let submitted = 0, admitted = 0;
  async function command(value) {
    const response = await fetch('/api/command', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(value) });
    const result = await response.json();
    if (!response.ok || !result.ok) throw Error(result.error ?? 'Command refused');
    $('admission').textContent = 'Daemon accepted command · not evidence of completion';
    return result;
  }
  async function submit(op, text) {
    const candidate = op === 'steer' ? activeTurn : turn();
    const order = ++submitted;
    try {
      await command({ op, turn: candidate, text });
      if (op !== 'steer' && order > admitted) { activeTurn = candidate; admitted = order; }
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
  const clear = () => {
    for (const key of Object.keys(panels)) { panels[key].length = 0; show(key); }
    projection.reset(); $('voice-subtitle').textContent = '';
  };
  const gap = message => { incomplete = true; $('connection').textContent = message; };
  const stream = new window.EventSource('/api/stream');
  stream.addEventListener('open', () => { $('connection').textContent = incomplete ? 'Connected · history incomplete; no replay' : 'Connected · live events only, no history replay'; });
  stream.addEventListener('error', () => { incomplete = true; $('connection').textContent = 'Disconnected · history may be incomplete'; });
  stream.addEventListener('snapshot', event => {
    try {
      const envelope = JSON.parse(event.data), snapshot = envelope.data ?? envelope;
      const { panels: _panels, ...summary } = snapshot;
      $('daemon').textContent = JSON.stringify(summary);
      if (pid != null && snapshot.pid != null && pid !== snapshot.pid) { clear(); sequence = -1; incomplete = true; }
      pid = snapshot.pid ?? pid;
      const complete = Number.isSafeInteger(snapshot.pid) && snapshot.pid > 0 &&
        Number.isSafeInteger(snapshot.sequence) && snapshot.sequence >= 0 &&
        snapshot.retention?.scope === 'daemon_process' && snapshot.retention.per_panel === 128 &&
        panelKeys.every(key => Array.isArray(snapshot.panels?.[key]) && snapshot.panels[key].length <= 128);
      if (!complete) {
        gap('Connected · history incomplete; metadata-only snapshot cannot restore panels'); return;
      }
      if (snapshot.sequence < sequence) return;
      clear();
      for (const key of panelKeys) for (const entry of snapshot.panels[key]) {
        const data = entry?.data ?? entry;
        append(key, key === 'chat' ? (data?.args?.text ?? data?.text ?? data) : data);
      }
      sequence = snapshot.sequence; incomplete = false;
      $('connection').textContent = 'Connected · retained panels recovered (up to 128 each, daemon process only); not durable history';
    } catch { gap('Invalid daemon snapshot · history incomplete'); }
  });
  stream.addEventListener('stream.gap', () => {
    incomplete = true;
    $('connection').textContent = 'Stream gap · displayed history incomplete; no replay available';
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
      append('events', { type, data });
      if (['memory', 'build-plan', 'spend'].includes(type)) append(type, data);
      if (type === 'voice.hud' && data.scope === 'daemon_ui' && typeof data.text === 'string') {
        $('voice-subtitle').textContent = data.text;
      }
      if (type === 'chat') append('chat', data?.text ?? data);
      // Only explicit speech actions are chat. LLM requests and build reports
      // are not replies and never trigger JS orchestration or fabricated receipts.
      if (type === 'action' && ['face.say', 'speech.speak_chunk'].includes(data.capability)) {
        const text = data.args?.text;
        if (typeof text === 'string') { append('chat', text); voice.reply({ text }); }
      }
    } catch { gap('Invalid daemon event · history incomplete'); }
  }
  for (const type of ['event', 'message', 'memory', 'build-plan', 'spend', 'chat', 'action', 'voice.hud', 'fabric.event', 'fabric.receipt', 'fabric.disconnected'])
    stream.addEventListener(type, event => receive(type, event));
  for (const key of Object.keys(panels)) show(key);
  window.addEventListener('pagehide', () => { stream.close(); voice.cancel(); });
  return { stream, panels, projection };
}

export function daemonHTML(mountVoice) {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>CraftMax Flightdeck</title><style>
:root{color-scheme:dark;--base:#10151d;--panel:#161f2b;--raised:#202d3b;--line:#354455;--text:#edf3f8;--muted:#a5b4c5;--accent:#85dfcb;--danger:#ffa1ac;font:13px/1.4 system-ui,-apple-system,sans-serif}
*{box-sizing:border-box}
body{margin:0;padding:12px;background:var(--base);color:var(--text)}
.wrap{max-width:1280px;margin:0 auto;display:grid;gap:10px}
.topbar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:8px 12px;background:var(--panel);border:1px solid var(--line);border-radius:8px}
.topbar h1{font-size:1rem;margin:0;letter-spacing:.01em}
.badge{font-size:12px;color:var(--accent);background:#183333;border:1px solid #2b5955;border-radius:999px;padding:2px 9px}
.muted{color:var(--muted);font-size:12px;margin:0}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:10px;align-items:start}
section{background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:10px 12px;display:grid;gap:8px;min-width:0}
h2{font-size:.95rem;margin:0;color:var(--text)}
.row{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
input,button,select{font:inherit;color:var(--text);background:var(--raised);border:1px solid var(--line);border-radius:6px;padding:4px 9px}
button,select{cursor:pointer}
button:hover{border-color:var(--accent)}
#stop{color:var(--danger)}
#chat-form{display:flex;gap:6px;align-items:center}
#input{flex:1;min-width:0;background:var(--base)}
#body{flex:1;min-width:140px;background:var(--base)}
pre{white-space:pre-wrap;overflow-wrap:anywhere;margin:0;padding:7px 9px;background:var(--base);border:1px solid var(--line);border-radius:6px;font:12px/1.35 ui-monospace,monospace;max-height:180px;overflow:auto}
#daemon{max-height:60px;font-size:11px;color:var(--muted)}
canvas{width:100%;height:auto;display:block;border-radius:6px;background:var(--base);border:1px solid var(--line)}
#build-canvas{max-height:260px}
#memory-canvas{max-height:100px}
details summary{cursor:pointer;color:var(--muted);font-size:12px}
details[open] summary{margin-bottom:6px;color:var(--text)}
p{margin:0}
</style>
<div class="wrap">
<header class="topbar"><h1>CraftMax Flightdeck</h1><span id="connection" class="badge">Connecting to resident Coglet daemon…</span><span class="muted">Read-only telemetry · Acceptance is not completion · Unknown costs remain unknown</span></header>
<details><summary>Daemon snapshot metadata</summary><pre id="daemon"></pre></details>
<div class="grid">
<section><h2>Live chat</h2><pre id="chat"></pre><form id="chat-form"><select id="input-kind"><option value="chat">Chat</option><option value="steer">Steer</option></select><input id="input" maxlength="4096" aria-label="Message" required><button>Send</button></form><p id="admission" class="muted"></p>
<div class="row"><button id="ptt">Hold to talk</button><button id="duplex">Continuous voice</button><button id="voice-off">Voice off</button></div><p id="voice-subtitle" role="status" class="muted"></p><p id="voice-status" class="muted">Voice off · browser speech recognition, no Flightdeck model calls</p></section>
<section><h2>Controls</h2><div class="row"><input id="body" placeholder="h_… (required for Fabric Stop)" aria-label="Helper body"><button id="pause">Pause</button><button id="stop">Stop</button><button id="resume">Resume admission</button></div><p class="muted">Pause/Stop cancel work. Resume permits new commands; it does not resume cancelled work.</p>
<h2 style="margin-top:4px">Spend $</h2><p id="spend-total">Spend $ unknown</p><pre id="spend" style="max-height:110px"></pre></section>
</div>
<div class="grid">
<section><h2>Memory Timeline</h2><p id="memory-window" class="muted"></p><canvas id="memory-canvas" width="900" height="120" style="touch-action:none" aria-label="Retained memory timeline"></canvas><div class="row"><button id="memory-reset">Reset timeline</button></div><pre id="memory-detail"></pre><details><summary>Raw memory projections</summary><pre id="memory"></pre></details></section>
<section><h2>Build Plan · 3D</h2><p id="build-summary" class="muted"></p><p class="muted">Drag to rotate · wheel to zoom · planned preview is not placement evidence</p><canvas id="build-canvas" width="900" height="420" style="touch-action:none" aria-label="Planned voxel preview"></canvas><div class="row"><button id="build-reset">Reset view</button></div><pre id="build-plan" style="max-height:110px"></pre></section>
</div>
<section><h2>Daemon events</h2><pre id="events" style="max-height:120px"></pre></section>
</div>
<script>(${mountDaemonDeck.toString()})({window,document,fetch,mountVoice:(${mountVoice.toString()}),telemetry:(${mountTelemetry.toString()})});</script></html>`;
}
