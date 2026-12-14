export const busScript = String.raw`
  const busCategories = ['all','intent','adapter','presence','errors'];
  const busFilters = new Set(['intent','adapter','errors']);
  let pickedHop, hoverHop, busEntries = [];
  function syncBusFilters() {
    for (const key of busCategories) $('bus-' + key).setAttribute('aria-pressed',String(key === 'all' ? busFilters.size === busCategories.length-1 : busFilters.has(key)));
  }
  syncBusFilters();
  for (const category of busCategories) $('bus-' + category).addEventListener('click',() => {
    if (category === 'all') {
      if (busFilters.size === busCategories.length-1) busFilters.clear();
      else for (const key of busCategories.slice(1)) busFilters.add(key);
    } else if (busFilters.has(category)) busFilters.delete(category); else busFilters.add(category);
    syncBusFilters();
    renderBus();
  });
  function presenceSignature(entry) {
    const event = entry.data?.event;
    if (entry.type !== 'presence.update' && !(entry.type === 'bus' && (event?.type ?? event?.kind) === 'presence.update')) return null;
    // Compare complete payloads, not just mood: owner/body/capacity changes matter.
    const canonical = value => value && typeof value === 'object' ? Array.isArray(value) ? value.map(canonical) :
      Object.fromEntries(Object.keys(value).sort().map(key => [key,canonical(value[key])])) : value;
    return JSON.stringify([entry.type,canonical(entry.data)]);
  }
  function appendFeed(feed,entry) {
    const previous = feed.at(-1), signature = presenceSignature(entry);
    if (signature !== null && previous && signature === presenceSignature(previous)) {
      feed[feed.length-1] = {...entry,_feedKey:previous._feedKey ?? previous.id,
        _repeat:(previous._repeat ?? 1) + 1};
    } else feed.push(entry);
    if (feed.length > LIMIT) feed.shift();
  }
  function ingestBusEntry(entry) {
    if (!['bus','error','action.start','action.result','presence.update'].includes(entry.type)) return;
    const data = object(entry.data), event = object(data.event), params = object(event.params ?? event.payload);
    const body = data.body ?? event.body ?? params.body;
    if ((overview.inspector_since == null || Number(entry.id) > overview.inspector_since) &&
        (entry.inspector_scope == null || entry.inspector_scope === deckInspectorScope()) &&
        (body == null || body === selectedId())) appendFeed(busEntries,entry);
  }
  function busHops() {
    return busEntries.flatMap(entry => {
      if (!['bus','error','action.start','action.result','presence.update'].includes(entry.type)) return [];
      const data = object(entry.data), event = object(data.event), params = object(event.params ?? event.payload);
      const op = params.op ?? params.actuator ?? params.sensor ?? data.op ?? event.type ?? event.kind ?? entry.type;
      const outcome = actionOutcome(data.receipt ?? params);
      const from = data.publisher ?? event.source ?? event.from ?? params.publisher;
      const to = event.to ?? event.target ?? params.target;
      const type = String(event.type ?? event.kind ?? entry.type);
      const tags = [
        /intent|chat\.|speaker|steer|prompt/i.test(type + ' ' + (from ?? '')) && 'intent',
        /^mc[._]|adapter|craftmax\.act|^action\./i.test(op + ' ' + type) ||
          /adapter|bridge/i.test(String(from ?? '')) ? 'adapter' : null,
        /presence|lease|check.?in|owner|hud/i.test(type) && 'presence',
        (entry.type === 'error' || /error|failed|refused/i.test(type) ||
          failedStatus(data.status ?? params.status ?? outcome.status) || params.error) && 'errors'
      ].filter(Boolean);
      const aliases = [event.correlation_id,event.request_id,params.correlation_id,params.request_id,
        data.correlation_id,data.request_id,data.receipt?.request_id,
        entry.type.startsWith('action.') ? data.id : event.id]
        .filter(value => typeof value === 'string' || typeof value === 'number').map(String);
      return [{key:String(entry._feedKey ?? entry.id ?? event.id ?? (type + '|' + entry.time)),entry,op,from,to,tags,aliases}];
    });
  }
  function causalGroup(hops, selected) {
    const ids = new Set(selected?.aliases ?? []), matched = new Set(selected ? [selected.key] : []);
    let size;
    do {
      size = ids.size;
      for (const hop of hops) if (hop.aliases.some(id => ids.has(id))) {
        matched.add(hop.key);
        for (const id of hop.aliases) ids.add(id);
      }
    } while (ids.size !== size);
    return matched;
  }
  // The protocol route remains "paper"; operator-facing labels use "minecraft".
  const displayName = name => name === 'paper' ? 'minecraft' : name;
  const hopButtons = new Map();
  const decoratedHops = new WeakMap();
  function highlightHops(hops) {
    const selected = hops.find(hop => hop.key === (hoverHop ?? pickedHop));
    const matched = causalGroup(hops,selected);
    for (const [key,node] of hopButtons) {
      node.setAttribute('data-correlated',String(matched.has(key)));
      node.setAttribute('aria-pressed',String(key === pickedHop));
    }
  }
  function renderBus() { return retainUI($('bus-body'),paintBus); }
  function paintBus() {
    const status = object(overview.status), coglets = list(overview.coglets);
    const hops = busHops();
    const presenceHop = hops.findLast(hop => hop.tags.includes('presence') && hop.entry.type === 'bus');
    const presenceEvent = presenceHop?.entry.data.event;
    const presence = status.presence ?? overview.presence?.capacity ?? presenceEvent?.params ?? presenceEvent?.payload ?? {};
    const present = presence.present ?? presence.count;
    const limit = presence.limit ?? presence.capacity;
    const held = presence.held ?? presence.held_check_ins ?? presence.held_checkins;
    const latencies = coglets.map(item => item.p95_ms).filter(Number.isFinite);
    const p95 = status.bus_p95_ms ?? (latencies.length ? Math.max(...latencies) : null);
    const latest = hops.findLast(hop => hop.entry.type === 'bus');
    const unhealthy = coglets.filter(item => health(item) !== 'healthy' || item.health === 'projected' && item.available !== true);
    $('bus-toggle').dataset.health = unhealthy.length ? 'error' : 'healthy';
    $('bus-badge').textContent = unhealthy.length ? String(unhealthy.length) : String(coglets.length);
    $('bus-badge').dataset.health = unhealthy.length ? 'error' : 'healthy';
    rackSummary('bus',(coglets.length-unhealthy.length) + '/' + coglets.length + ' healthy' +
      (unhealthy.length ? ' · ' + unhealthy.length + ' unhealthy: ' + unhealthy.map(item => displayName(item.name)).join(', ') : '') + ' · Presence ' +
      (Array.isArray(present) ? present.length : present ?? '—') + '/' + (limit ?? '—') + ' · ' +
      (Array.isArray(held) ? held.length : held ?? '—') + ' held · ' +
      (p95 != null ? (status.bus_p95_ms != null ? 'p95 ' : 'max p95 ') + milliseconds(p95) : 'p95 —') +
      ' · ' + (latest?.op ?? 'Bus idle'));
    renderInspector(coglets,hops);
  }
  function visibleHops(hops) {
    return hops.filter(hop => busFilters.size === busCategories.length-1 || hop.tags.some(tag => busFilters.has(tag)));
  }
  function decorateBusEvents(hops,visible) {
    hopButtons.clear();
    const target = $('bus-waterfall'), rows = target.children;
    if (!visible.length) empty(target,'No matching bus events');
    Array.from(rows).slice(0,visible.length).forEach((row,index) => {
      const hop = visible[visible.length - 1 - index], entry = hop.entry, summary = row.firstChild;
      const ms = entry.data?.event?.ms;
      summary.textContent = [time(entry.time),displayName(hop.from),hop.op,displayName(hop.to),
        Number.isFinite(ms) ? milliseconds(ms) : null,entry._repeat > 1 ? '×' + entry._repeat : null].filter(Boolean).join(' · ');
      row.dataset.tone = hop.tags.includes('errors') ? 'error' : 'neutral';
      if (!decoratedHops.has(summary)) {
        summary.addEventListener('click',() => {
          const key = decoratedHops.get(summary);
          pickedHop = pickedHop === key ? undefined : key;
          highlightHops(busHops());
        });
        summary.addEventListener('pointerenter',() => { hoverHop = decoratedHops.get(summary); highlightHops(busHops()); });
        summary.addEventListener('pointerleave',() => { hoverHop = undefined; highlightHops(busHops()); });
      }
      decoratedHops.set(summary,hop.key);
      hopButtons.set(hop.key,summary);
    });
    highlightHops(hops);
  }
`;
