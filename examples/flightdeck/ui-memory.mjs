import {copyButtonHTML,iconHTML} from './ui-icons.mjs';
import {timelineHTML} from './ui-timeline.mjs';
import {minecraftKbHTML} from './ui-minecraft-kb.mjs';

// Tabs: Timeline · World & Builds · Skills · Profile · Updates. The Timeline pane is static
// (ui-timeline.mjs paints it); the other panes are painted by renderMemory().
export const memoryHTML = `<div class="mem-toolbar">
    <div id="memory-tabs" class="mem-tabs" role="tablist" aria-label="Memory sections"></div>
    <button id="memory-search-toggle" class="icon-button" type="button" aria-label="Toggle memory search" title="Toggle memory search" aria-controls="memory-search-bar" aria-expanded="false">${iconHTML('search')}</button>
    <span title="Read-only · remembered context is not world proof">${copyButtonHTML('memory-copy')}</span><span id="memory-copy-status" class="sr-only" role="status"></span>
  </div>
  <div id="memory-search-bar" class="row mem-search" hidden><label for="memory-search" class="sr-only">Memory Search</label>
    <input id="memory-search" type="search" placeholder="Search memory…" autocomplete="off">
    <select id="memory-search-scope" aria-label="Memory search scope"><option value="active">Active coglet</option><option value="all">All Memory</option></select>
    <button id="memory-search-clear" type="button">Clear</button><span id="memory-search-count" role="status" aria-live="polite"></span></div>
  <section id="memory-timeline" class="mem-pane" data-mem="timeline" role="tabpanel" aria-label="Timeline"><small>memory/timeline · observed events</small>${timelineHTML}</section>
  <section id="memory-minecraft" class="mem-pane" data-mem="minecraft" role="tabpanel" aria-label="Minecraft KB">${minecraftKbHTML}<div id="memory-minecraft-entries"></div></section>
  <div id="memory-content"></div>`;

