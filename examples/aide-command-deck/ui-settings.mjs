export const vitalsHTML = `<div class="filter-strip">
  <div class="row" role="group" aria-label="Chat layers">
    <button id="filter-ops" type="button" aria-pressed="false">Ops</button>
    <button id="filter-tools" type="button" aria-pressed="false">Tools</button>
    <button id="filter-thought" type="button" aria-pressed="false">💭 Thought</button>
    <button id="filter-hud" type="button" aria-pressed="false">HUD</button>
    <button id="filter-scope" type="button" aria-pressed="false">Helper</button>
  </div>
  <button id="vitals-toggle" class="disclosure" type="button" aria-controls="vitals" aria-expanded="false">Vitals</button>
</div>
<p id="watchdog-status" role="status" hidden></p>
<div id="vitals" hidden>
  <dl id="vital-fields"></dl>
  <div class="row"><button id="action-follow" type="button">Follow</button>
  <button id="action-goto" type="button">Come Here</button>
  <button id="action-inventory" type="button">Sync Inv</button></div>
  <small id="inventory-status"></small><div id="inventory"></div>
  <div id="action-notice" class="notice" role="status"></div>
</div>`;

export const vitalsScript = String.raw`
  function selectedId() {
    const body = overview.status?.body;
    return (typeof body === 'object' ? body?.body : body) ?? null;
  }
  function selectedBody() {
    return list(overview.bodies).find(body => body.body === selectedId()) ?? object(overview.status?.body);
  }
  function stateFor(id) {
    const state = object(overview.state);
    const reading = Array.isArray(state.bodies) ? state.bodies.find(body => body.body === id)
      : state.body && state.body !== id ? null : state;
    return object(reading?.data ?? reading);
  }
  const selectedState = () => stateFor(selectedId());
  const liveOwner = () => ({...object(selectedBody().owner), ...object(selectedState().owner)});
  function position(value) {
    const p = Array.isArray(value) ? {x:value[0],y:value[1],z:value[2]} : object(value);
    return [p.x,p.y,p.z].every(Number.isFinite) ? {x:p.x,y:p.y,z:p.z} : null;
  }
  const xyz = value => {
    const pos = position(value);
    return pos ? [pos.x,pos.y,pos.z].map(n => Number(n.toFixed(1))).join(' / ') : '—';
  };
  let inventoryEpoch = 0, inventoryReading = null;
  const actionPending = new Set();
  function invalidateInventory() { inventoryEpoch++; inventoryReading = null; }
  function actionRequest(name) {
    const owner = liveOwner();
    if (name === 'follow') {
      if (!owner.player || owner.online === false) throw Error('Owner must be known and online');
      return {op:'mc.follow',args:{player:owner.player,dist:3,seconds:60}};
    }
    if (name === 'goto') {
      const pos = position(owner.pos);
      if (!pos || owner.online === false) throw Error('Owner must be online with a known position');
      return {op:'mc.goto',args:pos};
    }
    return {op:'mc.query',args:{what:'inventory'}};
  }
  function checkReceipt(result) {
    const outcome = actionOutcome(result);
    if (result.ok === false || failedStatus(outcome.status))
      throw Error([outcome.status,outcome.code,outcome.note ?? result.message ?? result.reason].filter(Boolean).map(text).join(' · '));
    return outcome;
  }
  function renderVitals() {
    const watchdog = overview.status?.watchdog, label = $('watchdog-status');
    label.hidden = !watchdog;
    label.textContent = watchdog ? (watchdog.paused ? 'Paused: no net progress' : 'Stalled: pause unconfirmed') : '';
    const state = selectedState(), owner = liveOwner(), helper = position(state.pos), target = position(owner.pos);
    const sameWorld = !state.pos?.world || !owner.pos?.world || state.pos.world === owner.pos.world;
    const distance = helper && target && sameWorld ? Math.hypot(helper.x-target.x,helper.y-target.y,helper.z-target.z).toFixed(1) + 'm' : '—';
    const hp = state.hp ?? state.health ?? '—';
    $('vitals-toggle').textContent = hp + ' HP · ' + distance + ' · Vitals';
    if ($('vitals').hidden) return;
    const gaze = owner.snapshot?.looking_at ?? owner.looking_at;
    fields($('vital-fields'), [['Helper XYZ',xyz(state.pos)],['Owner XYZ',xyz(owner.pos)],
      ['Gaze',gaze ? (gaze.block ?? '') + ' ' + xyz(gaze) : '—'],['Mood',overview.presence?.mood],
      ['Play profile',selectedBody().play_profile ?? overview.status?.play_profile]], true);
    const reading = inventoryReading?.body === selectedId() ? inventoryReading : null;
    const inventory = reading?.value ?? state.inventory;
    $('inventory').replaceChildren(...(inventory === undefined ? [] : [inspection(inventory)]));
    $('inventory-status').textContent = reading ? 'Inventory synced · ' + time(reading.at) :
      inventory === undefined ? 'Inventory unavailable' : 'Inventory · live state';
    for (const name of ['follow','goto','inventory']) {
      let unavailable = selectedId() == null;
      try { actionRequest(name); } catch (_) { unavailable = true; }
      $('action-' + name).disabled = unavailable || actionPending.has(name);
    }
  }
  for (const name of ['follow','goto','inventory']) $('action-' + name).addEventListener('click',async () => {
    const body = selectedId(), epoch = inventoryEpoch;
    if (body == null || actionPending.has(name)) return;
    actionPending.add(name); renderVitals();
    try {
      const result = await post('/api/action',actionRequest(name));
      if (body !== selectedId()) return;
      const outcome = checkReceipt(result);
      if (name === 'inventory' && !result.accepted) {
        if (epoch !== inventoryEpoch) { $('action-notice').textContent = 'Inventory query superseded by newer state'; return; }
        const value = result.result ?? result.data ?? result.value ?? result;
        inventoryReading = {body,at:Date.now(),value:value.inventory ?? value};
      }
      $('action-notice').textContent = result.accepted ? 'Action admitted' : 'Receipt · ' + text(outcome.status);
    } catch(error) {
      $('action-notice').textContent = error.message;
      localError('Direct action failed',error.message);
    } finally { actionPending.delete(name); renderVitals(); }
  });
`;
