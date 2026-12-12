import { projectWatchdog } from './watchdog-status.mjs';
import { nativeModelsHTML, nativeModelsScript } from './ui-native-models.mjs';
// The sidecar serves a self-contained page. Dynamic content uses text-only DOM APIs.
import { mountVoice } from './voice-ui.mjs';
import { mountDuplex, micMeter } from './duplex-ui.mjs';
import { DuplexSpeech } from '../voice-companion/duplex.mjs';
import { VoiceTurns } from '../voice-companion/turns.mjs';
import { actionOutcome } from './outcome.mjs';
import { projectWork, orderWork } from './work.mjs';
import { styles } from './ui-styles.mjs';
import { shellHTML, shellScript } from './ui-telemetry.mjs';
import { vitalsHTML, vitalsScript } from './ui-settings.mjs';
import { chatHTML, markdownScript, chatScript } from './ui-chat.mjs';
import { diagnosticsHTML, diagnosticsScript } from './ui-messages.mjs';
import { domScript, detailsScript } from './ui-dom.mjs';
import { modelsHTML, modelsStyles, modelsScript } from './ui-models.mjs';
import { rackHTML, rackScript } from './ui-running.mjs';
import { buildScript } from './ui-build.mjs';
import { busScript } from './ui-bus.mjs';
import { memoryScript } from './ui-memory.mjs';
import { timelineScript } from './ui-timeline.mjs';

