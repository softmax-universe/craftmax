import { readFileSync } from 'node:fs';
import { memoryNarration, renderTimeline } from './ui-memory.mjs';
import { memoryRows } from './vendor/coglet/model.mjs';

const assets = new Map(['index.mjs','model.mjs','craftmax.mjs','styles.css'].map(name => [
  '/flightdeck-inspector/' + name,
  [name.endsWith('.css') ? 'text/css' : 'text/javascript', readFileSync(new URL('./vendor/coglet/' + name, import.meta.url))]
]));

export const inspectorAssets = path => assets.get(path);

// The pinned inspector renders the inspection rows. CraftMax supplies their projections and rack placement.
export const inspectorScript = String.raw`
  const inspector = createFlightdeck($('shared-inspector'), {storageKey:'craftmax.inspector'});
  const inspectorPanels = new Map();
  const panelMounts = {memory:'shared-memory',work:'shared-work',factory:'shared-factory',slow:'native-prompts',fast:'native-prompts'};
  for (const panel of $('shared-inspector').querySelectorAll('[data-panel]')) {
    const kind = panel.dataset.panel;
    inspectorPanels.set(kind,panel);
    if (panelMounts[kind]) $(panelMounts[kind]).append(panel);
    else if (kind === 'chat') panel.remove(); // The live composer owns Chat.
  }
  $('shared-inspector').querySelector('.fd-latency').remove(); // The live composer owns the latency badge.
  function removeExportControls() {
    for (const root of [$('shared-inspector'),...inspectorPanels.values()])
      for (const button of root.querySelectorAll('.fd-copy')) button.remove();
  }
  for (const type of ['click','keydown']) $('shared-inspector').addEventListener(type,removeExportControls);
  const promptBody = kind => inspectorPanels.get(kind).querySelector('.fd-body');
  const memoryPanel = inspectorPanels.get('memory');
  const memorySearch = memoryPanel.querySelector('input');
  const memorySearchToggle = memoryPanel.querySelector('.fd-search-tools button');
  const memoryTabs = () => [...memoryPanel.querySelectorAll('[role=tab]')];
  const memoryPanes = () => [...memoryPanel.querySelectorAll('.fd-memory-pane')];
  const memoryIds = ['timeline','world','skills','profile','updates'];
  memoryPanel.querySelector('.fd-tabs').id = 'memory-tabs';
  memorySearch.id = 'memory-search';
  memoryTabs().forEach((tab,i) => {
    const id = memoryIds[i], pane = memoryPanes()[i];
    tab.id = 'memory-tab-' + id; pane.id = 'memory-' + id;
    tab.setAttribute('aria-controls',pane.id); pane.setAttribute('aria-labelledby',tab.id);
    tab.dataset.mem = id;
    if (id === 'world') tab.textContent = 'World & Builds';
    const count = make('small',undefined,'mem-count'); count.dataset.mem = id;
    tab.append(count);
  });
  promptBody('slow').id = 'slow-layers';
  $('shared-inspector').querySelector('.fd-events').id = 'bus-waterfall';
  const searchScope = $('memory-search-scope');
  function selectedTimeline(memory) {
    const value = object(memory), timelines = object(value['memory/timeline']);
    return timelines.owner ?? timelines[selectedId()] ?? value.timeline;
  }
  function syncMemorySearch() {
    const all = searchScope.value === 'all';
    const query = memorySearch.value.trim();
    let count = 0, visible = 0;
    memoryPanes().forEach((pane,i) => {
      const tab = memoryTabs()[i];
      const selected = tab.getAttribute('aria-selected') === 'true';
      pane.hidden = !all && !selected;
      const entries = [...pane.querySelectorAll('[data-memory-entry]')];
      const matches = entries.filter(row => !row.hidden).length;
      tab.dataset.count = String(entries.length);
      tab.querySelector('.mem-count').textContent = query ? matches + '/' + entries.length : entries.length;
      if (!pane.hidden) { count += entries.length; visible += matches; }
    });
    $('memory-search-count').textContent = visible + ' of ' + count + ' entries' + (query && !visible ? ' · No matches' : '');
    $('memory-search-clear').disabled = !memorySearch.value;
  }
  const searchTools = memoryPanel.querySelector('.fd-search-tools');
  const memorySearchChrome = make('div'); memorySearchChrome.id = 'memory-search-chrome';
  memorySearchChrome.append($('memory-context'),searchTools);
  $('shared-memory').insertBefore(memorySearchChrome,memoryPanel);
  const memorySearchBar = make('div',undefined,'memory-tab-bar');
  const tabStrip = memoryPanel.querySelector('.fd-tabs');
  tabStrip.parentNode.insertBefore(memorySearchBar,tabStrip);
  memorySearchBar.append(memoryPanel.querySelector('.fd-tabs'),memorySearchToggle);
  memorySearchToggle.id = 'memory-search-toggle';
  memorySearchToggle.setAttribute('aria-controls','memory-search-chrome');
  function syncSearchChrome() {
    memorySearchChrome.hidden = memorySearchToggle.getAttribute('aria-expanded') !== 'true';
    savePref('memory-search',!memorySearchChrome.hidden);
  }
  memorySearchToggle.addEventListener('click',syncSearchChrome);
  searchTools.append($('memory-search-options'));
  if (loadPref('memory-search',false) === true) memorySearchToggle.click();
  else syncSearchChrome();
  memorySearch.addEventListener('input',syncMemorySearch);
  for (const tab of memoryTabs()) for (const type of ['click','keydown']) tab.addEventListener(type,syncMemorySearch);
  searchScope.value = 'active';
  searchScope.addEventListener('change',syncMemorySearch);
  function clearMemorySearch() {
    memorySearch.value = '';
    memorySearch.dispatchEvent(new Event('input'));
  }
  $('memory-search-clear').addEventListener('click',() => { clearMemorySearch(); memorySearch.focus(); });
  function openMemoryCoglet(name) {
    const id = name.split('/')[1];
    setDisclosure('memory',true);
    if (id === 'minecraft') {
      $('memory-minecraft').open = true; $('kb-query').focus(); return;
    }
    const tab = $('memory-tab-' + id);
    if (!tab) return;
    searchScope.value = 'active'; clearMemorySearch();
    const disclosure = memoryPanel.querySelector('.fd-disclosure');
    if (disclosure.getAttribute('aria-expanded') === 'false') disclosure.click();
    tab.click();
    if (memorySearchToggle.getAttribute('aria-expanded') === 'false') memorySearchToggle.click();
    memorySearch.focus();
  }
  for (const type of ['click','keydown']) $('shared-inspector').addEventListener(type,event => {
    if (type === 'keydown' && !['Enter',' '].includes(event.key)) return;
    const name = event.target.closest('.fd-node')?.dataset.focusKey?.slice('coglet:'.length);
    if (name) {
      const hops = busHops();
      decorateBusEvents(hops,visibleHops(hops).slice(-100));
      describeProjectionAvailability();
    }
    if (name?.startsWith('memory/')) openMemoryCoglet(name);
  });

  function describeProjectionAvailability() {
    const fields = $('shared-inspector').querySelector('.fd-coglet-inspector');
    if (!fields.querySelector('.fd-coglet-line')?.firstChild.textContent.startsWith('memory/')) return;
    for (const label of fields.querySelectorAll('dt')) {
      if (label.textContent !== 'available') continue;
      label.textContent = 'Projection';
      label.nextSibling.textContent = label.nextSibling.textContent === 'true' ? 'Available' : 'Unavailable';
    }
  }
  function deckInspectorScope() {
    const owner = liveOwner();
    return JSON.stringify([serverSession,owner.uuid ?? owner.player,selectedId()]);
  }
  let nativeInspectorScope, inspectorEpoch = 0, inspectorPaint, memoryShortcutsPaint;
  function scopedNative() {
    const native = overview.native;
    if (nativeInspectorScope === deckInspectorScope() && (selectedId() == null || native?.body == null || native.body === selectedId())) return native;
  }
  function resetInspectorScope() {
    inspectorEpoch++;
    nativeInspectorScope = undefined;
    slowScope = slowTurn = undefined;
    slowData = null; slowUnavailable = false;
    slowBaseline = new Map(); slowCurrent = new Map(); changedLayers = new Set();
    pickedHop = hoverHop = undefined;
    busEntries = [];
    expanded.clear();
    for (const panel of inspectorPanels.values()) {
      for (const row of panel.querySelectorAll('details[data-key]')) row.open = false;
    }
    searchScope.value = 'active'; clearMemorySearch();
  }
  function argsSchema(description) {
    if (typeof description !== 'string') return;
    const match = /args_json(?::|\s+must be)\s*/.exec(description);
    if (!match) return;
    const start = match.index + match[0].length;
    if (description[start] !== '{') return;
    let depth = 0;
    for (let i = start; i < description.length; i++) {
      if (description[i] === '{') depth++;
      else if (description[i] === '}' && --depth === 0) return description.slice(start,i + 1);
    }
  }
  function memoryProjection(snapshot, slow) {
    const memory = object(snapshot), selected = selectedTimeline(memory);
    const timeline = list(selected?.entries ?? selected);
    const world = object(memory.world), skills = object(memory.skills), profile = object(memory.profile);
    const learned = list(skills.learned), installed = list(skills.known), installedIds = new Set(installed.map(row => row.id));
    const learnedById = new Map(learned.map(row => [row.id,row]));
    const receiptKeys = new Set();
    const receipts = list(skills.executions).flatMap(row => {
      const id = JSON.stringify([row.op,row.status,Math.floor(stamp(row) / 1000)]);
      if (receiptKeys.has(id)) return [];
      receiptKeys.add(id);
      return [{...row,id,title:row.op + ' · ' + row.status}];
    });
    const skillRow = (skill, record, known) => ({...skill,record,
      version:skill.version == null ? undefined : 'v' + skill.version,
      args_schema:argsSchema(skill.description),
      title:skill.id,
      verification:record?.status === 'verified' ? 'Verified' : known ? 'Installed, not execution-verified' : 'Not execution-verified'});
    return {
      timeline:timeline.slice().reverse().map(row => ({...row,id:row.id ?? JSON.stringify([row.at,row.category,row.text]),title:[row.icon,row.text,row.count > 1 ? '×' + row.count : null].filter(Boolean).join(' ')})),
      world:memory.world && {...world,
        'World context':world.available === false ? [] : [{id:'world-context',title:world.world ?? 'World context',world:world.world,source:world.source,selected_reference:world.gaze?.selected,question:world.gaze?.question}],
        builds:list(world.builds).map(row => ({...row,title:(row.name ?? row.id) + (row.complete === undefined ? '' : row.complete ? ' · Complete' : ' · Partial')})),
        'gaze-grounded references':list(world.gaze?.candidates)},
      skills:memory.skills && {known:installed.map(skill => skillRow(skill,learnedById.get(skill.id),true)),
        learned:learned.filter(skill => !installedIds.has(skill.id)).map(skill => skillRow(skill,skill,false)),
        'active recall':list(skills.recalls).map(row => ({...row,title:row.skill})),
        'operation receipt observations (not skill verification)':receipts},
      profile:memory.profile && {...profile,
        requests:list(profile.requests).map(row => ({...row,title:row.text ?? row.title})),
        episodes:list(memory.episodes).map(row => ({...row,title:row.role})),inbox:list(list(slow?.layers).find(layer => layer.id === 'L5' && layer.available)?.recent)},
      updates:list(memory['memory/updates']).slice().reverse().map(row => ({...row,id:row.id ?? JSON.stringify([row.at,row.coglet,row.kind,row.summary]),title:[row.coglet,{added:'＋',changed:'✎',removed:'−'}[row.kind],row.summary].filter(Boolean).join(' · ')}))
    };
  }
  const memoryNarration = ${memoryNarration.toString()};
  const renderTimeline = ${renderTimeline.toString()};
  const timelineOpenIds = new Set(), timelineState = {filter:'all'};
  const memoryRows = ${memoryRows.toString()};
  function decorateMemory(memory) {
    renderTimeline($('memory-timeline'), selectedTimeline(overview.memory), document, timelineOpenIds, async id => {
      const response = await fetch('/api/timeline?id=' + encodeURIComponent(id));
      if (!response.ok) throw Error('Archive unavailable');
      return JSON.parse(await response.text());
    }, timelineState);
    for (const id of memoryIds.filter(id => id !== 'timeline')) {
      const rows = memoryRows(memory,id[0].toUpperCase() + id.slice(1)) ?? [];
      const nodes = [...$('memory-' + id).querySelectorAll('[data-memory-entry]')];
      nodes.forEach((node,index) => {
        const entry = rows[index];
        if (!entry) return;
        node.classList.add('memory-entry');
        for (const copy of node.querySelectorAll('.fd-copy')) copy.remove();
        const narration = memoryNarration(entry.value,id,entry.title);
        const summary = node.firstChild;
        const prose = make('span',narration.narrative,'memory-narrative');
        const badge = make('span',narration.icon,'memory-category');
        badge.setAttribute('aria-label',narration.category);
        badge.title = narration.category;
        summary.replaceChildren(...(narration.time ? [make('time',narration.time,'memory-time'),make('span',' · ','muted')] : []),badge,prose);
        summary.title = narration.narrative + ' · Expand for technical details';
      });
    }
  }
  function decorateSkills(memory) {
    const kinds = {'mc.goto':'move','mc.follow':'move','mc.query':'query','mc.dig':'dig','mc.clear_area':'dig',
      'mc.place':'build','mc.fill_area':'build','mc.blueprint':'build','mc.give':'give','mc.stop':'stop'};
    const skills = new Map(['known','learned'].flatMap(group => list(memory.skills?.[group])
      .map(skill => ['memory:Skills:' + group + ':' + skill.id,skill])));
    for (const row of $('memory-skills').querySelectorAll('.fd-skill')) {
      const skill = skills.get(row.dataset.key);
      if (!skill) continue;
      const verified = skill.record?.status === 'verified';
      row.classList.add('skill-row');
      row.dataset.op = kinds[skill.op] ?? 'other';
      row.dataset.verification = verified ? 'verified' : 'installed';

    }
  }
  function summarizeWork(tasks) {
    const goal = list(overview.goals).find(item => ['active','running','open','pending'].includes(item.status ?? item.state)) ?? scopedNative()?.slow_loop?.active_goal;
    const realTasks = tasks.filter(task => !task.housekeeping && task.loop?.worker !== 'factory');
    const linked = goal?.id == null ? realTasks : realTasks.filter(task => String(task.goal_id ?? task.goal) === String(goal.id));
    const running = realTasks.filter(task => !terminalTask(task) && (task.loop?.phase || task.live_activity?.phase ||
      ['active','running','working','claimed'].includes(task.status ?? task.state)));
    const mission = list(object(overview.intent).inspectors).find(item => item.id === 'slow' && item.status !== 'idle');
    const progress = object(mission?.progress);
    const rejects = realTasks.filter(task => {
      const verdict = task.verdict ?? task.verification?.args?.verdict ?? task.verification?.args?.status ?? task.verification?.args?.ok;
      return verdict === false || ['reject','rejected','fail','failed','refused'].includes(verdict);
    });
    rackSummary('work',[goal ? taskName(goal) : 'No active goal',linked.filter(doneTask).length + '/' + linked.length + ' tasks',
      mission ? 'Mission ' + mission.status + (progress.total > 0 ? ' ' + progress.done + '/' + progress.total + ' ' + text(progress.unit) : '') : null,
      ...running.map(task => {
        const p = object(task.progress ?? task.loop?.progress), count = p.cells_done ?? p.done ?? p.done_count;
        const percent = p.percent ?? (p.total > 0 && Number.isFinite(count) ? count / p.total * 100 : null);
        return taskName(task) + (Number.isFinite(percent) ? ' ' + Math.round(percent) + '%' : ' · ' + (task.loop?.phase ?? task.status));
      }),rejects.length + ' verifier rejects'].filter(Boolean).join(' · '));
  }
  function decorateWork(work) {
    const rows = new Map(Array.from(promptBody('work').children).map(row => [row.dataset.key,row]));
    for (const task of work) {
      const row = rows.get('work:' + (task.id ?? task.title));
      const dependencies = list(task.depends_on);
      const phase = task.loop?.phase ?? task.live_activity?.phase;
      if (!row || (!dependencies.length && !phase)) continue;
      const track = make('div',undefined,'phase-track');
      if (phase) for (const name of ['cond','work','verify','deliver','ended']) {
        const step = make('span',name);
        if (phase === name) step.setAttribute('aria-current','step');
        track.append(step);
      }
      for (const id of dependencies) {
        const prerequisite = rows.get('work:' + id);
        if (!prerequisite) continue;
        const link = make('button','Requires ' + (work.find(item => String(item.id) === String(id))?.title ?? id));
        link.type = 'button'; link.dataset.focusKey = 'dependency:' + task.id + ':' + id;
        link.addEventListener('click',() => { prerequisite.open = true; prerequisite.firstChild.focus(); });
        track.append(link);
      }
      row.insertBefore(track,row.firstChild.nextSibling);
    }
  }
  function factoryProjection(factory, tasks) {
    const patches = list(factory?.patches?.patches), counts = object(factory?.counts), patchCounts = object(factory?.patches?.counts);
    const installed = list(factory?.skills?.installed), candidates = list(factory?.skills?.candidates);
    const pending = patches.filter(row => ['queued','running'].includes(row.status)).length;
    rackSummary('factory',installed.length + ' skills observed · ' + candidates.length + ' gaps · ' +
      patches.length + ' patches · ' + pending + ' pending · ' + (patchCounts.failed ?? 0) + ' rejected');
    $('factory-badge').textContent = installed.length + '/' + candidates.length;
    const rows = (kind, items, title) => items.map((row,i) => ({...row,
      ...(row.id == null ? {} : {source_id:row.id}),id:kind + ':' + (row.id ?? i),
      status:row.status ?? row.outcome ?? row.event ?? 'observed',title:kind + ' · ' + title(row)}));
    const artifacts = [
      ...rows('Observed skill',installed,row => [row.id,row.op,row.uses == null ? null : row.uses + ' used',row.failures ? row.failures + ' failed' : null].filter(Boolean).join(' · ')),
      ...rows('Capability gap',candidates,row => [row.kind,row.op,row.target,row.reason,row.code].filter(Boolean).join(' · ')),
      ...rows('Generated patch',patches,row => [row.target,row.summary,row.stage].filter(Boolean).join(' · ')),
      ...rows('Fast Loop patch receipt',list(factory?.patches?.receipts),row => [row.kind,row.target,row.code].filter(Boolean).join(' · ')),
      ...rows('Results queue',list(factory?.results),row => [row.kind,row.outcome,row.summary,row.op,row.code].filter(Boolean).join(' · ')),
      ...rows('Audit trail',list(factory?.patches?.audit),row => [row.actor,row.event,row.patch,row.detail].filter(Boolean).join(' · '))
    ];
    $('factory-counts').textContent = factory ? ['queued','running','done','failed'].map(status =>
      ((counts[status] ?? 0) + (patchCounts[status] ?? 0)) + ' ' + status).join(' · ') : '';
    return [...list(tasks).map(row => ({...row,title:[taskName(row),Number.isFinite(row.progress?.percent) ? row.progress.percent + '%' : null,
      row.capability_gap?.op ? 'gap ' + row.capability_gap.op : null].filter(Boolean).join(' · ')})),...artifacts];
  }
  function renderInspector(coglets,hops) {
    const scope = deckInspectorScope(), native = scopedNative(), slow = slowScope === scope ? slowData : null;
    const visible = visibleHops(hops).slice(-100);
    summarizeWork(list(overview.tasks));
    const tasks = list(overview.tasks).filter(task => !$('hide-housekeeping').checked || !task.housekeeping);
    const projection = fromCraftMax({native,tasks,memory:overview.memory},{
      scope:JSON.stringify([scope,inspectorEpoch]),slow:slow ?? undefined,events:visible.map(hop=>hop.entry)
    });
    const names = new Set(coglets.map(item=>item.name));
    const configured = coglets.flatMap(item=>list(item.internal?.context?.upstream).map(from=>({from,to:item.name})));
    projection.edges = [...new Map([...hops,...configured].filter(edge=>edge.from!==edge.to && names.has(edge.from) && names.has(edge.to))
      .map(({from,to})=>[JSON.stringify([from,to]),{from,to}])).values()];
    projection.coglets = coglets.map(item => {
      const row = item.name === 'paper' ? {...item,id:item.name,name:'minecraft'} : item;
      return item.health === 'projected' && item.available !== true ? {...row,reported_health:item.health,health:'unavailable'} : row;
    });
    projection.memory = memoryProjection(overview.memory,slow);
    const world = object(overview.memory?.world), builds = list(world.builds).length;
    rackSummary('memory',list(world.landmarks).length + ' landmarks · ' + builds + ' builds · ' + list(overview.memory?.skills?.known).length + ' installed skills');
    $('memory-badge').textContent = builds + ' builds';
    $('memory-context').textContent = (streamStale ? 'Stream stale · showing last observed memory · ' : '') + 'Read-only memory';
    const activeGoal = native?.slow_loop?.active_goal;
    projection.work = [
      ...list(overview.goals).filter(goal => !activeGoal || (activeGoal.id == null ? goal.title !== activeGoal.title : goal.id !== activeGoal.id)),
      ...projection.work
    ].map(row => ({...row,title:taskName(row)}));
    const nativeSlow = list(native?.slow_loop?.prompt_xray?.layers);
    const promptLayers = (prompt,fallback = []) => ({layers:['L1','L2','L3','L4','L5'].map(id => {
      const layer = list(prompt?.layers).find(row => row.id === id);
      const nativeLayer = fallback.find(row => row.id === id && row.available !== false);
      if (nativeLayer && (!layer || layer.available === false || layer.policy?.available === false)) return nativeLayer;
      if (layer?.policy?.available === false) {
        const {available,...policy} = layer.policy;
        return {...layer,policy};
      }
      return layer?.available === false ? {...layer,reason:layer.reason ?? 'Not part of the native planner input'} :
        layer ?? {id,title:'Unavailable',available:false,reason:'No content reported'};
    })});
    projection.slow = promptLayers(projection.slow,nativeSlow);
    projection.fast = promptLayers(projection.fast);
    projection.factory = factoryProjection(native?.factory,projection.factory);
    const key = JSON.stringify([projection,[...changedLayers]]);
    if (key !== inspectorPaint) {
      const workBody = promptBody('work'), active = document.activeElement;
      const dependencyFocus = workBody.contains(active) && active.closest('details')?.open &&
        active.dataset.focusKey?.startsWith('dependency:') ? active.dataset.focusKey : null;
      inspectorPaint = key;
      inspector.update(projection);
      // CraftMax's owner UI omits export controls; keep the upstream asset pinned.
      removeExportControls();
      describeProjectionAvailability();
      for (const row of promptBody('slow').children) {
        if (changedLayers.has(row.dataset.key?.slice('slow:'.length))) row.firstChild.append(make('span','Changed','badge'));
      }
      decorateMemory(projection.memory);
      decorateSkills(projection.memory);
      decorateWork(projection.work);
      if (dependencyFocus) Array.from(workBody.querySelectorAll('[data-focus-key]'))
        .find(node => node.dataset.focusKey === dependencyFocus)?.focus({preventScroll:true});
      syncMemorySearch();
      decorateBusEvents(hops,visible);
    }
    const memory = coglets.filter(item=>item.name.startsWith('memory/')).map(({name,title})=>({name,title}));
    const shortcutsKey = JSON.stringify([scope,memory]);
    if (shortcutsKey === memoryShortcutsPaint) return;
    memoryShortcutsPaint = shortcutsKey;
    $('memory-node-shortcuts').replaceChildren(...memory.map(item=>{
      const button = make('button','Inspect ' + (item.title ?? item.name));
      button.type = 'button';
      button.addEventListener('click',()=>openMemoryCoglet(item.name));
      return button;
    }));
  }
`;
