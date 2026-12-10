// Self-contained sidecar. All server-provided content is rendered as text.
import {mountVoice} from './voice-ui.mjs';
import {mountDuplex,micMeter} from './duplex-ui.mjs';
import {DuplexSpeech} from '../voice-companion/duplex.mjs';
import {VoiceTurns} from '../voice-companion/turns.mjs';
import { actionOutcome } from './outcome.mjs';
export const sidecarHTML = String.raw`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="dark">
  <title>CraftMax · Command Deck</title>
  <style>
    :root { color-scheme: dark; --bg:#0a0f18; --panel:#101724; --panel2:#141d2e; --line:rgba(148,163,184,0.18); --line-hi:rgba(52,211,153,0.36); --ink:#edf2f7; --muted:#94a3b8; --accent:#34d399; --cyan:#38bdf8; --amber:#fbbf24; --danger:#fb7185; }
    * { box-sizing:border-box; min-width:0; }
    body { margin:0; background:var(--bg); color:var(--ink); font:13px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; overflow-wrap:anywhere; }
    button,input,select,textarea { font:inherit; color:inherit; background:var(--panel2); border:1px solid var(--line); border-radius:7px; max-width:100%; }
    button { cursor:pointer; padding:6px 11px; min-height:32px; transition:border-color .14s,background .14s; }
    button:hover { border-color:var(--accent); background:#182438; }
    button:disabled { cursor:not-allowed; opacity:.5; }
    :focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
    input,select,textarea { padding:7px 9px; width:100%; }
    textarea { resize:vertical; min-height:58px; max-height:180px; background:#0d1420; }
    h1,h2,h3,p { margin:0; }
    h1 { font-size:15px; font-weight:600; letter-spacing:.01em; }
    h2 { font-size:11px; text-transform:uppercase; letter-spacing:.09em; color:var(--muted); margin:12px 0 6px; }
    h3 { font-size:13px; }
    small,.muted { color:var(--muted); font-size:11px; }
    pre { font:11.5px/1.45 ui-monospace,SFMono-Regular,Consolas,monospace; white-space:pre-wrap; overflow-wrap:anywhere; margin:6px 0 0; max-width:100%; }
    summary { cursor:pointer; color:var(--muted); padding:4px 0; font-size:12px; }
    details { max-width:100%; }
    [hidden] { display:none !important; }
    .row { display:flex; flex-wrap:wrap; align-items:center; gap:6px; }
    .spread { justify-content:space-between; }
    .tag { font-size:11px; padding:2px 8px; border:1px solid var(--line); border-radius:999px; color:var(--muted); background:var(--panel); }
    .good { color:var(--accent); border-color:var(--line-hi); background:rgba(52,211,153,0.08); }
    .bad { color:var(--danger); border-color:rgba(251,113,133,0.4); background:rgba(251,113,133,0.08); }
    .sidecar { max-width:1540px; height:100dvh; margin:0 auto; padding:10px 14px; display:grid; grid-template-columns:320px minmax(0,1fr); grid-template-rows:auto minmax(0,1fr); gap:10px 14px; }
    .telemetry { grid-column:1/-1; background:var(--panel); border:1px solid var(--line); border-radius:10px; padding:8px 12px; display:flex; flex-direction:column; gap:5px; }
    .telemetry h1 { font-size:14px; display:flex; align-items:center; gap:6px; }
    .telemetry p { font-size:11.5px; color:var(--muted); }
    .telemetry .meta-row { display:flex; flex-wrap:wrap; gap:6px 14px; align-items:center; }
    .telemetry button { min-height:28px; padding:3px 9px; font-size:11.5px; }
    .telemetry button.unread { color:#ffe4e6; background:#5f1d2c; border-color:#fb7185; }
    .identity { margin:0; overflow:auto; border:1px solid var(--line); border-radius:10px; background:var(--panel); padding:10px 12px; }
    .identity dl { display:grid; grid-template-columns:76px minmax(0,1fr); margin:6px 0; gap:3px 8px; font-size:12px; }
    dt { color:var(--muted); } dd { margin:0; white-space:pre-wrap; }
    label { display:block; font-size:11.5px; color:var(--muted); }
    label select { margin-top:4px; color:var(--ink); }
    .identity .metrics { margin:6px 0; display:grid; grid-template-columns:auto minmax(0,1fr); gap:3px 10px; font-size:12px; }
    .metrics { display:grid; grid-template-columns:1fr 1fr; gap:4px 10px; font-size:12px; margin-top:6px; }
    .metrics span { color:var(--muted); }
    .vitals { border-block:1px solid var(--line); padding:8px 0; margin:8px 0; }
    .vitals h2 { margin:0 0 6px; }
    .vitals dl { grid-template-columns:82px minmax(0,1fr); }
    .vitals pre { max-height:110px; overflow:auto; background:#0b111c; border:1px solid var(--line); border-radius:6px; padding:6px 8px; }
    .quick-actions { display:grid; grid-template-columns:1fr 1fr; gap:6px; margin:8px 0; }
    .quick-actions button { font-size:11.5px; min-height:30px; padding:5px 8px; }
    .workspace { min-height:0; display:flex; flex-direction:column; border:1px solid var(--line); border-radius:10px; background:var(--panel); overflow:hidden; }
    .loop-strip { flex-shrink:0; display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:1px; background:var(--line); border-bottom:1px solid var(--line); }
    .loop-cell { background:#0c1320; padding:6px 10px; display:flex; align-items:center; gap:7px; min-height:36px; border:0; border-radius:0; text-align:left; font-size:11.5px; }
    .loop-cell:hover { background:#111c2e; }
    .loop-dot { width:7px; height:7px; border-radius:50%; flex-shrink:0; background:var(--muted); }
    .loop-cell[data-loop="fast"] .loop-dot { background:var(--cyan); }
    .loop-cell[data-loop="slow"] .loop-dot { background:var(--amber); }
    .loop-cell[data-loop="factory"] .loop-dot { background:var(--accent); }
    .loop-k { font-size:10px; font-weight:700; letter-spacing:.08em; text-transform:uppercase; color:var(--muted); flex-shrink:0; }
    .loop-v { color:var(--ink); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    nav { flex-shrink:0; display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:4px; padding:6px 10px; background:#0d1421; border-bottom:1px solid var(--line); }
    nav button { min-height:30px; padding:4px 6px; background:transparent; border-color:transparent; font-size:12px; color:var(--muted); }
    nav button[aria-selected="true"] { color:var(--accent); background:rgba(52,211,153,0.12); border-color:var(--line-hi); font-weight:600; }
    .badge { display:inline-block; margin-left:3px; font-size:10px; color:var(--danger); font-weight:700; }
    #mission-strip { flex-shrink:0; background:#0d1720; border-bottom:2px solid var(--line-hi); padding:7px 12px; display:grid; grid-template-columns:1fr 1fr; gap:8px 16px; }
    #mission-strip small { display:block; color:var(--accent); font-size:10px; font-weight:700; text-transform:uppercase; letter-spacing:.08em; }
    #live-activity { grid-column:1/-1; text-align:left; width:100%; white-space:normal; overflow-wrap:anywhere; font-size:12px; }
    #introspection { flex-shrink:0; max-height:230px; overflow:auto; border-bottom:1px solid var(--line-hi); padding:8px 12px; }
    #introspection .entry { padding:6px; } #introspection ol { padding-left:20px; overflow-wrap:anywhere; }
    #mission-strip p { max-height:2.8em; overflow:auto; font-size:12.5px; color:var(--ink); }
    .panel { min-height:0; overflow:auto; flex:1; padding:10px 12px; overscroll-behavior:contain; }
    #panel-chat { display:flex; flex-direction:column; padding:0; }
    #chat-list { flex:1; overflow:auto; padding:10px 12px; }
    .empty { color:var(--muted); padding:14px 0; font-size:12.5px; }
    .entry { padding:8px 0; border-bottom:1px solid var(--line); }
    .entry .text { white-space:pre-wrap; margin-top:4px; }
    .bubble { border:1px solid var(--line); border-radius:10px; padding:9px 12px; margin:7px 0; background:#121b2b; }
    .bubble.user { margin-left:28px; background:rgba(52,211,153,0.11); border-color:var(--line-hi); }
    .bubble.cogent { margin-right:28px; }
    .entry header { display:flex; flex-wrap:wrap; gap:7px; align-items:baseline; }
    .entry header strong { font-size:11.5px; text-transform:uppercase; letter-spacing:.05em; color:var(--muted); }
    .action { border:1px solid var(--line); border-radius:6px; padding:5px 9px; margin:6px 0; background:#0c1320; }
    .action summary { color:var(--accent); font:11.5px/1.4 ui-monospace,Consolas,monospace; }
    .action.bad summary { color:var(--danger); }
    .composer { flex-shrink:0; background:#0c1320; border-top:1px solid var(--line); padding:9px 12px; display:flex; flex-direction:column; gap:6px; }
    .voice-bar { display:flex; flex-wrap:wrap; align-items:center; gap:6px; padding:5px 8px; border-radius:8px; background:#101827; border:1px solid var(--line); }
    .voice-bar label { display:inline; font-size:11px; color:var(--muted); }
    .voice-bar select { width:auto; min-width:84px; padding:4px 8px; min-height:28px; font-size:12px; }
    .voice-bar button { min-height:28px; padding:4px 10px; font-size:12px; }
    .voice-bar input[type="checkbox"] { width:auto; min-height:0; }
    #voice-status[data-muted="true"] { color:var(--muted); }
    .voice-bar meter { width:64px; height:10px; }
    .primary { color:#062116; background:var(--accent); border-color:var(--accent); font-weight:600; }
    .primary:hover { background:#4ade80; border-color:#4ade80; }
    .filters { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:6px; margin-bottom:8px; }
    .filters input { grid-column:1/-1; }
    .notice { white-space:pre-wrap; color:var(--danger); font-size:11.5px; }
    .chips { display:flex; flex-wrap:wrap; gap:4px; margin-bottom:8px; }
    .chips button { min-height:28px; padding:3px 9px; font-size:11.5px; }
    .chips button[aria-pressed="true"] { color:var(--accent); border-color:var(--line-hi); background:rgba(52,211,153,0.12); }
    .loop-fields { display:grid; grid-template-columns:70px minmax(0,1fr); gap:3px 8px; font-size:12px; }
    select { text-overflow:ellipsis; }
    pre,dd,.text,summary { word-break:break-word; }
    .markdown p { white-space:pre-wrap; margin:4px 0; }
    .markdown ul { padding-left:20px; margin:4px 0; }
    .markdown pre { background:#090e17; padding:8px; border-radius:6px; border:1px solid var(--line); }
    .markdown code,.mc-chip { font:12px/1.45 ui-monospace,Consolas,monospace; }
    .mc-chip { display:inline-block; color:var(--accent); border:1px solid var(--line-hi); border-radius:4px; padding:0 4px; background:rgba(52,211,153,0.1); }
    .diagnostics { flex-shrink:0; max-height:22vh; overflow:auto; border-top:1px solid var(--line); padding:4px 12px; background:#0b111c; }
    #voice-record { touch-action:none; user-select:none; }
    #voice-record[aria-pressed="true"] { color:#ffe4e6; border-color:#fb7185; background:#5f1d2c; }
    #drawer-open,#drawer-close,#drawer-scrim { display:none; }
    @media(min-width:860px) and (max-width:1100px) { .sidecar { grid-template-columns:248px minmax(0,1fr); gap:8px; padding:8px; } }
    @media(max-width:859px) {
      .sidecar { grid-template-columns:minmax(0,1fr); padding:8px; gap:6px; }
      #drawer-open,#drawer-close { display:inline-block; }
      .identity { position:fixed; inset:0 auto 0 0; width:min(340px,90vw); z-index:40; border-radius:0; padding:14px; background:#101724; transform:translateX(-100%); visibility:hidden; transition:transform .18s; }
      body.drawer-open .identity { transform:translateX(0); visibility:visible; }
      body.drawer-open #drawer-scrim { display:block; position:fixed; inset:0; width:100%; height:100%; z-index:30; background:rgba(0,0,0,.72); border:0; border-radius:0; }
      .telemetry #factory-status,.telemetry #owner-status { display:none; }
      #mission-strip { grid-template-columns:1fr; padding:6px 10px; gap:4px; }
    }
    @media(prefers-reduced-motion:reduce) { .identity { transition:none; } }
    @media(max-width:340px) { .sidecar { padding:6px; } nav button { font-size:11px; } }
  </style>
</head>
<body>
<main class="sidecar">
  <header class="telemetry" aria-label="Live telemetry">
    <div class="row spread"><h1>CraftMax <span class="muted">/ Command Deck</span></h1><div class="row"><button id="drawer-open" type="button" aria-controls="helper-drawer" aria-expanded="false">Helper &amp; controls</button><span id="paper-status" class="tag">Paper unknown</span><span id="mode" class="tag">Mode unknown</span><span id="flaps" class="tag">Flaps unknown</span><span id="transport" class="tag">Connecting</span><button id="unread-errors" type="button">Errors · 0 unread</button></div></div>
    <div class="meta-row"><p id="speaker-status">Speaker unknown</p><p id="factory-status">Factory unknown</p><p id="owner-status">Helper / owner unknown</p></div>
  </header>
  <button id="drawer-scrim" type="button" aria-label="Close helper drawer" tabindex="-1"></button>
  <aside id="helper-drawer" class="identity" aria-label="Helper controls">
    <button id="drawer-close" type="button">Close controls</button>
    <strong id="identity-name">Helper unknown</strong>
    <label for="helper">Live helper<select id="helper" disabled><option value="">Waiting for catalog</option></select></label>
    <div id="owner-fields" class="metrics"></div>
    <section class="vitals" aria-label="Helper Vitals"><h2>Helper Vitals</h2><dl id="vital-fields"></dl><small id="inventory-status">Inventory not synced</small><pre id="inventory">unknown</pre></section>
    <div class="quick-actions" aria-label="Direct helper actions"><button id="action-follow" type="button">Follow owner</button><button id="action-goto" type="button">Go to owner</button><button id="action-stop" type="button">Stop</button><button id="action-inventory" type="button">Sync inventory</button></div>
    <div id="action-notice" class="notice" role="status"></div>
    <div id="helper-notice" class="notice" role="status"></div>
    <details><summary>Identity &amp; exact state</summary><dl id="identity-fields"></dl><pre id="identity-json">unknown</pre></details>
  </aside>
  <div id="workspace" class="workspace">
  <div id="loop-strip" class="loop-strip" aria-label="Execution loops">
    <button type="button" class="loop-cell" data-loop="fast" id="loop-fast"><span class="loop-dot"></span><span class="loop-k">Fast</span><span class="loop-v" id="loop-fast-val">idle</span></button>
    <button type="button" class="loop-cell" data-loop="slow" id="loop-slow"><span class="loop-dot"></span><span class="loop-k">Slow</span><span class="loop-v" id="loop-slow-val">idle</span></button>
    <button type="button" class="loop-cell" data-loop="factory" id="loop-factory"><span class="loop-dot"></span><span class="loop-k">Factory</span><span class="loop-v" id="loop-factory-val">0 active</span></button>
  </div>
  <nav role="tablist" aria-label="Sidecar views">
    <button id="tab-chat" role="tab" aria-selected="true" aria-controls="panel-chat" data-tab="chat">Chat</button>
    <button id="tab-running" role="tab" aria-selected="false" aria-controls="panel-running" data-tab="running" tabindex="-1">Running</button>
    <button id="tab-messages" role="tab" aria-selected="false" aria-controls="panel-messages" data-tab="messages" tabindex="-1">Messages</button>
    <button id="tab-errors" role="tab" aria-selected="false" aria-controls="panel-errors" data-tab="errors" tabindex="-1">Errors <span id="error-badge" class="badge"></span></button>
  </nav>
  <section id="mission-strip" aria-label="Current mission" aria-live="polite"><div><small>Current Task</small><p id="current-task">No current task reported</p></div><div><small>Active Goal</small><p id="active-goal">No active goal reported</p></div><button type="button" id="live-activity" aria-expanded="false" aria-controls="introspection" hidden>Live activity</button></section>
  <section id="panel-chat" class="panel" role="tabpanel" aria-labelledby="tab-chat">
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
  <section id="panel-running" class="panel" role="tabpanel" aria-labelledby="tab-running" hidden>
    <h2>Coglets</h2><div id="coglets"></div><h2>Running policies</h2><pre id="policies"></pre><h2>Goals</h2><div id="goals"></div><h2>Tasks &amp; factory loops</h2><div id="tasks"></div>
  </section>
  <section id="panel-messages" class="panel" role="tabpanel" aria-labelledby="tab-messages" hidden>
    <div class="chips" role="group" aria-label="Message category"><button type="button" data-filter="all" aria-pressed="true">All</button><button type="button" data-filter="actions" aria-pressed="false">Actions</button><button type="button" data-filter="bus" aria-pressed="false">Bus</button><button type="button" data-filter="state" aria-pressed="false">State</button><button type="button" data-filter="errors" aria-pressed="false">Errors</button></div>
    <div class="filters"><input id="message-search" type="search" aria-label="Search messages" placeholder="Search payloads, publisher, event…"><select id="message-type" aria-label="Filter event type"><option value="">All event types</option></select><button id="pause" type="button" aria-pressed="false">Pause</button></div>
    <small id="message-count"></small><div id="messages"></div>
  </section>
  <section id="panel-errors" class="panel" role="tabpanel" aria-labelledby="tab-errors" hidden><p class="muted">Server errors and local request / stream diagnostics.</p><div id="errors"></div></section>
  <details class="diagnostics"><summary>Connection diagnostics</summary><div id="diagnostic-fields" class="metrics"></div><pre id="diagnostic-json"></pre></details>
  </div>
</main>
<script>
  (function () { 'use strict'; const $ = id => document.getElementById(id);
  const voiceMeter = (${micMeter.toString()})({window,node:document.getElementById('voice-level')});
  const voice = (${mountVoice.toString()})({window,document,fetch,meter:voiceMeter,onError:(message,detail)=>localError(message,detail),
    createDuplex:callbacks=>(${mountDuplex.toString()})({window,fetch,meter:voiceMeter,DuplexSpeech:(${DuplexSpeech.toString()}),VoiceTurns:(${VoiceTurns.toString()}),...callbacks})});
  const started = Date.now(); const LIMIT = 600; let overview = {};
  let activeTab = 'chat'; let transport = 'connecting'; let lastEventAt = null;
  let snapshots = 0; let reconnects = 0; let opened = false;
  let paused = false; let frozenMessages = []; let messages = [];
  let errors = []; let seen = new Set(); let readErrors = new Set();
  const actionOutcome = ${actionOutcome.toString()};
  let actions = new Map(); let inFlight = false; let messageFilter = 'all';
  const expanded = new Map(); const list = value => Array.isArray(value) ? value : []; const object = value => value && typeof value === 'object' ? value : {};
  const json = value => JSON.stringify(value === undefined ? 'unknown' : value, null, 2); const text = value => value === undefined || value === null || value === '' ? 'unknown' : typeof value === 'object' ? json(value) : String(value); const make = (tag, value, className) => {
  const node = document.createElement(tag); if (value !== undefined) node.textContent = text(value); if (className) node.className = className;
return node; };
  // Tiny deliberately non-HTML Markdown subset; every token becomes a text node.
  function inlineMarkdown(target, source) { const pattern = /(\*\*([^*\n]+)\*\*|\x60([^\x60\n]+)\x60|\bmc\.[a-z_][a-z0-9_.]*)/gi; let start = 0;
  for (const match of source.matchAll(pattern)) { if (match.index > start) target.append(document.createTextNode(source.slice(start, match.index))); const token = match[2] ? make('strong', match[2]) : match[3] ? make('code', match[3]) : make('span', match[0], 'mc-chip');
  target.append(token); start = match.index + match[0].length; } if (start < source.length) target.append(document.createTextNode(source.slice(start)));
  } function markdown(value) { const root = make('div', undefined, 'markdown');
  let fence = null, code = [], group = null; for (const line of text(value).split('\n')) { if (/^\s*\x60{3}/.test(line)) {
  if (fence) { fence.append(make('code', code.join('\n'))); root.append(fence); fence = null; code = []; } else { fence = make('pre'); group = null; } continue;
  } if (fence) { code.push(line); continue; } const bullet = line.match(/^\s*(?:[-*+] |\d+\. )(.*)$/);
  if (bullet) { if (!group) { group = make('ul'); root.append(group); } const item = make('li'); inlineMarkdown(item, bullet[1]); group.append(item);
  } else { group = null; const p = make('p'); inlineMarkdown(p, line); root.append(p); } } if (fence) { fence.append(make('code', code.join('\n'))); root.append(fence); }
  return root; } function rememberDetails(target) {
  for (const node of target.querySelectorAll('details[data-key]')) expanded.set(node.dataset.key, node.open); while (expanded.size > LIMIT * 8) expanded.delete(expanded.keys().next().value); }
  function details(title, value, key) { const node = make('details'); if (key !== undefined) { node.dataset.key = String(key); node.open = expanded.get(String(key)) === true; }
  node.append(make('summary', title), make('pre', json(value))); return node; }
  function empty(target, message) { target.replaceChildren(make('p', message, 'empty')); } function age(ms) { if (ms === null || !Number.isFinite(ms)) return 'unknown';
  return Math.floor(Math.max(0, ms) / 1000) + 's'; } function time(value) {
  if (value === undefined || value === null) return 'time unknown'; const date = new Date(value); return Number.isNaN(date.getTime()) ? text(value) : date.toLocaleTimeString();
  } function fields(target, values, definition) { target.replaceChildren();
  for (const [label, value] of values) { target.append(make(definition ? 'dt' : 'span', label), make(definition ? 'dd' : 'div', text(value))); }
  } function selectedBody() { const statusBody = object(overview.status).body;
  const id = typeof statusBody === 'object' ? statusBody?.body : statusBody; return list(overview.bodies).find(body => body.body === id) ?? statusBody; }
  function selectedState() { const state = object(overview.state); const body = object(overview.status).body;
  const id = typeof body === 'object' ? body?.body : body; if (!Array.isArray(state.bodies)) return state.body && state.body !== id ? {} : object(state.data ?? state); const reading = object(state.bodies.find(item => item.body === id) ?? (id == null && state.bodies.length === 1 ? state.bodies[0] : undefined));
  return object(reading.data ?? reading); } const actionPending = new Set();
  let inventoryReading = null; const selectedId = () => object(overview.status).body?.body ?? object(overview.status).body ?? null; function position(value) {
  const p = Array.isArray(value) ? {x:value[0], y:value[1], z:value[2]} : object(value); return [p.x,p.y,p.z].every(n => typeof n === 'number' && Number.isFinite(n)) ? {x:p.x,y:p.y,z:p.z} : null; }
  const xyz = value => { const p = position(value); return p ? [p.x,p.y,p.z].map(n => n.toFixed(1)).join(' / ') : 'unknown'; }; function liveOwner() { return {...object(object(selectedBody()).owner), ...object(selectedState().owner)}; } function actionRequest(name) {
  const owner = liveOwner(); if (name === 'follow') { if (!owner.player || owner.online === false) throw new Error('Owner player must be known and online to follow.');
  return {op:'mc.follow', args:{player:owner.player, dist:3, seconds:60}}; } if (name === 'goto') {
  const pos = position(owner.pos); if (!pos) throw new Error('Owner position is unknown.'); return {op:'mc.goto', args:pos};
  } if (name === 'stop') return {op:'mc.stop', args:{}}; if (name === 'inventory') return {op:'mc.query', args:{what:'inventory'}};
  throw new Error('Unknown direct action'); } function renderVitals() {
  const state = selectedState(), owner = liveOwner(), pos = position(state.pos), target = position(owner.pos); const sameWorld = !state.pos?.world || !owner.pos?.world || state.pos.world === owner.pos.world; const distance = pos && target && sameWorld ? Math.hypot(pos.x-target.x,pos.y-target.y,pos.z-target.z).toFixed(1) + ' blocks' : 'unknown';
  fields($('vital-fields'), [['HP', state.hp ?? state.health], ['Helper XYZ', xyz(state.pos)], ['Owner XYZ', xyz(owner.pos)], ['Distance', distance]], true); if (inventoryReading && inventoryReading.body !== selectedId()) inventoryReading = null; const inventory = inventoryReading?.value ?? state.inventory;
  $('inventory').textContent = inventory === undefined ? 'unknown · use Sync inventory' : json(inventory); $('inventory-status').textContent = inventoryReading ? 'Inventory synced · ' + time(inventoryReading.at) : inventory === undefined ? 'Inventory not synced' : 'Inventory · live state'; for (const name of ['follow','goto','stop','inventory']) {
  let unavailable = selectedId() === null; try { actionRequest(name); } catch (_) { unavailable = true; } $('action-' + name).disabled = unavailable || actionPending.has(name);
  } } function renderMission() {
  const active = items => list(items).find(item => ['running','active','in_progress','working','building','verifying','assigned'].includes(String(item.status ?? item.state).toLowerCase())) ?? list(items).find(item => !['done','completed','failed','cancelled','canceled','rejected','blocked','ended'].includes(String(item.status ?? item.state).toLowerCase())); for (const [id, items, fallback] of [['current-task', overview.tasks, 'No current task reported'], ['active-goal', overview.goals, 'No active goal reported']]) { const item = active(items);
  const label = item ? text(item.title ?? item.name ?? item.goal ?? item.description ?? item.id ?? item) : fallback; $(id).textContent = label; $(id).title = label; }
  } function liveActivities() {
  const sources = list(overview.tasks).filter(task => !['done','completed','failed','cancelled','canceled','rejected','blocked','ended'].includes(String(task.status ?? task.state ?? '').toLowerCase()) && task.loop?.phase !== 'ended' && task.live_activity).map(task => ({label:'Builder · ' + text(task.title ?? task.description ?? task.id), activity:task.live_activity}));
  if (overview.status?.busy && overview.status.live_activity) sources.push({label:'Slow loop',activity:overview.status.live_activity}); return sources;
  } function elapsed(value) { if (value == null) return 'elapsed unknown'; const ms = Date.now() - new Date(value).getTime(); if (!Number.isFinite(ms)) return 'elapsed unknown'; const seconds = Math.floor(Math.max(0,ms)/1000); return seconds < 60 ? seconds + 's' : Math.floor(seconds/60) + 'm' + String(seconds%60).padStart(2,'0') + 's';
  } function activityLine(activity) { const tail = list(activity.activity_tail), last = tail.at(-1); const snippet = last?.summary ?? last?.tool ?? activity.last_thought ?? activity.last_tool ?? 'Waiting for recorded activity'; return text(activity.phase).toUpperCase() + ' · ' + elapsed(activity.started_at) + ' · ' + String(snippet).slice(0,160);
  } function renderActivity() { const sources = liveActivities(), button = $('live-activity'), feed = $('introspection-feed'); button.hidden = !sources.length;
  if (!sources.length) { $('introspection').hidden = true; button.setAttribute('aria-expanded','false'); feed.replaceChildren(); return; }
  button.textContent = activityLine(sources[0].activity) + (sources.length > 1 ? ' · +' + (sources.length-1) + ' active' : '') + ' · Introspection';
  feed.replaceChildren(); for (const source of sources) { const a = object(source.activity), row = make('article',undefined,'entry'); row.append(make('h3',source.label),make('p',activityLine(a)));
  row.append(make('small', 'Last recorded event · ' + time(a.last_event_at) + (a.last_event_at ? ' · ' + elapsed(a.last_event_at) + ' ago' : '')));
  const c = a.counts; row.append(make('p',c ? text(c.succeeded) + ' succeeded · ' + text(c.failed) + ' failed · ' + text(c.pending) + ' awaiting recorded result · ' + text(c.scope) : 'Success / failure counts unavailable (tool-start notices only)', 'muted'));
  const tail = make('ol'); for (const event of list(a.activity_tail).slice(-8)) tail.append(make('li',time(event.at) + ' · ' + text(event.summary ?? event.tool) + (event.status ? ' · ' + text(event.status) : ''))); if (!tail.children.length) tail.append(make('li','Waiting for recorded activity')); row.append(tail); feed.append(row); }
  } function renderTelemetry() { const status = object(overview.status);
  const mode = text(status.mode ?? status.adapter); $('mode').textContent = /aide/i.test(mode) ? 'AIDE 2' : /native/i.test(mode) ? 'Native' : 'Mode ' + mode; $('paper-status').textContent = 'Paper ' + text(status.paper_version) + ' · ' + (status.connected === true ? 'connected' : status.connected === false ? 'disconnected' : 'unknown');
  $('paper-status').className = 'tag ' + (status.connected === true ? 'good' : 'bad'); $('flaps').textContent = 'Flaps ' + text(status.flaps); const since = status.started_at == null ? NaN : new Date(status.started_at).getTime();
  $('speaker-status').textContent = 'Speaker · ' + text(status.speaker_model) + ' · ' + (status.busy ? 'active · ' + age(Date.now() - since) : status.busy === false ? 'idle' : 'activity unknown') + (status.activity ? ' · ' + text(status.activity) : ''); const active = list(overview.tasks).filter(task => { const state = String(task.status ?? task.state ?? '').toLowerCase();
  if (['done','completed','failed','cancelled','canceled','blocked','rejected'].includes(state)) return false; return ['running','active','in_progress','working','building','verifying','assigned'].includes(state) || (task.loop?.phase && task.loop.phase !== 'ended'); }).length;
  $('factory-status').textContent = 'Factory · ' + text(status.factory_model) + ' · ' + active + ' active';
  const lastAct = [...actions.values()].at(-1);
  if ($('loop-fast-val')) $('loop-fast-val').textContent = lastAct ? (lastAct._event === 'action.start' ? 'running ' + text(lastAct.op) : text(lastAct.op) + ' · ' + text(lastAct.status) + (lastAct.latency_ms != null ? ' · ' + lastAct.latency_ms + 'ms' : '')) : 'idle';
  if ($('loop-slow-val')) $('loop-slow-val').textContent = status.busy ? ('working · ' + age(Date.now() - since) + (status.activity ? ' · ' + text(status.activity) : '')) : 'idle';
  if ($('loop-factory-val')) $('loop-factory-val').textContent = active ? (active + ' active') : 'idle (' + list(overview.tasks).length + ' total)';
  const body = object(selectedBody()), state = selectedState(); const owner = {...object(body.owner), ...object(state.owner)};
  renderVitals(); renderMission(); renderActivity(); $('owner-status').textContent = text(body.name ?? body.body) + ' · ' + text(owner.player ?? owner.name) + ' · ' + (owner.online === true ? 'online' : owner.online === false ? 'offline' : 'presence unknown') + ' · away_work ' + text(owner.away_work) + ' · claim ' + text(state.claim ?? body.claim); }
  function renderIdentity() { const status = object(overview.status); const body = selectedBody();
  $('identity-name').textContent = typeof body === 'object' && body ? text(body.name ?? body.body) : 'Helper ' + text(body); const state = selectedState(); const owner = {...object(object(body).owner), ...object(state.owner)};
  fields($('owner-fields'), [['Owner', owner.player ?? owner.name ?? owner.id], ['Online', owner.online], ['Away-work', owner.away_work], ['Claim', state.claim ?? object(body).claim]], false); renderTelemetry(); fields($('identity-fields'), [
  ['Body', typeof status.body === 'object' ? status.body?.body : status.body], ['Adapter', status.adapter], ['Connected', status.connected], ['Busy', status.busy], ['Speaker', status.speaker_model], ['Factory', status.factory_model], ['SHA', status.sha],
  ['Kind', object(body).kind], ['Position', state.pos], ['HP', state.hp ?? state.health], ['Inventory', state.inventory], ['Active task', state.task ?? state.active_task], ['Server', status.server_name], ['Paper', status.paper], ['Version', status.paper_version], ['Flaps', status.flaps] ], true);
  $('identity-json').textContent = json({status: overview.status ?? 'unknown', selected_body: body ?? 'unknown', state, raw_state: overview.state ?? 'unknown'}); const helper = $('helper'); helper.replaceChildren();
  const bodies = list(overview.bodies); const selected = typeof status.body === 'object' ? status.body?.body : status.body; if (!bodies.some(body => body.body === selected)) {
  const option = make('option', selected ? 'Current: ' + text(selected) + ' (not in catalog)' : 'Select a live helper'); option.value = ''; helper.append(option); }
  for (const body of bodies) { if (body.body === undefined || body.body === null) continue; const option = make('option', text(body.name ?? body.body) + ' · ' + text(body.body));
  option.value = String(body.body); option.selected = body.body === selected; helper.append(option); }
  helper.disabled = !bodies.length; } function errorKey(entry) {
  return text(entry.id ?? (text(entry.time) + '|' + json(entry.data ?? entry))); } function updateBadge() {
  const unread = errors.filter(entry => !readErrors.has(errorKey(entry))).length; $('error-badge').textContent = unread ? String(unread) : ''; $('unread-errors').textContent = 'Errors · ' + unread + ' unread';
  $('unread-errors').className = unread ? 'unread' : ''; $('tab-errors').setAttribute('aria-label', 'Errors' + (unread ? ', ' + unread + ' unread' : '')); }
  function addError(entry) { const key = errorKey(entry); if (!errors.some(item => errorKey(item) === key)) errors.push(entry);
  errors = errors.slice(-LIMIT); if (activeTab === 'errors') readErrors.add(key); renderErrors(); updateBadge();
  } function localError(message, hint) { addError({id:'local-' + Date.now() + '-' + Math.random(), time:Date.now(), type:'error', data:{message, hint}});
  } function renderErrors() { const target = $('errors'); rememberDetails(target); target.replaceChildren();
  if (!errors.length) return empty(target, 'No errors reported in this snapshot.'); for (const entry of [...errors].reverse()) { const data = object(entry.data ?? entry);
  const row = make('article', undefined, 'entry'); row.append(make('small', time(entry.time)), make('p', data.message ?? data.error ?? entry, 'text bad')); if (data.hint) row.append(make('p', data.hint, 'text muted'));
  row.append(details('Full diagnostic', entry, 'error:' + errorKey(entry))); target.append(row); } }
  function renderChat() { const target = $('chat-list'); const nearBottom = (target.scrollHeight - target.scrollTop - target.clientHeight) < 80; rememberDetails(target); target.replaceChildren(); const stamp = item => { const value = item.time ?? item.at; const n = new Date(value).getTime(); return Number.isFinite(n) ? n : 0; };
  const chat = [...list(overview.chat)].sort((a, b) => Number.isFinite(a.seq) && Number.isFinite(b.seq) ? a.seq - b.seq : stamp(a) - stamp(b)); const unlinked = [...actions.values()].filter(action => !chat.some(message => action.message_id !== undefined && message.id === action.message_id)).sort((a,b) => stamp(a) - stamp(b)); if (!chat.length && !actions.size) empty(target, 'Ready for a conversation. No messages reported yet.');
  for (const message of chat) { while (unlinked.length && stamp(unlinked[0]) <= stamp(message)) target.append(actionChip(unlinked.shift())); const row = make('article', undefined, 'entry bubble ' + (message.role === 'user' ? 'user' : 'cogent'));
  const header = make('header'); header.append(make('strong', message.role), make('small', time(message.time ?? message.at))); row.append(header, markdown(message.text)); target.append(row);
  for (const action of actions.values()) { if (action.message_id !== undefined && action.message_id === message.id) row.append(actionChip(action)); }
  } for (const action of unlinked) target.append(actionChip(action)); if (nearBottom) target.scrollTop = target.scrollHeight; }
  function actionChip(action) { const state = action.status ?? 'unknown'; const chip = details(text(action.direction) + ' · ' + text(action.op) + ' · ' + text(state) + (action.code !== undefined ? ' · ' + text(action.code) : '') + (action.latency_ms !== undefined ? ' · ' + text(action.latency_ms) + 'ms' : ''), action, 'action:' + action.id);
  chip.className = 'action' + (['rejected','failed','stuck','cancelled'].includes(state) ? ' bad' : ''); chip.title = action.note ?? ''; return chip; }
  function renderRunning() { for (const id of ['coglets','goals','tasks']) rememberDetails($(id)); $('policies').textContent = json(selectedState().policies ?? selectedState().policy ?? 'unknown');
  renderTelemetry(); const coglets = $('coglets'); coglets.replaceChildren(); if (!list(overview.coglets).length) empty(coglets, 'No coglets reported. Health unknown.');
  for (const coglet of list(overview.coglets)) { const row = make('article', undefined, 'entry'); row.append(make('h3', coglet.name), make('p', 'Health: ' + text(coglet.health) + ' · ' + text(coglet.model), 'muted'));
  row.append(make('p', 'Calls ' + text(coglet.calls) + ' · p50 ' + text(coglet.p50_ms) + 'ms · p95 ' + text(coglet.p95_ms) + 'ms', 'muted')); row.append(details('Exact coglet', coglet, 'coglet:' + coglet.name)); coglets.append(row); }
  for (const [key, noun] of [['goals','goals'], ['tasks','tasks']]) { const target = $(key); target.replaceChildren(); if (!list(overview[key]).length) empty(target, 'No ' + noun + ' reported.');
  for (const item of list(overview[key])) { const data = object(item); const row = make('article', undefined, 'entry');
  row.append(make('h3', data.title ?? data.name ?? data.goal ?? data.id ?? item)); row.append(make('p', 'Status: ' + text(data.status ?? data.state), 'muted')); if (data.loop) {
  const loop = make('dl', undefined, 'loop-fields'); const value = object(data.loop); fields(loop, [['Phase', value.phase], ['Worker', value.worker ?? value.worker_id ?? (value.phase === 'work' ? 'active' : 'not active')], ['Verifier', value.verifier ?? value.verifier_id ?? (value.phase === 'verify' ? 'active' : 'not active')]], true); row.append(loop);
  row.append(details('Loop details', data.loop, key + ':' + data.id + ':loop')); } if (data.log_tail !== undefined) row.append(details('Log tail', data.log_tail, key + ':' + data.id + ':log'));
  if (data.verification !== undefined || data.links !== undefined) row.append(details('Verification & links', {verification:data.verification, links:data.links}, key + ':' + data.id + ':verification')); row.append(details('Full ' + (key === 'tasks' ? 'task' : 'goal') + ' · JSON', item, key + ':' + (data.id ?? data.name ?? data.title))); target.append(row); }
  } } function renderMessages() {
  const source = paused ? frozenMessages : messages; const select = $('message-type'); const chosen = select.value;
  const types = [...new Set(source.map(entry => text(entry.type)))].sort(); select.replaceChildren(); const all = make('option', 'All event types'); all.value = ''; select.append(all);
  if (chosen && !types.includes(chosen)) types.push(chosen); for (const type of types) { const option = make('option', type); option.value = type; select.append(option); } select.value = chosen;
  const query = $('message-search').value.toLowerCase(); const category = entry => messageFilter === 'all' || (messageFilter === 'actions' ? entry.type.startsWith('action.') : messageFilter === 'bus' ? entry.type === 'bus' : messageFilter === 'state' ? entry.type === 'state.update' : entry.type === 'error'); const filtered = source.filter(entry => category(entry) && (!chosen || entry.type === chosen) && json(entry).toLowerCase().includes(query));
  $('message-count').textContent = filtered.length + ' / ' + source.length + ' retained events · ' + (paused ? 'paused view; live capture continues' : 'live') + ' · latest ' + LIMIT + ' retained'; const target = $('messages'); rememberDetails(target); target.replaceChildren(); if (!filtered.length) return empty(target, 'No matching events.');
  for (const entry of [...filtered].reverse()) { const row = make('article', undefined, 'entry'); const data = object(entry.data);
  const meta = [data.publisher, data.direction, data.status, data.latency_ms == null ? undefined : text(data.latency_ms) + 'ms'].filter(value => value !== undefined).map(text).join(' · '); row.append(make('small', time(entry.time) + ' · ' + text(entry.id)), details(text(entry.type) + (meta ? ' · ' + meta : ''), entry, 'message:' + (entry.id ?? errorKey(entry)))); target.append(row);
  } } function diagnostics() {
  fields($('diagnostic-fields'), [['Transport', transport], ['Browser elapsed', age(Date.now() - started)], ['Last event age', lastEventAt === null ? null : age(Date.now() - lastEventAt)], ['Snapshots', snapshots], ['Reconnect opens', reconnects], ['Server started', object(overview.status).started_at]], false); $('diagnostic-json').textContent = json({stream:'/api/stream', readyState:stream.readyState, retained_events:messages.length, retained_errors:errors.length, snapshot_count:snapshots}); }
  function renderAll() { renderIdentity(); renderChat(); renderRunning(); renderMessages(); renderErrors(); updateBadge(); } function ingest(event, type) { const payload = JSON.parse(event.data);
  return payload && typeof payload === 'object' && payload.type && Object.prototype.hasOwnProperty.call(payload, 'data') ? payload : {id:event.lastEventId || undefined, type, time:undefined, data:payload}; }
  function snapshot(event) { try { const entry = ingest(event, 'snapshot');
  overview = object(entry.data); voice.seed(overview.chat); messages = list(overview.recent_events).slice(-LIMIT); seen = new Set(messages.filter(item => item.id !== undefined).map(item => String(item.id)));
  errors = []; for (const item of list(overview.errors)) { const normalized = typeof item === 'string' ? {type:'error',data:{message:item}} : item;
  if (!errors.some(previous => errorKey(previous) === errorKey(normalized))) errors.push(normalized); } errors = errors.slice(-LIMIT);
  actions = new Map(); for (const item of messages) { if (item.type === 'action.start' || item.type === 'action.result') recordAction(item);
  } snapshots++; lastEventAt = Date.now(); if (activeTab === 'errors') for (const item of errors) readErrors.add(errorKey(item));
  renderAll(); } catch (error) { localError('Could not read stream snapshot', error.message); } }
  function recordAction(entry) { const data = object(entry.data); const key = data.id ?? entry.id;
  if (key === undefined) return; const outcome = entry.type === 'action.result' ? actionOutcome(data.receipt) : {}; actions.set(key, {...actions.get(key), time:entry.time, ...data, ...outcome, _event:entry.type}); if (actions.size > LIMIT) actions.delete(actions.keys().next().value);
  } function receive(event, type) { try {
  const entry = ingest(event, type); if (entry.id !== undefined && seen.has(String(entry.id))) return; if (entry.id !== undefined) seen.add(String(entry.id));
      // Keep replay protection bounded along with the visible event buffer.
  if (seen.size > LIMIT * 4) seen = new Set(messages.filter(item => item.id !== undefined).map(item => String(item.id))); messages.push(entry); messages = messages.slice(-LIMIT); lastEventAt = Date.now(); const data = object(entry.data);
  switch (entry.type) { case 'state.update': if (data.status !== undefined) overview.status = {...object(overview.status), ...object(data.status)};
  for (const key of ['bodies','state']) if (Object.prototype.hasOwnProperty.call(data, key)) overview[key] = data[key]; if (data.state !== undefined && selectedState().inventory !== undefined) inventoryReading = null; renderIdentity(); renderRunning(); break;
  case 'coglet.status': { const items = list(overview.coglets).filter(item => item.name !== data.name); overview.coglets = [...items, data]; renderRunning(); break;
  } case 'task.update': for (const key of ['tasks','goals']) if (Object.prototype.hasOwnProperty.call(data, key)) overview[key] = data[key]; renderRunning(); break; case 'chat.message': {
  const chat = list(overview.chat); const index = chat.findIndex(item => data.id !== undefined && item.id === data.id); if (index < 0) chat.push(data); else chat[index] = data;
  overview.chat = chat.slice(-LIMIT); renderChat(); voice.reply(data); break; } case 'action.start': case 'action.result': recordAction(entry); renderChat(); break;
  case 'error': addError(entry); break; } if (!paused) renderMessages();
  } catch (error) { localError('Could not read ' + type + ' event', error.message); } } function openTab(name) {
  activeTab = name; for (const tab of document.querySelectorAll('[data-tab]')) { const selected = tab.dataset.tab === name;
  tab.setAttribute('aria-selected', String(selected)); tab.tabIndex = selected ? 0 : -1; $('panel-' + tab.dataset.tab).hidden = !selected; }
  if (name === 'errors') { for (const entry of errors) readErrors.add(errorKey(entry)); updateBadge(); } } for (const tab of document.querySelectorAll('[data-tab]')) {
  tab.addEventListener('click', () => openTab(tab.dataset.tab)); tab.addEventListener('keydown', event => { const tabs = [...document.querySelectorAll('[data-tab]')];
  let next = tabs.indexOf(tab); if (event.key === 'ArrowRight') next = (next + 1) % tabs.length; else if (event.key === 'ArrowLeft') next = (next + tabs.length - 1) % tabs.length;
  else if (event.key === 'Home') next = 0; else if (event.key === 'End') next = tabs.length - 1; else return;
  event.preventDefault(); openTab(tabs[next].dataset.tab); tabs[next].focus(); }); }
  async function post(path, body) { const response = await fetch(path, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)}); const raw = await response.text();
  let result; try { result = raw ? JSON.parse(raw) : {}; } catch (_) { result = {message:raw}; } if (!response.ok || result.error) throw new Error(text(result.error ?? result.message ?? ('HTTP ' + response.status)));
  return result; } for (const name of ['follow','goto','stop','inventory']) $('action-' + name).addEventListener('click', async () => {
  if (actionPending.has(name)) return; const body = selectedId(); actionPending.add(name); renderVitals();
  $('action-notice').textContent = 'Submitting ' + name + '…'; try { if (body === null) throw new Error('Select a live helper first.');
  const result = await post('/api/action', actionRequest(name)); if (selectedId() !== body) return; const outcome = actionOutcome(result); if (['failed','rejected','stuck','cancelled'].includes(outcome.status) || result.ok === false) throw new Error([outcome.status,outcome.code,outcome.note ?? result.message ?? result.reason].filter(Boolean).map(text).join(' · '));
  if (name === 'inventory' && !result.accepted) { const value = result.result ?? result.data ?? result.value ?? result; inventoryReading = {body, at:Date.now(), value:value.inventory ?? value};
  } $('action-notice').textContent = (result.accepted ? 'Action admitted · accepted' : 'Action receipt · ' + text(outcome.status)) + ' · ' + name; } catch (error) { $('action-notice').textContent = error.message; localError('Direct action failed', error.message); }
  finally { actionPending.delete(name); renderVitals(); } }); const narrow = window.matchMedia('(max-width:859px)');
  let drawerOpen = false; function setDrawer(open, restore = true) { drawerOpen = open && narrow.matches;
  document.body.classList.toggle('drawer-open', drawerOpen); $('drawer-open').setAttribute('aria-expanded', String(drawerOpen)); $('helper-drawer').inert = narrow.matches && !drawerOpen;
  $('helper-drawer').setAttribute('role', drawerOpen ? 'dialog' : 'complementary'); if (drawerOpen) $('helper-drawer').setAttribute('aria-modal', 'true'); else $('helper-drawer').removeAttribute('aria-modal');
  $('workspace').inert = drawerOpen; document.querySelector('.telemetry').inert = drawerOpen; if (drawerOpen) $('drawer-close').focus();
  else if (restore && narrow.matches) $('drawer-open').focus(); } $('drawer-open').addEventListener('click', () => setDrawer(true));
  for (const id of ['drawer-close','drawer-scrim']) $(id).addEventListener('click', () => setDrawer(false)); document.addEventListener('keydown', event => { if (!drawerOpen) return;
  if (event.key === 'Escape') { event.preventDefault(); setDrawer(false); } if (event.key === 'Tab') { const nodes = [...$('helper-drawer').querySelectorAll('button:not(:disabled),select:not(:disabled),summary,input,textarea,[tabindex="0"]')];
  const first = nodes[0], last = nodes[nodes.length-1]; if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  } }); narrow.addEventListener('change', () => setDrawer(false, false));
  setDrawer(false, false); $('chat-form').addEventListener('submit', async event => { event.preventDefault();
  const input = $('chat-input'); const message = input.value.trim(); if (!message || inFlight) return; inFlight = true; $('send').disabled = true; $('chat-notice').textContent = 'Sending…';
  voice.interrupt(); try { await post('/api/chat', {text:message}); if (input.value.trim() === message) input.value = '';
  $('chat-notice').textContent = 'Accepted. Waiting for streamed updates.'; } catch (error) { $('chat-notice').textContent = error.message; localError('Chat request failed', error.message); } finally { inFlight = false; $('send').disabled = false; }
  }); $('chat-input').addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); $('chat-form').requestSubmit(); }
  }); $('cancel').addEventListener('click', async () => { $('cancel').disabled = true;
  voice.interrupt(); try { await post('/api/cancel', {}); $('chat-notice').textContent = 'Cancel requested. Waiting for streamed outcome.'; } catch (error) { $('chat-notice').textContent = error.message; localError('Cancel request failed', error.message); } finally { $('cancel').disabled = false; }
  }); $('helper').addEventListener('change', async () => { const selected = $('helper').value;
  if (!selected) return; $('helper').disabled = true; $('helper-notice').textContent = 'Selecting helper…'; try { await post('/api/helper', {body:selected}); $('helper-notice').textContent = 'Selection accepted; identity follows the stream.'; }
  catch (error) { $('helper-notice').textContent = error.message; localError('Helper selection failed', error.message); } finally { renderIdentity(); } });
  $('message-search').addEventListener('input', renderMessages); $('unread-errors').addEventListener('click', () => { openTab('errors'); $('tab-errors').focus(); });
  $('live-activity').addEventListener('click', () => { const open = $('introspection').hidden; openTab('chat'); $('introspection').hidden = !open; $('live-activity').setAttribute('aria-expanded',String(open)); });
  $('loop-fast')?.addEventListener('click', () => openTab('messages')); $('loop-slow')?.addEventListener('click', () => openTab('chat')); $('loop-factory')?.addEventListener('click', () => openTab('running')); for (const chip of document.querySelectorAll('[data-filter]')) chip.addEventListener('click', () => {
  messageFilter = chip.dataset.filter; for (const button of document.querySelectorAll('[data-filter]')) button.setAttribute('aria-pressed', String(button === chip)); renderMessages();
  }); $('message-type').addEventListener('change', renderMessages); $('pause').addEventListener('click', () => {
  paused = !paused; if (paused) frozenMessages = messages.slice(); $('pause').textContent = paused ? 'Resume' : 'Pause'; $('pause').setAttribute('aria-pressed', String(paused)); renderMessages();
});
  // Hydrate server-embedded JSON before opening the live connection.
  const boot = $('cm-boot-snapshot'); if (boot && boot.type === 'application/json' && boot.textContent.trim()) snapshot({data:boot.textContent}); const stream = new EventSource('/api/stream');
  stream.addEventListener('open', () => { if (opened) reconnects++; opened = true; transport = 'open'; $('transport').textContent = 'Stream open'; $('transport').className = 'tag good';
  }); stream.addEventListener('snapshot', snapshot); for (const type of ['state.update','coglet.status','task.update','chat.message','action.start','action.result','bus']) {
  stream.addEventListener(type, event => receive(event, type)); } stream.addEventListener('error', event => {
    // A named SSE "error" message is application data, not a transport failure.
  if (typeof event.data === 'string' && event.data.length) { receive(event, 'error'); return; } transport = stream.readyState === EventSource.CLOSED ? 'closed' : 'reconnecting'; $('transport').textContent = transport === 'closed' ? 'Stream closed' : 'Reconnecting · state may be stale';
  $('transport').className = 'tag bad'; }); window.addEventListener('pagehide', () => stream.close());
  renderAll(); diagnostics(); setInterval(() => { diagnostics(); renderTelemetry(); }, 1000); })();
</script>
</body>
</html>`;