// Uses text nodes only: no raw JSON, even for nested bounds/materials.
export const memoryScript = String.raw`
  let memoryPaint;
  const MEMORY_TABS = [['timeline','Timeline','🕘'],['world','World & Builds','🗺'],['skills','Skills','🧩'],['profile','Profile','👤'],['minecraft','Minecraft KB','⛏'],['updates','Updates','📝']];
  const OP_KIND = {'mc.goto':'move','mc.follow':'move','mc.query':'query','mc.dig':'dig','mc.clear_area':'dig',
    'mc.place':'build','mc.fill_area':'build','mc.blueprint':'build','mc.give':'give','mc.stop':'stop'};
  let memoryTab = loadPref('memory-tab','timeline');
  if (!MEMORY_TABS.some(tab => tab[0] === memoryTab)) memoryTab = 'timeline';
  function applyMemoryTab() {
    for (const [id] of MEMORY_TABS) {
      const pane = $('memory-' + id), tab = $('memory-tab-' + id);
      if (pane) pane.hidden = id !== memoryTab;
      if (tab) { tab.setAttribute('aria-selected',String(id === memoryTab)); tab.tabIndex = id === memoryTab ? 0 : -1; }
    }
  }
  function showMemoryTab(id) {
    if (!MEMORY_TABS.some(tab => tab[0] === id)) return;
    memoryTab = id; savePref('memory-tab',id); applyMemoryTab(); filterMemory();
  }
  applyMemoryTab();
  // This static toolbar is never replaced by SSE paints. Closing keeps the query.
  function setMemorySearch(open) {
    $('memory-search-bar').hidden = !open;
    $('memory-search-toggle').setAttribute('aria-expanded',String(open));
    if (open) $('memory-search').focus();
  }
  $('memory-search-toggle').addEventListener('click',() => setMemorySearch($('memory-search-bar').hidden));
  function openMemoryCoglet(name) {
    const id = name.split('/')[1];
    if (!MEMORY_TABS.some(tab => tab[0] === id)) return;
    $('memory-search-scope').value = 'active';
    $('memory-search').value = '';
    setDisclosure('memory',true); showMemoryTab(id); renderMemory(); renderTimeline();
    $('memory-' + id)?.scrollIntoView?.({block:'nearest'});
    setMemorySearch(true);
  }
  function filterMemory() {
    const query = $('memory-search').value.trim().toLocaleLowerCase();
    const all = $('memory-search-scope').value === 'all';
    const descendants = node => [node,...Array.from(node.children).flatMap(descendants)];
    let matches = 0, total = 0;
    for (const [id] of MEMORY_TABS) {
      const pane = $('memory-' + id); if (!pane) continue;
      const nodes = descendants(pane), entries = nodes.filter(n => n.dataset.memoryEntry === 'true');
      let found = 0;
      for (const entry of entries) {
        entry.hidden = !!query && !entry.textContent.toLocaleLowerCase().includes(query);
        if (!entry.hidden) found++;
      }
      for (const group of nodes.filter(n => n.className === 'mem-group')) {
        group.hidden = !descendants(group).some(n => n.dataset.memoryEntry === 'true' && !n.hidden);
      }
      for (const empty of nodes.filter(n => n.className === 'mem-empty' || n.className === 'empty')) empty.hidden = !!query;
      pane.hidden = !all && id !== memoryTab;
      if (all || id === memoryTab) { matches += found; total += entries.length; }
      const tab = $('memory-tab-' + id);
      const count = tab && descendants(tab).find(n => n.className.includes('mem-count'));
      if (count) count.textContent = query ? found + '/' + entries.length : String(entries.length);
    }
    $('memory-search-count').textContent = matches + ' of ' + total + ' entries' + (query && !matches ? ' · No matches' : '');
    $('memory-search-clear').disabled = !$('memory-search').value;
  }
  $('memory-search').addEventListener('input',filterMemory);
  $('memory-search-scope').addEventListener('change',filterMemory);
  $('memory-search-clear').addEventListener('click',() => { $('memory-search').value = ''; filterMemory(); $('memory-search').focus(); });
  bindCopyJSON($('memory-copy'),() => ({...object(overview.memory),inbox:list(slowData?.layers).find(l => l.id === 'L5') ?? null}),$('memory-copy-status'));
  function argsSchema(description) {
    const text = typeof description === 'string' ? description : '';
    const match = /args_json(?::|\s+must be)\s*/.exec(text);
    if (!match) return null;
    const start = match.index + match[0].length;
    if (text[start] !== '{') return null;
    let depth = 0;
    for (let i = start; i < text.length; i++) {
      if (text[i] === '{') depth++;
      else if (text[i] === '}' && --depth === 0) return text.slice(start,i + 1);
    }
    return null;
  }
  function renderMemory() { return retainUI($('memory-body'),paintMemory); }
  function paintMemory() {
    const memory = object(overview.memory), world = object(memory.world), skills = object(memory.skills);
    const landmarks = list(world.landmarks), builds = list(world.builds), known = list(skills.known);
    rackSummary('memory',landmarks.length + ' landmarks · ' + builds.length + ' builds · ' + known.length + ' installed skills');
    if (!panelOpen.memory) return;
    const inbox = list(slowData?.layers).find(l => l.id === 'L5');
    const key = JSON.stringify([memory,inbox,streamStale,selectedId()]);
    if (key === memoryPaint) return;
    const target = $('memory-content');
    const focused = document.activeElement;
    const walk = node => [node,...Array.from(node.children ?? []).flatMap(walk)];
    const focusables = node => walk(node).filter(n => ['SUMMARY','BUTTON'].includes(n.tagName));
    const focusIdentity = node => {
      if (!node) return null;
      const detail = node.closest?.('details[data-key]');
      const pane = node.closest?.('.mem-pane');
      return [node.tagName,detail?.dataset.key ?? pane?.id ?? '',node.textContent].join('|');
    };
    const focusKey = focusables(target).includes(focused) ? focusIdentity(focused) : null;
    rememberDetails(target); target.replaceChildren();
    const scalar = value => ['string','number','boolean'].includes(typeof value) ? String(value) : '—';
    const point = value => value && ['x','y','z'].every(k => Number.isFinite(value[k]))
      ? ['x','y','z'].map(k => value[k]).join(', ') : '—';
    const span = (value,className) => { const node = make('span',value === '' ? undefined : value,className); return node; };
    const pill = (value,mem,className) => { const node = span(value,'mem-pill' + (className ? ' ' + className : '')); if (mem) node.dataset.mem = mem; return node; };
    const when = value => {
      const date = new Date(value);
      return value === undefined || value === null || Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString(undefined,{month:'short',day:'numeric'}) + ' ' + date.toLocaleTimeString();
    };
    const copyPill = copyJSON;
    const emptyState = (icon,message) => { const node = make('p',undefined,'mem-empty'); node.append(span(icon,'mem-empty-icon'),span(message)); return node; };
    function pane(id,title,subtitle,value) {
      const node = make('section',undefined,'mem-pane'); node.id = 'memory-' + id; node.dataset.mem = id;
      node.setAttribute('role','tabpanel'); node.setAttribute('aria-label',title);
      const head = make('header',undefined,'mem-pane-head');
      head.append(copyPill(value),make('h3',MEMORY_TABS.find(tab => tab[0] === id)[2] + ' ' + title),make('small',subtitle));
      node.append(head); target.append(node); return node;
    }
    function group(parent,title,items,render,mem) {
      if (!items.length) return;
      const section = make('section',undefined,'mem-group'); section.dataset.mem = mem;
      section.append(make('h4',title + ' · ' + items.length));
      for (const item of items) section.append(render(item));
      parent.append(section);
    }
    function card(mem,icon,title,badges,lines) {
      const node = make('details',undefined,'mem-card'); node.dataset.mem = mem; node.dataset.memoryEntry = 'true';
      const head = make('summary',undefined,'mem-card-head');
      head.append(span(icon,'mem-icon'),make('b',scalar(title)),...badges.filter(Boolean));
      node.append(head);
      for (const line of lines.filter(Boolean)) node.append(line);
      return node;
    }
    const meta = (label,value) => value === undefined || value === null || value === '' ? null : make('small',label + ' ' + value,'mem-meta');
    const place = icon => item => card('world',icon,item.name ?? item.id,[
      item.kind ? pill(scalar(item.kind),'world') : null,
      typeof item.complete === 'boolean' ? pill(item.complete ? 'Complete' : 'Partial',undefined,item.complete ? 'ok' : 'warn') : null],[
      meta('',item.fact ? scalar(item.fact) : undefined),
      meta('Bounds',item.bbox ? point(item.bbox.min) + ' → ' + point(item.bbox.max) : undefined),
      meta('Center',item.center ? point(item.center) : undefined),meta('Floor Y',Number.isFinite(item.floor_y) ? String(item.floor_y) : undefined),
      meta('Doorway',item.doorway ? point(item.doorway.center) : undefined),
      list(item.materials).length ? (() => { const row = make('div',undefined,'mem-chips'); for (const m of list(item.materials)) row.append(pill(scalar(m))); return row; })() : null,
      meta('Recorded',item.built_at || item.taught_at ? time(item.built_at ?? item.taught_at) : undefined),
      meta('Gaze',item.gaze ? scalar(item.gaze) + (Number.isFinite(item.distance) ? ' · ' + item.distance + ' blocks' : '') : undefined)]);
    const row = (mem,icon,main,detail,at) => {
      const node = make('details',undefined,'mem-row'); node.dataset.mem = mem; node.dataset.memoryEntry = 'true';
      const summary = make('summary'); node.append(summary);
      summary.append(span(icon,'mem-icon'),make('b',scalar(main)));
      if (detail) node.append(span(detail,'mem-detail'));
      if (at !== undefined) summary.append(make('time',time(at),'mem-time'));
      return node;
    };

    // Status line + tabs
    const learned = list(skills.learned), learnedById = new Map(learned.map(s => [s.id,s]));
    const skillRows = [...known.map(s => ({...s,record:learnedById.get(s.id)})),...learned.filter(s => !known.some(k => k.id === s.id)).map(s => ({id:s.id,description:s.description,record:s,learnedOnly:true}))];
    const profile = object(memory.profile), updates = list(memory['memory/updates']);
    const gaze = object(world.gaze), candidates = list(gaze.candidates);
    const timelineCount = list(timelineOf().entries).length;
    const prefs = list(profile.preferences), rules = list(profile.rules), requests = list(profile.requests), episodes = list(memory.episodes);
    const inboxRows = inbox?.available ? list(inbox.recent) : [];
    const counts = {timeline:timelineCount,world:landmarks.length + builds.length,skills:skillRows.length,
      profile:prefs.length + rules.length + requests.length + episodes.length + inboxRows.length,minecraft:list(object(memory.minecraft).entries).length,updates:updates.length};
    const tabs = $('memory-tabs'), focusedTab = Array.from(tabs.children).includes(document.activeElement) ? document.activeElement.id : null; tabs.replaceChildren();
    MEMORY_TABS.forEach(([id,label,icon],index) => {
      const tab = make('button',undefined,'mem-tab'); tab.type = 'button'; tab.id = 'memory-tab-' + id; tab.dataset.mem = id;
      tab.setAttribute('role','tab'); tab.setAttribute('aria-controls','memory-' + id);
      tab.append(span(icon,'mem-icon'),span(label),pill(String(counts[id]),id,'mem-count'));
      tab.addEventListener('click',() => showMemoryTab(id));
      tab.addEventListener('keydown',event => {
        const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
        if (!step) return;
        const next = MEMORY_TABS[(index + step + MEMORY_TABS.length) % MEMORY_TABS.length][0];
        showMemoryTab(next); $('memory-tab-' + next)?.focus();
      });
      tabs.append(tab);
    });
    if (focusedTab) $(focusedTab)?.focus();
    if (streamStale) target.append(make('p','Stream stale · showing last observed memory','mem-status'));

    // World & Builds
    const worldPane = pane('world','World & Builds','memory/world · read-only host projection',world);
    worldPane.append(make('small',(streamStale ? 'Last observed' : 'Live') + ' · ' + (world.world ?? 'No world loaded') + (world.source ? ' · ' + scalar(world.source) : ''),'mem-meta'));
    group(worldPane,'Landmarks',landmarks,place('📍'),'world');
    group(worldPane,'Recent builds',builds,place('🏗'),'world');
    group(worldPane,'Memory Update Log · memory/world',list(world.updates).slice().reverse(),u => card('world','📝',scalar(u.action),[],[meta('',scalar(u.summary)),meta('Time',u.at ? time(u.at) : scalar(u.timestamp)),meta('Coglet',scalar(u.coglet))]),'world');
    group(worldPane,'Gaze-grounded references',candidates,place('👁'),'world');
    if (gaze.selected) worldPane.append(make('p','Selected reference · ' + scalar(gaze.selected),'mem-meta'));
    if (gaze.question) worldPane.append(make('p',scalar(gaze.question),'mem-meta'));
    if (!counts.world) worldPane.append(emptyState('🗺',world.available ? 'Nothing remembered yet' : 'No World-Memory exposed by this runtime'));

    // Skills: every skill is one auto-collapsed line; details open on click.
    const skillsPane = pane('skills','Skills','memory/skills · read-only host projection',skills);
    if (skillRows.length) {
      const section = make('section',undefined,'mem-group'); section.dataset.mem = 'skills';
      section.append(make('h4','Skill library · ' + skillRows.length));
      for (const skill of skillRows) {
        const status = skill.record?.status, verified = /^verified$/i.test(scalar(status));
        const item = make('details',undefined,'skill-row'); item.dataset.memoryEntry = 'true'; item.dataset.key = 'memskill:' + skill.id;
        item.dataset.op = OP_KIND[skill.op] ?? 'other'; item.dataset.verification = verified ? 'verified' : 'installed';
        item.open = expanded.get(item.dataset.key) === true;
        const summary = make('summary');
        const badge = span(skill.learnedOnly ? scalar(status ?? 'learned') : verified ? 'verified' : 'installed','verify-badge'); badge.dataset.state = verified ? 'verified' : 'installed';
        summary.append(span(scalar(skill.op ?? 'learned'),'op-pill'),make('b',scalar(skill.id)),badge);
        const body = make('dl',undefined,'skill-detail'), schema = argsSchema(skill.description);
        for (const [label,value] of [['Version',skill.version === undefined ? 'Not recorded' : 'v' + scalar(skill.version)],
          ['Description',skill.description ? scalar(skill.description) : 'Not recorded'],['Args schema',schema ?? 'Not declared'],
          ['Category',skill.category ? scalar(skill.category) : undefined],['Tags',list(skill.tags).map(scalar).join(', ') || undefined],
          ['Input schema',skill.input_schema ? JSON.stringify(skill.input_schema) : undefined],['Output schema',skill.output_schema ? JSON.stringify(skill.output_schema) : undefined],
          ['Verification',verified ? 'Verified' + (skill.record?.verified_at ? ' · ' + time(skill.record.verified_at) : '') :
            skill.learnedOnly ? scalar(status ?? 'learned') + ' · not execution-verified' : 'Installed, not execution-verified']]) {
          if (value === undefined) continue;
          const cell = make('dd',value); if (label === 'Args schema' && schema) cell.className = 'mono';
          body.append(make('dt',label),cell);
        }
        item.append(summary,body); section.append(item);
      }
      skillsPane.append(section);
    }
    group(skillsPane,'Active recall · recent selections',list(skills.recalls),s => row('skills','🎯',s.skill,[scalar(s.source),scalar(s.status)].join(' · '),s.at),'skills');
    const receiptSeen = new Set();
    const receipts = list(skills.executions).filter(s => {
      const id = JSON.stringify([s.op,s.status,Math.floor(stamp(s) / 1000)]);
      return receiptSeen.has(id) ? false : receiptSeen.add(id);
    });
    group(skillsPane,'Operation receipt observations (not skill verification)',receipts,s => {
      const node = row('skills','🧾',s.op,undefined,s.at), status = scalar(s.status);
      const badge = pill(status,undefined,/done|ok|success/.test(status) ? 'ok' : /unconfirmed|unknown/.test(status) ? 'warn' : 'bad');
      node.insertBefore(badge,node.children[2] ?? null);
      return node;
    },'skills');
    if (!skillRows.length && !list(skills.recalls).length && !receipts.length) skillsPane.append(emptyState('🧩','No skills yet'));

    // Profile
    const profilePane = pane('profile','Profile','memory/profile · read-only host projection',profile);
    const named = (mem,icon) => s => row(mem,icon,typeof s === 'string' ? s : s.name,typeof s === 'string' ? undefined : scalar(s.value ?? s.text));
    group(profilePane,'Owner preferences',prefs,named('profile','⭐'),'profile');
    group(profilePane,'Standing rules',rules,named('profile','📌'),'profile');
    group(profilePane,'Requests & outcomes',requests,s => {
      const node = card('profile','💬',s.text,[],[s.at === undefined ? null : meta('',time(s.at))]);
      const chips = make('div',undefined,'mem-chips');
      for (const e of list(s.outcomes)) chips.append(pill(scalar(e.op) + ' · ' + scalar(e.status),undefined,/done|ok/.test(e.status) ? 'ok' : 'warn'));
      if (chips.children.length) node.append(chips);
      for (const reply of list(s.replies)) node.append(meta('↳',scalar(reply)));
      return node;
    },'profile');
    group(profilePane,'Current episode',episodes,s => row('profile',s.role === 'user' ? '🧑' : '🤖',s.role,scalar(s.text),s.at),'profile');
    group(profilePane,'Inbox memory entries',inboxRows,s => row('profile','📥',s.type ?? s.id,[scalar(s.stage),scalar(s.run)].join(' · ')),'profile');
    if (!counts.profile) profilePane.append(emptyState('👤','No profile or requests yet'));

    const minecraft = object(memory.minecraft);
    const minecraftPane = $('memory-minecraft-entries'); minecraftPane.replaceChildren();
    group(minecraftPane,'Offline reference',list(minecraft.entries),entry => card('minecraft','⛏',entry.title,[pill(entry.category,'minecraft'),pill(entry.version,'minecraft')],[meta('',entry.summary),meta('',entry.text)]),'minecraft');
    if (!list(minecraft.entries).length) minecraftPane.append(emptyState('⛏','Minecraft reference not exposed'));

    // Updates: newest first
    const updatesPane = pane('updates','Memory Update Log','memory/updates · every observed memory mutation, newest first',updates);
    if (updates.length) {
      const log = make('ol',undefined,'update-log'); log.setAttribute('aria-label','Memory update log');
      for (const entry of updates.slice().reverse()) {
        const item = make('li',undefined,'update-row'); item.dataset.memoryEntry = 'true'; item.dataset.mem = String(entry.coglet ?? '').split('/')[1] ?? ''; item.dataset.kind = scalar(entry.kind);
        const head = make('div',undefined,'update-head');
        head.append(make('time',when(entry.at),'mem-time'),pill(scalar(entry.coglet),String(entry.coglet ?? '').split('/')[1]),
          span({added:'＋',changed:'✎',removed:'−'}[entry.kind] ?? '•','update-kind'),make('span',scalar(entry.summary),'update-summary'));
        item.append(head);
        if (entry.diff) item.append(make('small',scalar(entry.diff),'update-diff'));
        log.append(item);
      }
      updatesPane.append(log);
    } else updatesPane.append(emptyState('📝','No memory updates yet'));
    applyMemoryTab();
    if (focusKey) focusables(target).find(node => focusIdentity(node) === focusKey)?.focus();
    memoryPaint = key; filterMemory();
  }
`;
