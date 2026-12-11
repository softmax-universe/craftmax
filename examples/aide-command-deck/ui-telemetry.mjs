// Live telemetry, selected-helper projections, vitals and direct actions.
// Pure source fragments: ui.mjs composes scripts in one browser IIFE.
// Browser names resolve in that shared scope, not in this server module.

export const telemetryHTML = String.raw`  <header class="telemetry" aria-label="Live telemetry">
    <div class="row spread"><h1>CraftMax <span class="muted">/ Command Deck</span></h1><div class="row"><button id="drawer-open" type="button" aria-controls="helper-drawer" aria-expanded="false">Helper &amp; controls</button><span id="paper-status" class="tag">Paper unknown</span><span id="mode" class="tag">Mode unknown</span><span id="flaps" class="tag">Flaps unknown</span><span id="transport" class="tag">Connecting</span><button id="unread-errors" type="button">Errors · 0 unread</button></div></div>
    <div class="meta-row"><p id="speaker-status">Speaker unknown</p><p id="factory-status">Factory unknown</p><p id="owner-status">Helper / owner unknown</p><span id="hud-status" class="tag">HUD · clear</span><button id="copy-trace" type="button">Copy trace</button><span id="trace-status" role="status"></span></div>
    <p id="watchdog-status" role="status" hidden></p>
    <details id="trace-fallback" hidden><summary>Session trace (select and copy)</summary><pre id="trace-text" tabindex="0"></pre></details>
  </header>
`;

export const loopsHTML = String.raw`  <div id="loop-strip" class="loop-strip" aria-label="Execution loops">
    <button type="button" class="loop-cell" data-loop="fast" id="loop-fast"><span class="loop-dot"></span><span class="loop-k">Fast</span><span class="loop-v" id="loop-fast-val">idle</span></button>
    <button type="button" class="loop-cell" data-loop="slow" id="loop-slow"><span class="loop-dot"></span><span class="loop-k">Slow</span><span class="loop-v" id="loop-slow-val">idle</span><span id="loop-progress" class="slow-progress" hidden><progress id="loop-progress-bar" max="100" value="0" aria-label="Slow loop blocks changed"></progress><span id="loop-progress-text"></span></span></button>
    <button type="button" class="loop-cell" data-loop="factory" id="loop-factory"><span class="loop-dot"></span><span class="loop-k">Factory</span><span class="loop-v" id="loop-factory-val">0 active</span></button>
  </div>
`;

export const missionHTML = String.raw`  <section id="mission-strip" aria-label="Current mission" aria-live="polite"><div><small>Current Task</small><p id="current-task">No current task reported</p></div><div><small>Active Goal</small><p id="active-goal">No active goal reported</p></div><div id="mission-progress" class="slow-progress" hidden><small>Slow</small><progress id="mission-progress-bar" max="100" value="0" aria-label="Slow loop blocks changed"></progress><span id="mission-progress-text"></span></div><button type="button" id="live-activity" aria-expanded="false" aria-controls="introspection" hidden>Live activity</button></section>
`;

