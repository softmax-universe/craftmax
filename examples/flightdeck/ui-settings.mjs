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
  <small id="inventory-status"></small><div id="inventory"></div>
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
  const liveOwner = () => mergeObservedOwner(selectedBody().owner, selectedState().owner);
  function position(value) {
    const p = Array.isArray(value) ? {x:value[0],y:value[1],z:value[2]} : object(value);
    return [p.x,p.y,p.z].every(Number.isFinite) ? {x:p.x,y:p.y,z:p.z} : null;
  }
  const xyz = value => {
    const pos = position(value);
    return pos ? [pos.x,pos.y,pos.z].map(n => Number(n.toFixed(1))).join(' / ') : '—';
  };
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
    const inventory = state.inventory;
    $('inventory').replaceChildren(...(inventory === undefined ? [] : [inspection(inventory)]));
    $('inventory-status').textContent = inventory === undefined ? 'Inventory unavailable' : 'Inventory · live state';
  }
`;
export const spendHTML = `<button id="spend" type="button" aria-controls="spend-popover" aria-expanded="false">$0.00 · 0 tok</button>
<section id="spend-popover" class="popover" role="dialog" aria-label="Session spend" hidden>
<strong>Session spend · estimated USD</strong><p id="spend-summary"></p><div id="spend-breakdown"></div></section>`;
export const spendScript = String.raw`
  function renderSpend() {
    const spend = object(overview.spend), usd = Number(spend.usd ?? 0);
    const tokens = Number(spend.prompt_tokens ?? 0) + Number(spend.completion_tokens ?? 0);
    const compact = tokens >= 1000 ? (tokens / 1000).toFixed(tokens < 10000 ? 1 : 0) + 'k' : String(tokens);
    const label = '$' + usd.toFixed(2) + ' · ' + compact + ' tok';
    $('spend').textContent = label + (spend.unknown_cost_calls || spend.unknown_usage_calls ? ' + ?' : '');
    $('spend-summary').textContent = label + ' · ' + (spend.calls ?? 0) + ' calls' +
      (spend.unknown_cost_calls ? ' · ' + spend.unknown_cost_calls + ' unpriced calls' : '') + (spend.unknown_usage_calls ? ' · missing token usage: ' + spend.unknown_usage_calls : '');
    const groups = [];
    for (const [title, entries] of [['By role',spend.by_role],['By coglet',spend.by_coglet],['By model',spend.by_model]]) {
      const section = document.createElement('section'), heading = document.createElement('h4');
      heading.textContent = title; section.append(heading);
      const rows = Object.entries(object(entries));
      const dl = document.createElement('dl');
      for (const [name, value] of rows) {
        const dt = document.createElement('dt'), dd = document.createElement('dd');
        dt.textContent = name;
        dd.textContent = '$' + Number(value.usd ?? 0).toFixed(4) + ' · ' + (value.calls ?? 0) + ' calls · ' +
          (value.prompt_tokens ?? 0) + ' input / ' + (value.cached_tokens ?? 0) + ' cached / ' + (value.completion_tokens ?? 0) + ' output' +
          (value.unknown_cost_calls ? ' · unpriced: ' + value.unknown_cost_calls : '') + (value.unknown_usage_calls ? ' · missing token usage: ' + value.unknown_usage_calls : '');
        dl.append(dt,dd);
      }
      section.append(dl); groups.push(section);
    }
    $('spend-breakdown').replaceChildren(...groups);
    $('spend').title = $('spend-summary').textContent + '\n' + $('spend-breakdown').textContent;
  }
`;
