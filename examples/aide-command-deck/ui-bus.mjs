export const busScript = String.raw`
  const busCategories = ['all','intent','adapter','presence','errors'];
  const busFilters = new Set(['intent','adapter','errors']);
  let pickedCoglet, pickedHop, hoverHop, topologyPaint, busPaint;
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
  function busHops() {
    return messages.flatMap(entry => {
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
  const svg = (tag, attrs = {}) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg',tag);
    for (const [key,value] of Object.entries(attrs)) node.setAttribute(key,String(value));
    return node;
  };
  // Internal route id stays 'paper' (protocol/telemetry compat); operators see 'minecraft'.
  const displayName = name => name === 'paper' ? 'minecraft' : name;
  function cogletClass(item) {
    const kind = String(item.class ?? item.kind ?? item.role ?? item.name).toLowerCase();
    if (/adapter|bridge|(^|[/_-])body($|[/_-])/.test(kind)) return 'Adapter';
    if (/router|bus|events/.test(kind)) return 'Router';
    if (/factory|builder|verifier/.test(kind)) return 'Factory';
    if (/database|memory|blackboard/.test(kind)) return 'Memory';
    return 'Interface';
  }
  const cogletState = item => String(item.health ?? item.status ?? 'unknown').toLowerCase();
  function healthy(item) { return ['healthy','running','ready','ok','connected','active','projected'].includes(cogletState(item)); }
  const cogletTone = item => healthy(item) ? 'healthy' : ['degraded','warning','warn'].includes(cogletState(item)) ? 'warning' : 'error';
  function cogletReason(item) {
    const reason = item.reason ?? item.last_error ?? item.error ?? item.internal?.state?.last_error;
    return typeof reason === 'object' && reason !== null ? String(reason.message ?? reason.code ?? 'Unknown error') : reason == null ? '' : String(reason);
  }
  function renderTopology(coglets,hops,mode) {
    const names = new Set(coglets.map(item => item.name));
    const edges = [...new Map(hops.filter(hop => hop.from !== hop.to && names.has(hop.from) && names.has(hop.to))
      .map(hop => [JSON.stringify([hop.from,hop.to]),[hop.from,hop.to]])).values()];
    const key = JSON.stringify([coglets.map(item => [item.name,cogletClass(item),cogletState(item)]),edges,mode,pickedCoglet]);
    if (key !== topologyPaint) {
      topologyPaint = key;
      const target = $('topology');
      const classes = ['Adapter','Interface','Router','Factory','Memory'];
      const coords = new Map();
      const groups = [];
      let y = 34;
      for (const kind of classes) {
        const nodes = coglets.filter(item => cogletClass(item) === kind);
        if (!nodes.length) continue;
        const group = {kind,nodes,y};
        groups.push(group);
        nodes.forEach((item,index) => coords.set(item.name,[80 + (index%2)*153,y + 18 + Math.floor(index/2)*40]));
        y += 23 + Math.ceil(nodes.length/2)*40;
      }
      const chart = svg('svg',{viewBox:'0 0 320 ' + Math.max(55,y),role:'group','aria-label':mode + ' coglet topology'});
      const caption = svg('text',{x:10,y:19,class:'topology-caption'});
      caption.textContent = mode;
      chart.append(caption);
      for (const [from,to] of edges) {
        const [x1,y1] = coords.get(from),[x2,y2] = coords.get(to);
        chart.append(svg('path',{d:'M ' + x1 + ' ' + y1 + ' C ' + x1 + ' ' + y2 + ', ' + x2 + ' ' + y1 + ', ' + x2 + ' ' + y2,
          class:'topology-edge'}));
      }
      for (const group of groups) {
        const label = svg('text',{x:10,y:group.y,class:'topology-caption'});
        label.textContent = group.kind; chart.append(label);
        for (const item of group.nodes) {
          const [x,nodeY] = coords.get(item.name);
          const node = svg('g',{role:'button',tabindex:0,'aria-label':displayName(item.name),
            'aria-pressed':String(pickedCoglet === item.name),class:'topology-node','data-coglet-name':item.name,'data-health':cogletTone(item)});
          const title = svg('title'); title.textContent = displayName(item.name);
          const name = svg('text',{x:x-56,y:nodeY+4});
          const label = String(displayName(item.name));
          name.textContent = label.length > 20 ? label.slice(0,19) + '…' : label;
          node.append(title,svg('rect',{x:x-70,y:nodeY-9,width:140,height:healthy(item) ? 20 : 35,rx:4,class:'node-card'}),
            svg('circle',{cx:x-63,cy:nodeY+1,r:3,class:'status-dot'}),name);
          if (!healthy(item)) {
            const pill = svg('g',{class:'state-pill'});
            const state = cogletState(item), text = svg('text',{x:x-54,y:nodeY+21});
            text.textContent = state.length > 18 ? state.slice(0,17) + '…' : state;
            pill.append(svg('rect',{x:x-58,y:nodeY+10,width:Math.min(112,state.length*6+10),height:13,rx:6}),text);
            node.append(pill);
          }
          const select = () => {
            pickedCoglet = pickedCoglet === item.name ? undefined : item.name;
            renderBus();
            if (item.name.startsWith('memory/')) openMemoryCoglet(item.name);
            else topologyButtons.get(item.name)?.focus?.();
          };
          node.addEventListener('click',select);
          node.addEventListener('keydown',event => {
            if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); select(); }
          });
          topologyButtons.set(item.name,node);
          chart.append(node);
        }
      }
      target.replaceChildren(chart);
      if (!coglets.length) target.append(make('p','No coglet status reported','empty'));
    }
    const item = coglets.find(coglet => coglet.name === pickedCoglet);
    const inspector = $('coglet-inspector');
    inspector.hidden = !item;
    const inspection = JSON.stringify(item);
    if (item && inspection !== cogletPaint) {
      cogletPaint = inspection;
      const digest = make('dl');
      rememberDetails(inspector);
      const internal = object(item.internal), state = object(internal.state);
      const summary = make('div',undefined,'coglet-summary');
      const status = make('span',cogletState(item),'coglet-status'); status.dataset.health = cogletTone(item);
      const errors = make('span',String(item.errors ?? state.errors ?? 0) + ' errors','coglet-errors');
      errors.title = cogletReason(item) || 'No errors';
      errors.dataset.health = Number(item.errors ?? state.errors ?? 0) > 0 ? 'error' : 'healthy';
      summary.append(status,make('strong',displayName(item.name)),make('span',String(item.calls ?? state.calls ?? 0) + ' calls'),errors);
      summary.append(make('span','p95 ' + (item.p95_ms == null ? '—' : milliseconds(item.p95_ms))));
      summary.append(make('span','last ' + (item.last_ms == null && state.last_ms == null ? '—' : milliseconds(item.last_ms ?? state.last_ms))));
      summary.append(copyJSON(item));
      const spark = (label,series) => {
        const chart = svg('svg',{viewBox:'0 0 160 24',width:160,height:24,role:'img','aria-label':label,class:'coglet-sparkline'});
        const title = svg('title'); title.textContent = label; chart.append(title);
        const peak = Math.max(1,...series.map(s => Number(s.ms) || 1));
        series.slice(-32).forEach((s,i,all) => {
          const x = 2 + i*154/Math.max(1,all.length-1), y = 22 - 20*(Number(s.ms) || 1)/peak;
          chart.append(svg('line',{x1:x,y1:22,x2:x,y2:y,stroke:s.error || /error|failed/i.test(s.kind ?? '') ? '#ff6577' : s.ms > 100 ? '#ffc568' : s.direction === 'in' ? '#77c9ff' : '#6ee7b7'}));
        });
        return chart;
      };
      const inbox = list(internal.inbox), outbox = list(internal.outbox);
      const activity = [...inbox.map(s => ({...s,direction:'in'})),...outbox.map(s => ({...s,direction:'out'}))].sort((a,b) => (a.at ?? 0)-(b.at ?? 0));
      const charts = make('div',undefined,'coglet-charts');
      charts.append(spark('Message latency',activity),spark('Inbox / Outbox activity',activity.map(s => ({...s,ms:1}))));
      const recent = details('Recent messages',{},'coglet-recent:' + item.name);
      recent.className = 'coglet-recent'; recent.replaceChildren(make('summary','Recent messages'));
      // Host/adapter nodes have no /code, /data or Grants: omit N/A rows rather than print 'unknown'.
      const present = value => value !== undefined && value !== null && value !== '' && !(Array.isArray(value) && !value.length);
      fields(digest,[
        ['/code',item.code_revision ?? item.tree_hash ?? item.TreeHash ?? item.sha ?? item.revision],
        ['/data',item.data_revision],['Grants',item.grants ?? item.capabilities]].filter(([,value]) => present(value)),true);
      // Structured internals: scalar rows and message lists, never raw JSON.
      const sections = [summary,charts,digest,recent];
      const plain = value => value === undefined || value === null ? '—' : typeof value === 'object' ? Object.entries(value)
        .map(([key,inner]) => key + ' ' + (inner === null || typeof inner !== 'object' ? inner : '…')).join(' · ') : String(value);
      const rows = (title,source) => {
        const entries = Object.entries(object(source)).filter(([,value]) => value !== undefined && value !== null && value !== '');
        if (!entries.length) return;
        const block = make('dl'); fields(block,entries.map(([key,value]) => [key.replace(/_/g,' '),plain(value)]),true);
        sections.push(make('h4',title),block);
      };
      const messages = (title,source,verb) => {
        const entries = list(source);
        if (!entries.length) return;
        const block = make('ul',undefined,'coglet-messages');
        for (const message of entries) block.append(make('li',[time(message.at),displayName(verb === 'from' ? message.from : message.to),message.kind,message.summary,
          message.ms == null ? null : milliseconds(message.ms)].filter(Boolean).join(' · ')));
        recent.append(make('h4',title),block);
      };
      messages('Inbox',internal.inbox,'from');
      messages('Outbox',internal.outbox,'to'); rows('Context',internal.context);
      const all = details('All fields',item,'coglet-all:' + item.name); sections.push(all);
      inspector.replaceChildren(...sections);
      if (item.name.startsWith('memory/')) {
        const open = make('button','Inspect ' + (item.title ?? item.name)); open.type = 'button';
        open.addEventListener('click',() => openMemoryCoglet(item.name));
        inspector.append(open);
      }
    }
  }
  const topologyButtons = new Map();
  let cogletPaint;
  const hopButtons = new Map();
  function highlightHops(hops) {
    const selected = hops.find(hop => hop.key === (hoverHop ?? pickedHop));
    const matched = causalGroup(hops,selected);
    for (const [key,node] of hopButtons) {
      node.setAttribute('data-correlated',String(matched.has(key)));
      node.setAttribute('aria-pressed',String(key === pickedHop));
    }
  }
  function busInspection(entry) {
    const root = make('div',undefined,'inspection bus-inspection');
    // Keep the lossless envelope on the clipboard, not between users and the event.
    const metadataKeys = new Set(['id','type','kind','time','at','correlation_id','request_id','publisher','_feedKey','_repeat']);
    const meaningful = source => Object.fromEntries(Object.entries(object(source)).filter(([key]) => !metadataKeys.has(key)));
    const data = object(entry.data), event = object(data.event);
    const {event:ignoredEvent,...outer} = meaningful(data);
    const {params,payload,...inner} = meaningful(event);
    const values = {...outer,...inner,...meaningful(params ?? payload)};
    if (values.from === undefined && data.publisher !== undefined) values.from = data.publisher;
    if (!Object.keys(values).length) values.message = 'No event payload';
    root.append(copyJSON(entry),structured(values));
    const metadata = make('details',undefined,'bus-metadata'); metadata.dataset.key = 'bus-metadata:' + entry.id;
    metadata.append(make('summary','Raw metadata'));
    const raw = {};
    for (const [label,source] of [['envelope',entry],['data',data],['event',event],['payload',params ?? payload]]) {
      const fields = Object.fromEntries(Object.entries(object(source)).filter(([key]) => metadataKeys.has(key)));
      if (Object.keys(fields).length) raw[label] = fields;
    }
    metadata.append(structured(raw)); root.append(metadata); return root;
  }
  function renderBus() { return retainUI($('bus-body'),paintBus); }
  function paintBus() {
    const status = object(overview.status), coglets = list(overview.coglets);
    const mode = /native|fsf|coglet/i.test(status.mode) ? 'Native FSF' : 'Coglet runtime';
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
    const unhealthy = coglets.filter(item => !healthy(item));
    $('bus-toggle').dataset.health = unhealthy.length ? 'error' : 'healthy';
    rackSummary('bus',(coglets.length-unhealthy.length) + '/' + coglets.length + ' healthy' +
      (unhealthy.length ? ' · ' + unhealthy.length + ' unhealthy: ' + unhealthy.map(item => displayName(item.name)).join(', ') : '') + ' · Presence ' +
      (Array.isArray(present) ? present.length : present ?? '—') + '/' + (limit ?? '—') + ' · ' +
      (Array.isArray(held) ? held.length : held ?? '—') + ' held · ' +
      (p95 != null ? (status.bus_p95_ms != null ? 'p95 ' : 'max p95 ') + milliseconds(p95) : 'p95 —') +
      ' · ' + (latest?.op ?? 'Bus idle'));
    if (!panelOpen.bus) return;
    renderTopology(coglets,hops,mode);
    const visible = hops.filter(hop => busFilters.size === busCategories.length-1 || hop.tags.some(tag => busFilters.has(tag))).reverse();
    const key = JSON.stringify([visible,pickedHop]);
    if (key === busPaint) return;
    busPaint = key;
    hopButtons.clear();
    const target = $('bus-waterfall');
    target.replaceChildren(...visible.map(hop => {
      const row = make('div',undefined,'bus-hop'), entry = hop.entry; row.dataset.key = 'hop:' + hop.seq;
      const ms = object(object(entry.data).event).ms;
      const button = make('button',[time(entry.time),displayName(hop.from),hop.op,displayName(hop.to),Number.isFinite(ms) ? milliseconds(ms) : null].filter(Boolean).join(' · '));
      button.type = 'button';
      row.dataset.tone = hop.tags.includes('errors') ? 'error' : hop.tags.includes('presence') ?
        statusTone(entry.data?.mood ?? entry.data?.event?.params?.mood) : hop.tags.includes('adapter') ? 'working' : 'thinking';
      button.insertBefore(feedMark(hop.tags.includes('errors') ? '!' : hop.tags.includes('presence') ? '●' : hop.tags.includes('adapter') ? '◆' : '↗',hop.tags.join(', ') || 'Event'),button.firstChild);
      if (entry._repeat > 1) button.append(make('span','×' + entry._repeat,'badge'));
      button.title = button.textContent;
      button.addEventListener('click',() => {
        pickedHop = pickedHop === hop.key ? undefined : hop.key;
        renderBus(); hopButtons.get(hop.key)?.focus();
      });
      button.addEventListener('pointerenter',() => { hoverHop = hop.key; highlightHops(busHops()); });
      button.addEventListener('pointerleave',() => { hoverHop = undefined; highlightHops(busHops()); });
      hopButtons.set(hop.key,button);
      row.append(button);
      if (hop.key === pickedHop) row.append(busInspection(entry));
      return row;
    }));
    if (!visible.length) empty(target,'No matching bus events');
    highlightHops(hops);
  }
`;