export const telemetryScript = String.raw`function selectedBody() { const statusBody = object(overview.status).body;
  const id = typeof statusBody === 'object' ? statusBody?.body : statusBody; return list(overview.bodies).find(body => body.body === id) ?? statusBody; }
  function selectedState() { const state = object(overview.state); const body = object(overview.status).body;
  const id = typeof body === 'object' ? body?.body : body; if (!Array.isArray(state.bodies)) return state.body && state.body !== id ? {} : object(state.data ?? state); const reading = object(state.bodies.find(item => item.body === id) ?? (id == null && state.bodies.length === 1 ? state.bodies[0] : undefined));
  return object(reading.data ?? reading); } const actionPending = new Set();
  let inventoryReading = null; let inventoryEpoch = 0; const selectedId = () => object(overview.status).body?.body ?? object(overview.status).body ?? null; function position(value) {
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
  const work = projectWork(overview, [...actions.values()], Date.now(), !streamStale);
  for (const [id,label] of [['current-task',work.task],['active-goal',work.goal]]) { $(id).textContent = label; $(id).title = label; }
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
  } function actionLoop(action) {
  const publisher = typeof action.publisher === 'string' ? action.publisher : '';
  // A builder's primitives remain Factory work, even when they are reflex-sized.
  if (publisher.startsWith('factory/builder/')) return 'factory';
  if (/(?:^|\/)(?:speaker|slow[-_]loop)(?:\/|$)/i.test(publisher)) return 'slow';
  const op = String(action.op ?? '').replace(/^mc_/, 'mc.');
  // Only known direct reflexes/reads qualify as Fast. Composites and unknown
  // mutations (including future aliases) must never inherit the Fast label.
  return ['mc.follow','mc.goto','mc.stop','mc.query','mc.look'].includes(op) ? 'fast' : 'slow';
  } function renderProgress() { const p = object(overview.progress), known = Number.isFinite(p.pct) && Number.isFinite(p.done) && Number.isFinite(p.total);
  for (const prefix of ['loop','mission']) { const container = $(prefix+'-progress'), bar = $(prefix+'-progress-bar'); container.hidden = !p.label; bar.hidden = !known; bar.value = known ? Math.max(0,Math.min(100,p.pct)) : 0;
  $(prefix+'-progress-text').textContent = text(p.label) + ' · ' + (known ? p.pct+'% · '+p.done+'/'+p.total : 'progress unknown') + ' ' + text(p.unit) + (p.active ? ' · active' : ' · last receipt'); }
  } function renderTelemetry() { const status = object(overview.status); renderProgress();
  const presence=overview.presence;
  $('hud-status').textContent = 'HUD · ' + (status.hud_source==='voice' ? status.hud : (presence ? presence.label || 'clear' : status.hud || 'clear'));
  $('hud-status').dataset.mood=status.hud_source==='voice'?'listening':presence?.mood ?? 'idle';
  $('hud-status').title=presence?.detail || '';
  $('watchdog-status').hidden = !status.watchdog;
  $('watchdog-status').textContent = status.watchdog ? 'watchdog.stall · ' + (status.watchdog.paused ? 'Paused: no net progress' : 'Stalled: pause unconfirmed') : '';
  const mode = text(status.mode ?? status.adapter); $('mode').textContent = /aide/i.test(mode) ? 'AIDE 2' : /native/i.test(mode) ? 'Native' : 'Mode ' + mode; $('paper-status').textContent = 'Paper ' + text(status.paper_version) + ' · ' + (status.connected === true ? 'connected' : status.connected === false ? 'disconnected' : 'unknown');
  $('paper-status').className = 'tag ' + (status.connected === true ? 'good' : 'bad'); $('flaps').textContent = 'Flaps ' + text(status.flaps); const since = status.started_at == null ? NaN : new Date(status.started_at).getTime();
  $('speaker-status').textContent = 'Speaker · ' + text(status.speaker_model) + ' · ' + (status.busy ? 'active · ' + age(Date.now() - since) : status.busy === false ? 'idle' : 'activity unknown') + (status.activity ? ' · ' + text(status.activity) : ''); const active = projectWork(overview, [...actions.values()], Date.now(), !streamStale).activeCount;
  $('factory-status').textContent = 'Factory · ' + text(status.factory_model) + ' · ' + active + ' active';
  const work = projectWork(overview, [...actions.values()], Date.now(), !streamStale);
  const latest = {}, lanes = {fast:[],slow:[],factory:[]};
  for (const action of actions.values()) {
    // Older controller receipts have no publisher: retain their native-work projection.
    const loop = action.source === 'controller' && !action.publisher ? 'fast' : actionLoop(action);
    const body = action.body ?? action.args?.body; if (body != null && body !== selectedId()) continue;
    lanes[loop].push(action); latest[loop] = action;
  }
  const activity = (loop) => { const action = latest[loop];
    const projection = projectWork({...overview, ...(loop === 'fast' ? {} : {status:{...status,busy:false},state:{}})},
      [...lanes[loop], ...[...actions.values()].filter(item => item.op === 'mc.stop' && item.status === 'done' && !lanes[loop].includes(item))], Date.now(), !streamStale);
    if (!action) return loop === 'fast' ? (projection.fast.startsWith('Last reported · ') ? 'idle' : projection.fast) : '';
    if (action.source === 'controller' || projection.fast.startsWith('Controller · ')) return projection.fast;
    const at = new Date(action.time ?? action.started).getTime();
    const live = !streamStale && status.connected !== false && (action.time == null || (Date.now() >= at && Date.now() - at < 30000));
    const scoped = (action.body ?? action.args?.body) != null;
    return action._event === 'action.start'
      ? (live && (!scoped || projection.fast === 'running ' + action.op) ? 'running ' : 'Last reported · ') + text(action.op)
      : text(action.op) + ' · ' + text(action.status) + (action.latency_ms != null ? ' · ' + action.latency_ms + 'ms' : '');
  };
  if ($('loop-fast-val')) $('loop-fast-val').textContent = activity('fast') || 'idle';
  if ($('loop-slow-val')) $('loop-slow-val').textContent = [work.slow !== 'idle' ? work.slow + (!streamStale && status.busy ? ' · working · ' + age(Date.now() - since) : '') : '', activity('slow')].filter(Boolean).join(' · ') || 'idle';
  if ($('loop-factory-val')) $('loop-factory-val').textContent = (active ? (active + ' active') : 'idle (' + list(overview.tasks).length + ' total)') + (latest.factory ? ' · ' + activity('factory') : '');
  const body = object(selectedBody()), state = selectedState(); const owner = {...object(body.owner), ...object(state.owner)};
  renderVitals(); renderMission(); renderActivity(); $('owner-status').textContent = text(body.name ?? body.body) + ' · ' + text(owner.player ?? owner.name) + ' · ' + text(body.play_profile ?? status.play_profile) + ' · ' + (owner.online === true ? 'online' : owner.online === false ? 'offline' : 'presence unknown') + ' · away_work ' + text(owner.away_work) + ' · claim ' + text(state.claim ?? body.claim); }
`;

