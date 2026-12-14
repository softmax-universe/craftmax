export const vitalsHTML = `<div class="filter-strip">
  <div class="row" role="group" aria-label="Chat layers">
    <button id="filter-ops" type="button" aria-pressed="false">Ops</button>
    <button id="filter-tools" type="button" aria-pressed="false">Tools</button>
    <button id="filter-thought" type="button" aria-pressed="false">💭 Thought</button>
    <button id="filter-hud" type="button" aria-pressed="false">HUD</button>
    <button id="filter-scope" type="button" aria-pressed="false">Helper</button>
  </div>
</div>
<p id="watchdog-status" role="status" hidden></p>
<div id="vitals" role="status" aria-label="Helper status"><span id="vital-line"></span><span id="inventory-count" class="badge" hidden></span></div>`;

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
    const state = selectedState(), owner = liveOwner();
    const gaze = owner.snapshot?.looking_at ?? owner.looking_at;
    const point = value => xyz(value).replaceAll(' / ', ',');
    $('vital-line').textContent = [
      (selectedBody().name ?? 'Helper') + ' ' + point(state.pos),
      'You ' + point(owner.pos),
      gaze && [String(gaze.block ?? '').replace(/^minecraft:/,''),point(gaze)].filter(Boolean).join(' '),
      overview.presence?.mood, selectedBody().play_profile ?? overview.status?.play_profile
    ].filter(Boolean).join(' · ');
    const items = list(state.inventory).filter(item => Number(item.count ?? item.amount) > 0);
    const count = items.reduce((sum,item) => sum + Number(item.count ?? item.amount),0);
    $('inventory-count').hidden = count === 0;
    $('inventory-count').textContent = count ? count + ' items' : '';

  }
`;
export const spendHTML = `<button id="spend" type="button" aria-controls="spend-popover" aria-expanded="false">$0.00 · 0 tok</button>
<section id="spend-popover" class="popover" role="dialog" aria-label="Session spend" hidden>
<strong>Session spend · estimated USD</strong><p id="spend-summary"></p><div id="spend-breakdown"></div></section>`;
export const spendScript = String.raw`
  const compactSpendCount = value => {
    const count = Number(value ?? 0);
    return new Intl.NumberFormat('en-US', {notation:'compact',maximumFractionDigits:1}).format(count).toLowerCase();
  };
  function spendCoverage(value) {
    const flags = document.createElement('span');
    flags.className = 'spend-coverage';
    for (const [key, label, short] of [['unknown_cost_calls','unpriced calls','$?'],['unknown_usage_calls','calls missing token usage','tok?']]) {
      if (Number(value[key]) > 0) {
        const flag = document.createElement('span');
        flag.className = 'spend-flag';
        flag.textContent = short + ' ' + value[key];
        flag.title = value[key] + ' ' + label;
        flag.setAttribute('aria-label', flag.title);
        flags.append(flag);
      }
    }
    return flags;
  }
  function renderSpend() {
    const spend = object(overview.spend), usd = Number(spend.usd ?? 0);
    const tokens = Number(spend.prompt_tokens ?? 0) + Number(spend.completion_tokens ?? 0);
    const compact = tokens >= 1000 ? (tokens / 1000).toFixed(tokens < 10000 ? 1 : 0) + 'k' : String(tokens);
    const label = '$' + usd.toFixed(2) + ' · ' + compact + ' tok';
    $('spend').textContent = label + (spend.unknown_cost_calls || spend.unknown_usage_calls ? ' + ?' : '');
    const summary = document.createElement('span');
    summary.textContent = label + ' · ' + Number(spend.calls ?? 0).toLocaleString('en-US') + ' calls';
    $('spend-summary').replaceChildren(summary,spendCoverage(spend));
    const groups = [];
    for (const [title, entries] of [['By role',spend.by_role],['By coglet',spend.by_coglet],['By model',spend.by_model]]) {
      const section = document.createElement('section'), heading = document.createElement('h4');
      heading.textContent = title; section.append(heading);
      const rows = Object.entries(object(entries));
      const table = document.createElement('table'), head = document.createElement('thead'), body = document.createElement('tbody');
      table.className = 'spend-table'; table.setAttribute('aria-label',title);
      const hasFlags = rows.some(([,value]) => Number(value.unknown_cost_calls) > 0 || Number(value.unknown_usage_calls) > 0);
      const header = document.createElement('tr');
      for (const label of ['Name','Cost','Calls','Input','Cached','Output',...(hasFlags ? ['Coverage'] : [])]) {
        const cell = document.createElement('th');
        cell.textContent = label; cell.setAttribute('scope','col'); header.append(cell);
      }
      head.append(header);
      for (const [name, value] of rows) {
        const row = document.createElement('tr'), nameCell = document.createElement('th');
        nameCell.textContent = name; nameCell.title = name; nameCell.setAttribute('scope','row');
        row.append(nameCell);
        for (const [formatted,exact] of [
          ['$' + Number(value.usd ?? 0).toFixed(2),'$' + Number(value.usd ?? 0)],
          [Number(value.calls ?? 0).toLocaleString('en-US'),value.calls ?? 0],
          [compactSpendCount(value.prompt_tokens),value.prompt_tokens ?? 0],
          [compactSpendCount(value.cached_tokens),value.cached_tokens ?? 0],
          [compactSpendCount(value.completion_tokens),value.completion_tokens ?? 0]
        ]) {
          const cell = document.createElement('td');
          cell.textContent = formatted; cell.title = String(exact); row.append(cell);
        }
        if (hasFlags) {
          const cell = document.createElement('td');
          cell.append(spendCoverage(value)); row.append(cell);
        }
        body.append(row);
      }
      table.append(head,body);
      const scroll = document.createElement('div');
      scroll.className = 'spend-table-scroll'; scroll.append(table);
      section.append(scroll); groups.push(section);
    }
    $('spend-breakdown').replaceChildren(...groups);
    $('spend').title = $('spend-summary').textContent + '\n' + $('spend-breakdown').textContent;
  }
`;
