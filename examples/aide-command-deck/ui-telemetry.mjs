// Live telemetry, selected-helper projections, vitals and direct actions.
// Pure source fragments: ui.mjs composes scripts in one browser IIFE.
// Browser names resolve in that shared scope, not in this server module.

export const telemetryHTML = String.raw`  <header class="telemetry" aria-label="Live telemetry">
    <div class="row spread"><h1>CraftMax <span class="muted">/ Command Deck</span></h1><div class="row"><button id="drawer-open" type="button" aria-controls="helper-drawer" aria-expanded="false">Helper &amp; controls</button><span id="paper-status" class="tag">Paper unknown</span><span id="mode" class="tag">Mode unknown</span><span id="flaps" class="tag">Flaps unknown</span><span id="transport" class="tag">Connecting</span><button id="unread-errors" type="button">Errors · 0 unread</button></div></div>
    <div class="meta-row"><p id="speaker-status">Speaker unknown</p><p id="factory-status">Factory unknown</p><p id="owner-status">Helper / owner unknown</p></div>
  </header>
`;

export const loopsHTML = String.raw`  <div id="loop-strip" class="loop-strip" aria-label="Execution loops">
    <button type="button" class="loop-cell" data-loop="fast" id="loop-fast"><span class="loop-dot"></span><span class="loop-k">Fast</span><span class="loop-v" id="loop-fast-val">idle</span></button>
    <button type="button" class="loop-cell" data-loop="slow" id="loop-slow"><span class="loop-dot"></span><span class="loop-k">Slow</span><span class="loop-v" id="loop-slow-val">idle</span></button>
    <button type="button" class="loop-cell" data-loop="factory" id="loop-factory"><span class="loop-dot"></span><span class="loop-k">Factory</span><span class="loop-v" id="loop-factory-val">0 active</span></button>
  </div>
`;

export const missionHTML = String.raw`  <section id="mission-strip" aria-label="Current mission" aria-live="polite"><div><small>Current Task</small><p id="current-task">No current task reported</p></div><div><small>Active Goal</small><p id="active-goal">No active goal reported</p></div></section>
`;

export const telemetryScript = String.raw`function selectedBody() { const statusBody = object(overview.status).body;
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
  renderVitals(); renderMission(); $('owner-status').textContent = text(body.name ?? body.body) + ' · ' + text(owner.player ?? owner.name) + ' · ' + (owner.online === true ? 'online' : owner.online === false ? 'offline' : 'presence unknown') + ' · away_work ' + text(owner.away_work) + ' · claim ' + text(state.claim ?? body.claim); }
`;

export const diagnosticsScript = String.raw`function diagnostics() {
  fields($('diagnostic-fields'), [['Transport', transport], ['Browser elapsed', age(Date.now() - started)], ['Last event age', lastEventAt === null ? null : age(Date.now() - lastEventAt)], ['Snapshots', snapshots], ['Reconnect opens', reconnects], ['Server started', object(overview.status).started_at]], false); $('diagnostic-json').textContent = json({stream:'/api/stream', readyState:stream.readyState, retained_events:messages.length, retained_errors:errors.length, snapshot_count:snapshots}); }
`;

export const actionEventsScript = String.raw`for (const name of ['follow','goto','stop','inventory']) $('action-' + name).addEventListener('click', async () => {
  if (actionPending.has(name)) return; const body = selectedId(); actionPending.add(name); renderVitals();
  $('action-notice').textContent = 'Submitting ' + name + '…'; try { if (body === null) throw new Error('Select a live helper first.');
  const result = await post('/api/action', actionRequest(name)); if (selectedId() !== body) return; const outcome = actionOutcome(result); if (['failed','rejected','stuck','cancelled'].includes(outcome.status) || result.ok === false) throw new Error([outcome.status,outcome.code,outcome.note ?? result.message ?? result.reason].filter(Boolean).map(text).join(' · '));
  if (name === 'inventory' && !result.accepted) { const value = result.result ?? result.data ?? result.value ?? result; inventoryReading = {body, at:Date.now(), value:value.inventory ?? value};
  } $('action-notice').textContent = (result.accepted ? 'Action admitted · accepted' : 'Action receipt · ' + text(outcome.status)) + ' · ' + name; } catch (error) { $('action-notice').textContent = error.message; localError('Direct action failed', error.message); }
  finally { actionPending.delete(name); renderVitals(); } }); `;