export const diagnosticsScript = String.raw`function diagnostics() {
  fields($('diagnostic-fields'), [['Transport', transport], ['Browser elapsed', age(Date.now() - started)], ['Last event age', lastEventAt === null ? null : age(Date.now() - lastEventAt)], ['Snapshots', snapshots], ['Reconnect opens', reconnects], ['Server started', object(overview.status).started_at]], false); $('diagnostic-json').textContent = json({stream:'/api/stream', readyState:stream.readyState, retained_events:messages.length, retained_errors:errors.length, snapshot_count:snapshots}); }
`;

export const actionEventsScript = String.raw`$('copy-trace').addEventListener('click', async () => {
  const button=$('copy-trace'); button.disabled=true; $('trace-status').textContent='Fetching trace…';
  try {
    const response=await fetch('/api/trace?format=md',{method:'GET',cache:'no-store'});
    if(!response.ok)throw new Error('Trace request failed ('+response.status+')');
    const trace=await response.text();
    try { await navigator.clipboard.writeText(trace); $('trace-status').textContent='Trace copied'; $('trace-fallback').hidden=true; }
    catch (_) { $('trace-text').textContent=trace; $('trace-fallback').hidden=false; $('trace-fallback').open=true; $('trace-status').textContent='Clipboard unavailable · select and copy below'; }
  } catch(error) { $('trace-status').textContent=error.message; }
  finally { button.disabled=false; }
});
for (const name of ['follow','goto','stop','inventory']) $('action-' + name).addEventListener('click', async () => {
  if (actionPending.has(name)) return; const body = selectedId(), epoch = inventoryEpoch; actionPending.add(name); renderVitals();
  $('action-notice').textContent = 'Submitting ' + name + '…'; try { if (body === null) throw new Error('Select a live helper first.');
  const result = await post('/api/action', actionRequest(name)); if (selectedId() !== body) return; const outcome = actionOutcome(result); if (['failed','rejected','stuck','cancelled'].includes(outcome.status) || result.ok === false) throw new Error([outcome.status,outcome.code,outcome.note ?? result.message ?? result.reason].filter(Boolean).map(text).join(' · '));
  if (name === 'inventory' && !result.accepted && epoch !== inventoryEpoch) { $('action-notice').textContent = 'Inventory query superseded by newer state'; return; } if (name === 'inventory' && !result.accepted) { const value = result.result ?? result.data ?? result.value ?? result; inventoryReading = {body, at:Date.now(), value:value.inventory ?? value};
  } $('action-notice').textContent = (result.accepted ? 'Action admitted · accepted' : 'Action receipt · ' + text(outcome.status)) + ' · ' + name; } catch (error) { $('action-notice').textContent = error.message; localError('Direct action failed', error.message); }
  finally { actionPending.delete(name); renderVitals(); } }); `;