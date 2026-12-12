// Self-contained sidecar. All server-provided content is rendered as text.
import {mountVoice} from './voice-ui.mjs';
import {mountDuplex,micMeter} from './duplex-ui.mjs';
import {DuplexSpeech} from '../voice-companion/duplex.mjs';
import {VoiceTurns} from '../voice-companion/turns.mjs';
import {projectWatchdog} from './watchdog-status.mjs';
import { actionOutcome } from './outcome.mjs';
import { projectWork, orderWork } from './work.mjs';
import { styles } from './ui-styles.mjs';
import { telemetryHTML, loopsHTML, missionHTML, telemetryScript, diagnosticsScript, actionEventsScript } from './ui-telemetry.mjs';
import { settingsHTML, identityScript, drawerScript, helperEventsScript } from './ui-settings.mjs';
import { chatHTML, markdownScript, chatScript, chatEventsScript } from './ui-chat.mjs';
import { runningHTML, runningScript } from './ui-running.mjs';
import { messagesHTML, errorsScript, messagesScript, messageEventsScript } from './ui-messages.mjs';
import { domScript, detailsScript } from './ui-dom.mjs';
import { modelsHTML, modelsStyles, modelsScript } from './ui-models.mjs';
import {mountInspector} from './inspector.mjs';
const deckHTML = native => String.raw`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="dark">
  <title>CraftMax · Command Deck</title>
  <style>
${styles}${native ? "" : modelsStyles}  </style>
</head>
<body>
<main class="sidecar">
${telemetryHTML}${settingsHTML(native)}  <div id="workspace" class="workspace">
${loopsHTML}${missionHTML}  <div id="dock-toolbar" class="dock-toolbar"><button id="dock-toggle" type="button" aria-controls="inspector-dock" aria-expanded="false">Expand inspector</button><span class="muted">Inspector</span></div>
  <section id="inspector-dock" aria-label="Inspector" hidden>
  <nav role="tablist" aria-label="Inspector views">
    <button id="tab-running" role="tab" aria-selected="false" aria-controls="panel-running" data-tab="running" tabindex="-1">Running</button>
    <button id="tab-messages" role="tab" aria-selected="false" aria-controls="panel-messages" data-tab="messages" tabindex="-1">Messages</button>
    <button id="tab-errors" role="tab" aria-selected="false" aria-controls="panel-errors" data-tab="errors" tabindex="-1">Errors <span id="error-badge" class="badge"></span></button>
    ${native ? "" : `<button id="tab-settings" role="tab" aria-selected="false" aria-controls="panel-settings" data-tab="settings" tabindex="-1">Settings</button>`}
    <button id="tab-vitals" role="tab" aria-selected="false" aria-controls="panel-vitals" data-tab="vitals" tabindex="-1">Helper Vitals</button>
  </nav>
${runningHTML}${messagesHTML}${native ? "" : modelsHTML}
  <section id="panel-vitals" class="panel" role="tabpanel" aria-labelledby="tab-vitals" hidden><section class="vitals" aria-label="Helper Vitals"><h2>Helper Vitals</h2><dl id="vital-fields"></dl><small id="inventory-status">Inventory not synced</small><pre id="inventory">unknown</pre></section></section>
  </section>
  <div id="dock-resizer" role="separator" tabindex="0" aria-label="Resize inspector; Enter to toggle" aria-controls="inspector-dock" aria-orientation="horizontal" aria-valuemin="0" aria-valuemax="480" aria-valuenow="0"></div>
${chatHTML}  </div>
</main>
<script>
  (function () { 'use strict'; const $ = id => document.getElementById(id);
  const voiceMeter = (${micMeter.toString()})({window,node:document.getElementById('voice-level')});
  const voice = (${mountVoice.toString()})({window,document,fetch,meter:voiceMeter,onError:(message,detail)=>localError(message,detail),
    createDuplex:callbacks=>(${mountDuplex.toString()})({window,fetch,meter:voiceMeter,DuplexSpeech:(${DuplexSpeech.toString()}),VoiceTurns:(${VoiceTurns.toString()}),...callbacks})});
  const started = Date.now(); const LIMIT = 600; let overview = {};
  let activeTab = 'chat'; let transport = 'connecting'; let streamStale = false; let lastEventAt = null;
  let snapshots = 0; let reconnects = 0; let opened = false;
  let paused = false; let frozenMessages = []; let messages = [];
  let errors = []; let seen = new Set(); let readErrors = new Set();
  const actionOutcome = ${actionOutcome.toString()};
  const orderWork = ${orderWork.toString()};
  const projectWork = ${projectWork.toString()};
  let actions = new Map(); let inFlight = false; let messageFilter = 'all';
  const inspector = (${mountInspector.toString()})({document,window,onChange:markVisibleErrors});
${[
  domScript, markdownScript, detailsScript,
  telemetryScript, identityScript, errorsScript,
  chatScript, runningScript, messagesScript, diagnosticsScript, native ? "" : modelsScript,
].join('')}  function renderAll() { renderIdentity(); ${native ? "" : "renderModels();"} renderChat(); renderRunning(); renderMessages(); renderErrors(); updateBadge(); } function ingest(event, type) { const payload = JSON.parse(event.data);
  return payload && typeof payload === 'object' && payload.type && Object.prototype.hasOwnProperty.call(payload, 'data') ? payload : {id:event.lastEventId || undefined, type, time:undefined, data:payload}; }
  const projectWatchdog = ${projectWatchdog.toString()};
  function snapshot(event) { try { const entry = ingest(event, 'snapshot');
  observeNativeModels(object(entry.data).status, true);
  ${native ? "" : "observeModels(object(entry.data).status); modelState++;"}
  overview = object(entry.data); projectWatchdog(overview); inventoryEpoch++; inventoryReading = null; voice.seed(overview.chat); messages = list(overview.recent_events).slice(-LIMIT); seen = new Set(messages.filter(item => item.id !== undefined).map(item => String(item.id)));
  errors = []; for (const item of list(overview.errors)) { const normalized = typeof item === 'string' ? {type:'error',data:{message:item}} : item;
  if (!errors.some(previous => errorKey(previous) === errorKey(normalized))) errors.push(normalized); } errors = errors.slice(-LIMIT);
  actions = new Map(); for (const item of messages) { if (item.type === 'action.start' || item.type === 'action.result') recordAction(item);
  } streamStale = false; snapshots++; lastEventAt = Date.now(); markVisibleErrors();
  renderAll(); } catch (error) { localError('Could not read stream snapshot', error.message); } }
  function recordAction(entry) { const data = object(entry.data); const key = data.id ?? entry.id;
  if (key === undefined) return; const outcome = entry.type === 'action.result' ? actionOutcome(data.receipt) : {}; const previous = actions.get(key); actions.delete(key); actions.set(key, {...previous, time:entry.time, ...data, started:previous?.started ?? data.started ?? previous?.time ?? entry.time, ...outcome, _event:entry.type}); if (actions.size > LIMIT) actions.delete(actions.keys().next().value);
  }
  let dirty = 0, rafId = 0;
  function flushRender() {
    rafId = 0; const d = dirty; dirty = 0;
    if (d & 1) { renderIdentity(); ${native ? "" : "renderModels();"} }
    if (d & 2) renderRunning();
    if (d & 4) renderChat();
    if (d & 8) renderTelemetry();
    if ((d & 16) && !paused && !$('panel-messages').hidden) renderMessages();
  }
  function scheduleRender(bits) {
    dirty |= bits;
    if (rafId) return;
    if (typeof requestAnimationFrame === 'function') rafId = requestAnimationFrame(flushRender);
    else flushRender();
  }
  function receive(event, type) { try {
  const entry = ingest(event, type); if (entry.id !== undefined && seen.has(String(entry.id))) return; if (entry.id !== undefined) seen.add(String(entry.id));
      // Keep replay protection bounded along with the visible event buffer.
  if (seen.size > LIMIT * 4) seen = new Set(messages.filter(item => item.id !== undefined).map(item => String(item.id))); messages.push(entry); messages = messages.slice(-LIMIT); lastEventAt = Date.now(); const data = object(entry.data);
  switch (entry.type) { case 'state.update': { const previousBody = selectedId(); if (data.status !== undefined) {observeNativeModels(data.status); ${native ? "" : "observeModels(data.status); modelState++;"} overview.status = {...object(overview.status), ...object(data.status)};}
  for (const key of ['bodies','state']) if (Object.prototype.hasOwnProperty.call(data, key)) overview[key] = data[key]; projectWatchdog(overview); if (selectedId() !== previousBody || (data.state !== undefined && selectedState().inventory !== undefined)) { inventoryEpoch++; inventoryReading = null; } scheduleRender(1 | 2 | 4 | 8); break; }
  case 'coglet.status': { const items = list(overview.coglets).filter(item => item.name !== data.name); overview.coglets = [...items, data]; scheduleRender(2); break;
  } case 'task.update': for (const key of ['tasks','goals']) if (Object.prototype.hasOwnProperty.call(data, key)) overview[key] = data[key]; scheduleRender(2 | 8); break; case 'chat.message': {
  const chat = list(overview.chat); const index = chat.findIndex(item => data.id !== undefined && item.id === data.id); if (index < 0) chat.push(data); else chat[index] = data;
  overview.chat = chat.slice(-LIMIT); scheduleRender(4 | 8); voice.reply(data); break; } case 'action.start': case 'action.result':
  if(entry.type==='action.start')projectWatchdog(overview,entry.type,data);
  recordAction(entry); if (data.progress) overview.progress = data.progress; scheduleRender(4 | 8); break;
  case 'watchdog.clear': case 'watchdog.stall': projectWatchdog(overview,entry.type,data); scheduleRender(8); break;
  case 'presence.update': overview.presence=data; scheduleRender(4 | 8); break;
  case 'hud.update': overview.status = {...object(overview.status),hud:data.text,hud_source:data.source,hud_mood:data.mood}; scheduleRender(4 | 8); break;
  case 'error': addError(entry); break; } if (!paused) scheduleRender(16);
  } catch (error) { localError('Could not read ' + type + ' event', error.message); } } function openTab(name) {
  ${native ? "" : "if(name === 'settings')loadModels();"}
  if (name === 'chat') { inspector.setCollapsed(true); $('chat-input').focus(); return; }
  activeTab = name; for (const tab of document.querySelectorAll('[data-tab]')) { const selected = tab.dataset.tab === name;
  tab.setAttribute('aria-selected', String(selected)); tab.tabIndex = selected ? 0 : -1; $('panel-' + tab.dataset.tab).hidden = !selected; }
  inspector.setCollapsed(false); if (name === 'messages') renderMessages(); } for (const tab of document.querySelectorAll('[data-tab]')) {
  tab.addEventListener('click', () => openTab(tab.dataset.tab)); tab.addEventListener('keydown', event => { const tabs = [...document.querySelectorAll('[data-tab]')];
  let next = tabs.indexOf(tab); if (event.key === 'ArrowRight') next = (next + 1) % tabs.length; else if (event.key === 'ArrowLeft') next = (next + tabs.length - 1) % tabs.length;
  else if (event.key === 'Home') next = 0; else if (event.key === 'End') next = tabs.length - 1; else return;
  event.preventDefault(); openTab(tabs[next].dataset.tab); tabs[next].focus(); }); }
  async function post(path, body) { const signal = AbortSignal.timeout(65000); try { const response = await fetch(path, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body), signal}); const raw = await response.text();
  let result; try { result = raw ? JSON.parse(raw) : {}; } catch (_) { result = {message:raw}; } if (!response.ok || result.error) throw new Error(text(result.error ?? result.message ?? ('HTTP ' + response.status)));
  return result; } catch (error) { if (signal.aborted) throw new Error('Request timed out; outcome unknown'); throw error; } } ${actionEventsScript}${drawerScript}${chatEventsScript}${helperEventsScript}  $('message-search').addEventListener('input', renderMessages); $('unread-errors').addEventListener('click', () => { openTab('errors'); $('tab-errors').focus(); });
  $('live-activity').addEventListener('click', () => { const open = $('introspection').hidden; openTab('chat'); $('introspection').hidden = !open; $('live-activity').setAttribute('aria-expanded',String(open)); });
  $('loop-fast')?.addEventListener('click', () => openTab('messages')); $('loop-slow')?.addEventListener('click', () => openTab('chat')); $('loop-factory')?.addEventListener('click', () => openTab('running')); ${messageEventsScript}  // Hydrate server-embedded JSON before opening the live connection.
  openTab('running'); inspector.setCollapsed(true);
  const boot = $('cm-boot-snapshot'); if (boot && boot.type === 'application/json' && boot.textContent.trim()) snapshot({data:boot.textContent}); const stream = new EventSource('/api/stream');
  stream.addEventListener('open', () => { if (opened) reconnects++; opened = true; transport = 'open'; $('transport').textContent = 'Stream open'; $('transport').className = 'tag good';
  }); stream.addEventListener('snapshot', snapshot); for (const type of ['state.update','coglet.status','task.update','chat.message','action.start','action.result','hud.update','presence.update','watchdog.stall','watchdog.clear','bus']) {
  stream.addEventListener(type, event => receive(event, type)); } stream.addEventListener('error', event => {
    // A named SSE "error" message is application data, not a transport failure.
  if (typeof event.data === 'string' && event.data.length) { receive(event, 'error'); return; } transport = stream.readyState === EventSource.CLOSED ? 'closed' : 'reconnecting'; $('transport').textContent = transport === 'closed' ? 'Stream closed' : 'Reconnecting · state may be stale';
  $('transport').className = 'tag bad'; streamStale = true; renderAll(); }); window.addEventListener('pagehide', () => stream.close());
  renderAll(); diagnostics(); setInterval(() => { diagnostics(); renderTelemetry(); if ([...actions.values()].some(action => action._event === 'action.start' || ['running','started','accepted','admitted'].includes(action.status))) renderChat(); }, 1000); })();
</script>
</body>
</html>`;
export const sidecarHTML = deckHTML(false);
export const nativeSidecarHTML = deckHTML(true);