const deckHTML = native => `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<title>CraftMax · Flightdeck</title><style>${styles}${modelsStyles}</style></head>
<body><main class="flightdeck">
${shellHTML}
<div id="workspace">
<section id="conversation" aria-label="Live chat">${vitalsHTML}${chatHTML}</section>
<div id="splitter" role="separator" tabindex="0" aria-label="Resize chat column"
  aria-orientation="vertical" aria-controls="conversation instrument-rack"
  aria-valuemin="35" aria-valuemax="65" aria-valuenow="50"></div>
${rackHTML}
</div>
${diagnosticsHTML}
<section id="settings-popover" class="popover" role="dialog" aria-label="Settings" hidden>
<button id="settings-close" class="popover-close" type="button" aria-label="Close settings">×</button>${native ? nativeModelsHTML : modelsHTML}</section>
</main>
<script>
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const LIMIT = 600;
  let overview = {}, messages = [], errors = [], seen = new Set();
  let streamStale = false, transport = 'Connecting', lastEventAt = null, snapshots = 0;
  let actions = new Map();
  let mirrorAt = 0, mirrorTurn;
  const actionOutcome = ${actionOutcome.toString()};
  const orderWork = ${orderWork.toString()}, projectWork = ${projectWork.toString()};
  ${domScript}${detailsScript}
  const micButton = $('voice-record');
  const prewarmTimes = new Map();
  async function voiceFetch(path, options) {
    const body = selectedId(), response = await fetch(path, options);
    if (path === '/api/voice/prewarm' && response.ok && body != null) prewarmTimes.set(body,Date.now());
    return response;
  }
  // mountVoice owns the button text. The meter only writes a CSS custom property.
  const voiceMeter = (${micMeter.toString()})({window,node:{
    set value(level) { for (const button of [micButton,$('voice-mic-mute')]) button.style.setProperty('--mic', (level * 100) + '%'); }
  }});
  const voice = (${mountVoice.toString()})({window,document,fetch:voiceFetch,meter:voiceMeter,
    onError: (message, detail) => { localError(message, detail); syncVoice(); },
    createDuplex: callbacks => (${mountDuplex.toString()})({window,fetch:voiceFetch,meter:voiceMeter,
      DuplexSpeech: (${DuplexSpeech.toString()}), VoiceTurns: (${VoiceTurns.toString()}),
      getHelpers: () => list(overview.bodies), ...callbacks,
      onStop: () => { callbacks.onStop(); syncVoice(); }})
  });
  ${markdownScript}${native ? nativeModelsScript : modelsScript}${diagnosticsScript}${vitalsScript}
  ${shellScript}${chatScript}${rackScript}${buildScript}${busScript}${memoryScript}${timelineScript}
  async function post(path, body) {
    const signal = AbortSignal.timeout(65000);
    try {
      const response = await fetch(path, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body), signal});
      const raw = await response.text();
      let result;
      try { result = raw ? JSON.parse(raw) : {}; } catch (_) { result = {message:raw}; }
      if (!response.ok || result.error) throw Error(result.error ?? result.message ?? ('HTTP ' + response.status));
      return result;
    } catch (error) {
      if (signal.aborted) throw Error('Request timed out · outcome unknown');
      throw error;
    }
  }
  const render = () => {
    renderIdentity(); renderModels(); syncVoice(); renderChat(); renderRack(); renderDiagnostics();
  };
  let scheduled = false;
  function scheduleRender() {
    if (scheduled) return;
    scheduled = true;
    const flush = () => { scheduled = false; render(); };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(flush);
    else flush();
  }
  function ingest(event, type) {
    const value = JSON.parse(event.data);
    return value?.type && Object.hasOwn(value, 'data') ? value : {id:event.lastEventId || undefined,type,data:value};
  }
  function recordAction(entry) {
    const data = object(entry.data), id = data.id ?? entry.id;
    if (id == null) return;
    const previous = actions.get(id);
    const outcome = entry.type === 'action.result' ? actionOutcome(data.receipt ?? data) : {};
    actions.set(id, {...previous, time:previous?.time ?? entry.time, ...data, ...outcome,
      id, first_event:previous?.first_event ?? entry.id, _event:entry.type});
    if (actions.size > LIMIT) actions.delete(actions.keys().next().value);
  }
  const projectWatchdog = ${projectWatchdog.toString()};
  function snapshot(event) {
    try {
      const value = object(ingest(event, 'snapshot').data);
      ${native ? 'observeNativeModels(value.status,true);' : 'observeModels(value.status); modelState++;'}
      overview = value; projectWatchdog(overview); invalidateInventory();
      voice.seed(list(value.chat).filter(message => message.role !== 'thought' && message.type !== 'chat.thought'));
      messages = []; for (const entry of list(value.recent_events)) appendFeed(messages,entry);
      seen = new Set(messages.filter(item => item.id != null).map(item => String(item.id)));
      mergeErrors(list(value.errors));
      actions = new Map();
      for (const entry of messages) if (entry.type === 'action.start' || entry.type === 'action.result') recordAction(entry);
      snapshots++; lastEventAt = Date.now(); streamStale = false; clearMirror();
      seedPlans(value.build_plan);
      render();
      refreshInstruments();
    } catch (error) { localError('Could not read stream snapshot', error.message); }
  }
  function receive(event, type) {
    try {
      const entry = ingest(event, type), data = object(entry.data);
      if (entry.id != null && seen.has(String(entry.id))) return;
      if (entry.id != null) seen.add(String(entry.id));
      appendFeed(messages,entry);
      if (seen.size > LIMIT * 4) seen = new Set(messages.filter(item => item.id != null).map(item => String(item.id)));
      lastEventAt = Date.now();
      switch (entry.type) {
        case 'state.update': {
          const before = selectedId();
          if (data.status !== undefined) {
            ${native ? 'observeNativeModels(data.status);' : 'observeModels(data.status); modelState++;'}
            overview.status = {...object(overview.status), ...object(data.status)};
          }
          for (const key of ['bodies','state','memory','coglets']) if (Object.hasOwn(data,key)) overview[key] = data[key];
          projectWatchdog(overview);
          if (before !== selectedId()) {
            overview.status = {...overview.status,hud:'',hud_source:null,hud_mood:null};
            overview.presence = null; slowData = null;
            invalidateInventory(); refreshInstruments();
          }
          else if (data.state !== undefined && selectedState().inventory !== undefined) invalidateInventory();
          break;
        }
        case 'memory.update': overview.memory = {...data,'memory/timeline':object(overview.memory)['memory/timeline']}; break;
        case 'coglet.status':
          overview.coglets = [...list(overview.coglets).filter(item => item.name !== data.name),data]; break;
        case 'memory.timeline': {
          const {body,...timeline} = data;
          if (typeof body === 'string') overview.memory = {...object(overview.memory),
            [timeline.coglet ?? 'memory/timeline']:{...object(object(overview.memory)[timeline.coglet ?? 'memory/timeline']),[body]:timeline}};
          break;
        }
        case 'native.context': overview.native = data; break;
        case 'task.update':
          for (const key of ['tasks','goals']) if (Object.hasOwn(data,key)) overview[key] = data[key];
          break;
        case 'chat.message': case 'chat.thought': {
          const key = type === 'chat.thought' ? 'thoughts' : 'chat';
          if (type === 'chat.thought') data.role = 'thought';
          const chat = [...list(overview[key])];
          const index = chat.findIndex(item => data.id != null && item.id === data.id);
          if (index < 0) chat.push(data); else chat[index] = data;
          overview[key] = chat.slice(-LIMIT);
          if (type === 'chat.message') {
            if (data.role === 'user') clearMirror();
            voice.reply(data);
            refreshSlow();
          }
          break;
        }
        case 'action.start': projectWatchdog(overview,entry.type,data);
        case 'action.result': recordAction(entry); break;
        case 'watchdog.stall': case 'watchdog.clear': projectWatchdog(overview,entry.type,data); break;
        case 'voxel.delta': applyVoxelDelta(data); break;
        case 'presence.update':
          if (data.body == null || data.body === selectedId()) overview.presence = data;
          break;
        case 'hud.update':
          if (data.body == null || data.body === selectedId())
            overview.status = {...object(overview.status),hud:data.text,hud_source:data.source,hud_mood:data.mood};
          break;
        case 'error': mergeErrors([entry]); break;
      }
      scheduleRender();
    } catch (error) { localError('Could not read ' + type + ' event', error.message); }
  }
  syncVoice();
  const boot = $('cm-boot-snapshot');
  if (boot?.textContent.trim()) snapshot({data:boot.textContent});
  else void refreshSlow();
  const stream = new EventSource('/api/stream');
  stream.addEventListener('open', () => { transport = 'Stream open'; scheduleRender(); });
  stream.addEventListener('snapshot', snapshot);
  for (const type of ['state.update','coglet.status','task.update','native.context','chat.message','chat.thought','action.start','action.result','hud.update','presence.update','watchdog.stall','watchdog.clear','bus','voxel.delta','memory.update','memory.timeline'])
    stream.addEventListener(type, event => receive(event, type));
  stream.addEventListener('error', event => {
    if (typeof event.data === 'string' && event.data.length) return receive(event,'error');
    streamStale = true;
    transport = stream.readyState === EventSource.CLOSED ? 'Stream closed' : 'Reconnecting';
    scheduleRender();
  });
  // macos-ptt partials: display-only composer preview. Never enters messages/chat; cleared on clear, admission, TTL or reconnect.
  function clearMirror() { mirrorAt = 0; mirrorTurn = undefined; $('voice-mirror').hidden = true; $('voice-mirror-text').textContent = ''; }
  stream.addEventListener('voice.hud', event => {
    try {
      const value = JSON.parse(event.data);
      if (value.state === 'clear') { if (!value.turn || value.turn === mirrorTurn || mirrorTurn === undefined) clearMirror(); return; }
      if (!['listening','partial','sending'].includes(value.state)) return;
      mirrorAt = Date.now(); mirrorTurn = value.turn;
      $('voice-mirror-badge').textContent = (value.source === 'macos-ptt' ? 'macos-ptt' : 'voice') + ' · ' + (typeof value.key === 'string' ? value.key.slice(0,8) : '');
      $('voice-mirror-text').textContent = value.state === 'sending' ? 'Sending: ' + (value.text ?? '') : value.state === 'listening' && !value.text ? 'Listening…' : '“' + (value.text ?? '') + '”';
      $('voice-mirror').hidden = false;
    } catch { clearMirror(); }
  });
  window.addEventListener('pagehide', () => stream.close());
  render();
  setInterval(() => { if (mirrorAt && Date.now() - mirrorAt > 3500) clearMirror(); renderDiagnostics(); syncVoice(); refreshSlow(); }, 4000);
})();
</script></body></html>`;

export const sidecarHTML = deckHTML(false);
export const nativeSidecarHTML = deckHTML(true);
