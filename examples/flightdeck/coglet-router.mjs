import { pipeline } from 'node:stream/promises';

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
    if (!((req.method === 'GET' && ['/health', '/api/stream'].includes(path)) ||
          (req.method === 'POST' && path === '/api/command'))) {
      res.writeHead(404); res.end(); return;
    }
    const abort = new AbortController();
    const cancel = () => abort.abort();
    res.once('close', cancel);
    try {
      let body;
      if (req.method === 'POST') {
        if (!req.headers['content-type']?.startsWith('application/json')) {
          res.writeHead(415); res.end(); return;
        }
        const chunks = []; let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 32768) { res.writeHead(413); res.end(); return; }
          chunks.push(chunk);
        }
        body = Buffer.concat(chunks);
      }
      // Never forward browser Origin/Host, cookies, credentials or Last-Event-ID.
      // Each SSE connection is a fresh daemon subscription, not a replay request.
      const upstream = await client.request(path, { method: req.method, body, signal: abort.signal });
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
export function mountDaemonDeck({ window, document, fetch, mountVoice }) {
  const $ = id => document.getElementById(id);
  const panels = { memory: [], 'build-plan': [], spend: [], chat: [], events: [] };
  const show = key => { $(key).textContent = panels[key].length ? panels[key].join('\n') : 'Unknown · no daemon events received'; };
  const append = (key, value) => { panels[key].push(typeof value === 'string' ? value : JSON.stringify(value, null, 2));
    if (panels[key].length > 128) panels[key].shift(); show(key); };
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
  const stream = new window.EventSource('/api/stream');
  stream.addEventListener('open', () => { $('connection').textContent = incomplete ? 'Connected · history incomplete; no replay' : 'Connected · live events only, no history replay'; });
  stream.addEventListener('error', () => { incomplete = true; $('connection').textContent = 'Disconnected · history may be incomplete'; });
  stream.addEventListener('snapshot', event => {
    // The current daemon snapshot is metadata only. Never pretend it restores panels.
    $('daemon').textContent = event.data;
    $('connection').textContent = incomplete ? 'Connected · history incomplete; snapshot cannot restore it' : 'Connected · snapshot is metadata only; prior history unavailable';
  });
  stream.addEventListener('stream.gap', () => {
    incomplete = true;
    $('connection').textContent = 'Stream gap · displayed history incomplete; no replay available';
  });
  function receive(type, event) {
    try {
      const envelope = JSON.parse(event.data), data = envelope.data ?? envelope;
      append('events', { type, data });
      if (['memory', 'build-plan', 'spend'].includes(type)) append(type, data);
      // Only explicit speech actions are chat. LLM requests and build reports
      // are not replies and never trigger JS orchestration or fabricated receipts.
      if (type === 'action' && ['face.say', 'speech.speak_chunk'].includes(data.capability)) {
        const text = data.args?.text;
        if (typeof text === 'string') { append('chat', text); voice.reply({ text }); }
      }
    } catch { $('connection').textContent = 'Invalid daemon event · history incomplete'; }
  }
  for (const type of ['event', 'memory', 'build-plan', 'spend', 'action', 'fabric.event', 'fabric.receipt', 'fabric.disconnected'])
    stream.addEventListener(type, event => receive(type, event));
  for (const key of Object.keys(panels)) show(key);
  window.addEventListener('pagehide', () => { stream.close(); voice.cancel(); });
  return { stream, panels };
}

export function daemonHTML(mountVoice) {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>CraftMax Flightdeck</title><style>body{background:#10151c;color:#e7edf3;font:16px system-ui;max-width:1200px;margin:2rem auto;padding:1rem}section{border:1px solid #526173;padding:1rem;margin:1rem 0}pre{white-space:pre-wrap;overflow-wrap:anywhere}input,button,select{font:inherit;margin:.3rem;padding:.5rem}input{max-width:90%}#input{width:70%}</style>
<h1>CraftMax Flightdeck</h1><p id="connection">Connecting to resident Coglet daemon…</p><pre id="daemon"></pre>
<p>Read-only telemetry. Commands go directly to the daemon. Acceptance is not completion. Unknown costs remain unknown.</p>
<section><h2>Live chat</h2><pre id="chat"></pre><form id="chat-form"><select id="input-kind"><option value="chat">Chat</option><option value="steer">Steer</option></select><input id="input" maxlength="4096" aria-label="Message" required><button>Send</button></form><p id="admission"></p>
<button id="ptt">Hold to talk</button><button id="duplex">Continuous voice</button><button id="voice-off">Voice off</button><p id="voice-status">Voice off · browser speech recognition, no Flightdeck model calls</p></section>
<section><h2>Controls</h2><input id="body" placeholder="h_… (required for Fabric Stop)" aria-label="Helper body"><button id="pause">Pause</button><button id="stop">Stop</button><button id="resume">Resume admission</button><p>Pause/Stop cancel work. Resume permits new commands; it does not resume cancelled work.</p></section>
<section><h2>Memory</h2><pre id="memory"></pre></section><section><h2>Build plan</h2><pre id="build-plan"></pre></section><section><h2>Spend</h2><pre id="spend"></pre></section><section><h2>Daemon events</h2><pre id="events"></pre></section>
<script>(${mountDaemonDeck.toString()})({window,document,fetch,mountVoice:(${mountVoice.toString()})});</script></html>`;
}
