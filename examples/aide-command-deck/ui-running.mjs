import {memoryHTML} from './ui-memory.mjs';
import { timelineHTML } from './ui-timeline.mjs';
const panels = [
  ['memory','Memory',memoryHTML + '<section id="memory-timeline"><h2>Recent Timeline</h2><small>memory/timeline · observed events</small>' + timelineHTML + '</section>'],
  ['build','Build Plan',`<div class="row build-tools"><button id="orbit" type="button">Orbit · 0°</button>
    <span class="view-zoom" role="group" aria-label="Zoom 3D view"><button id="zoom-out" type="button" aria-label="Zoom out" title="Zoom out">-</button><output id="view-zoom" aria-live="off">100%</output><button id="zoom-in" type="button" aria-label="Zoom in" title="Zoom in">+</button><button id="view-reset" type="button" title="Reset rotation and zoom">Reset</button></span>
    <label>Y <input id="build-y" type="range" step="1" aria-label="Build elevation"></label><output id="build-elevation"></output></div>
    <div id="build-parts" class="part-list" aria-label="Isolate part"></div>
    <figure><figcaption>Isometric · Y cutaway · drag to rotate, scroll or pinch to zoom</figcaption><canvas id="build-iso" width="640" height="300" aria-label="Isometric build projection"></canvas></figure>
    <figure><figcaption>Floorplan · Y layer</figcaption><canvas id="build-floor" width="640" height="300" aria-label="Build layer with helper reach and owner gaze"></canvas></figure>
    <small id="build-legend">Confirmed · dashed planned · amber in flight · pink refused · cyan helper reach · white gaze</small>
    <p id="voxel-hover" role="status"></p><div id="voxel-inspection" hidden></div>
    <details id="materials"><summary>Materials</summary><ul id="material-list"></ul></details>`],
  ['work','Work & Factory',`<h2 id="work-goal"></h2>
    <label><input id="hide-housekeeping" type="checkbox" checked> Hide craftmax.md syncs</label>
    <div id="loop-context"></div>
    <h3>Factory tasks</h3><div id="factory-tasks"></div><h3>Results queue</h3><div id="factory-results"></div>
    <div id="worker-cards"></div><h3>Task dependencies</h3><div id="task-dag"></div><div id="task-inspector"></div>`],
  ['slow','Slow Prompt',`<div id="grounding" class="grounding"></div><div id="slow-layers"></div>`],
  ['bus','Coglets & Bus',`<div id="topology"></div><div id="coglet-inspector" hidden></div>
    <div class="row bus-filters" role="group" aria-label="Bus filters">
    ${['All','Intent','Adapter','Presence','Errors'].map(name =>
      `<button id="bus-${name.toLowerCase()}" type="button" aria-pressed="${['Intent','Adapter','Errors'].includes(name)}">${name}</button>`).join('')}
    </div><div id="bus-waterfall"></div>`],
];
export const rackHTML = `<aside id="instrument-rack" aria-label="Instrument rack">
  <nav class="rack-actions" aria-label="Panel actions"><button id="rack-expand" type="button">Expand All</button>
    <button id="rack-minimize" type="button">Minimize All</button></nav>
  ${panels.map(([id,name,body]) => `<section class="instrument">
    <header><button id="${id}-toggle" class="disclosure" type="button" aria-controls="${id}-body" aria-expanded="false">${name}</button></header>
    <div id="${id}-body" class="instrument-body" hidden>${body}</div></section>`).join('')}
</aside>`;

export const rackScript = String.raw`
  const panelIds = ['memory','build','work','slow','bus'];
  const panelNames = ['Memory','Build Plan','Work & Factory','Slow Prompt','Coglets & Bus'];
  const panelOpen = Object.fromEntries(panelIds.map(id => [id,loadPref(id,id === 'work') === true]));
  function setDisclosure(id,open,persist = true) {
    $(id === 'vitals' ? id : id + '-body').hidden = !open;
    $(id + '-toggle').setAttribute('aria-expanded',String(open));
    if (id !== 'vitals') panelOpen[id] = open;
    if (persist) {
      savePref(id,open);
      if (id === 'build') rememberBuildDisclosure(open);
    }
  }
  setDisclosure('vitals',loadPref('vitals',false) === true,false);
  $('vitals-toggle').addEventListener('click',() => { setDisclosure('vitals',$('vitals').hidden); renderVitals(); });
  for (const id of panelIds) {
    setDisclosure(id,panelOpen[id],false);
    $(id + '-toggle').addEventListener('click',() => { setDisclosure(id,!panelOpen[id]); renderRack(); });
  }
  for (const [button,open] of [['rack-expand',true],['rack-minimize',false]]) $(button).addEventListener('click',() => {
    for (const id of panelIds) setDisclosure(id,open);
    renderRack();
  });
  function rackSummary(id,summary) {
    const button = $(id + '-toggle');
    const label = panelNames[panelIds.indexOf(id)] + ' · ' + summary;
    if (button.textContent !== label) button.textContent = label;
    button.title = label;
  }
  function renderRack() {
    renderBuild(); renderWork(); renderSlow(); renderBus(); renderMemory(); renderTimeline();
  }
  let slowData = null, slowUnavailable = false, slowBusy = false, slowAgain = false;
  let slowTurn, slowBaseline = new Map(), slowCurrent = new Map(), changedLayers = new Set(), slowPaint;
  async function refreshSlow() {
    if (slowBusy) { slowAgain = true; return; }
    slowBusy = true;
    const body = selectedId();
    try {
      const response = await fetch('/api/introspect/slow-loop',{cache:'no-store'});
      if (!response.ok) throw Error('Unavailable');
      const data = JSON.parse(await response.text());
      if (!Array.isArray(data.layers)) throw Error('Unavailable');
      if (body !== selectedId()) return;
      slowUnavailable = false;
      const command = data.layers.find(layer => layer.id === 'L3');
      const turn = command?.command_id ?? command?.message_id ?? command?.at;
      if (turn !== slowTurn) { slowTurn = turn; slowBaseline = slowCurrent; }
      const current = new Map(data.layers.map(layer => [layer.id,JSON.stringify(layer)]));
      changedLayers = new Set([...current].filter(([id,value]) => slowBaseline.has(id) && slowBaseline.get(id) !== value).map(([id]) => id));
      if (!slowBaseline.size) slowBaseline = current;
      slowCurrent = current;
      slowData = data;
    } catch (_) { if (body === selectedId()) { slowUnavailable = true; slowData = null; } }
    finally {
      slowBusy = false;
      scheduleRender();
      if (slowAgain) { slowAgain = false; void refreshSlow(); }
    }
  }
  // Standing policy reads as prose, not a metadata table; size/source stay as a caption.
  function policyDetails(item) {
    const key = 'xray:' + item.id, node = make('details');
    node.dataset.key = key; node.open = expanded.get(key) === true;
    const policy = item.policy, body = make('div',undefined,'inspection');
    body.append(make('div',policy.text,'policy-text'),make('p',[policy.source,policy.estimate?.count != null ? '~' + policy.estimate.count + ' tok' : null,
      policy.truncated ? 'truncated' : null].filter(Boolean).join(' · '),'muted'));
    node.append(make('summary',item.id + ' · ' + item.title),body);
    return node;
  }
  function refreshInstruments() {
    void refreshBuild();
    void refreshSlow();
  }
  function renderSlow() {
    const layers = list(slowData?.layers);
    const layer = id => layers.find(item => item.id === id) ?? {};
    const registration = layer('L2'), command = layer('L3'), inbox = layer('L5');
    const gaze = command.owner_snapshot?.looking_at;
    const gazeLabel = gaze ? [gaze.block,xyz(gaze)].filter(Boolean).join(' · ') : 'No gaze target';
    const body = list(registration.bodies).find(item => item.body === selectedId());
    const pending = Number(inbox.counts?.queued ?? 0) + Number(inbox.counts?.sending ?? 0);
    const steer = list(inbox.recent).filter(item => (item.type === 'steer' || item.metadata?.source === 'steer') &&
      ['queued','sending','active'].includes(item.stage));
    const prewarm = overview.status?.prewarm_at ?? command.prewarm_at ?? prewarmTimes.get(selectedId());
    const captured = command.owner_snapshot?.captured_at;
    const ageLabel = prewarm != null ? 'prewarm ' + age(Date.now()-stamp({at:prewarm})) :
      'prewarm —' + (captured != null ? ' · snapshot ' + age(Date.now()-stamp({at:captured})) : '');
    const model = overview.status?.speaker_model ?? slowData?.model ?? 'Model unknown';
    rackSummary('slow',[model, slowData ? slowData.total?.estimate?.count + ' est. tok' :
      slowUnavailable ? 'X-ray unavailable' : 'Awaiting X-ray', gazeLabel,
      changedLayers.size + ' changed', inbox.counts ? steer.length + ' steer queued' : 'steer —'].join(' · '));
    if (!panelOpen.slow) return;
    const capabilities = [...list(registration.actuators),...list(registration.sensors)];
    const strips = [
      ['Gaze Anchor · ' + gazeLabel + ' · ' + ageLabel,command.owner_snapshot],
      ['Play profile · ' + (body?.play_profile ?? selectedBody().play_profile ?? '—') + ' · ' + capabilities.length + (capabilities.length === 1 ? ' capability' : ' capabilities'),capabilities],
      ['Inbox · ' + (inbox.counts ? pending + ' queued · ' + (inbox.counts.active ?? 0) + ' active · ' + steer.length + ' steer' : 'Unavailable'),
        {counts:inbox.counts,steer,direct_requests:inbox.direct_requests}]
    ];
    const key = JSON.stringify([strips,layers,[...changedLayers]]);
    if (key === slowPaint) return;
    slowPaint = key;
    const grounding = $('grounding'), target = $('slow-layers');
    rememberDetails(grounding); rememberDetails(target);
    grounding.replaceChildren(...strips.map(([title,value],index) => details(title,value,'grounding:' + index)));
    target.replaceChildren(...layers.map(item => {
      const node = item.id === 'L1' && typeof item.policy?.text === 'string' && item.policy.available !== false ? policyDetails(item) :
        details(item.id + ' · ' + item.title,item,'xray:' + item.id);
      if (changedLayers.has(item.id)) node.firstChild.append(make('span','CHANGED','badge'));
      return node;
    }));
  }
  const doneTask = task => ['done','completed','succeeded','delivered'].includes(task.status ?? task.state);
  const terminalTask = task => doneTask(task) || failedStatus(task.status ?? task.state) ||
    ['ended','canceled'].includes(task.status ?? task.state) || task.loop?.phase === 'ended';
  const phases = ['cond','work','verify','deliver','ended'];
  const taskName = task => task.title ?? task.name ?? task.description ?? task.id;
  let pickedTask, workPaint, loopPaint;
  // Live Fast/Slow loop context and the Factory task list + results queue, all as labelled rows.
  function renderLoops() {
    const native = object(overview.native), fast = object(native.fast_loop), slow = object(native.slow_loop), factory = object(native.factory);
    const key = JSON.stringify(native);
    if (key === loopPaint) return;
    loopPaint = key;
    const point = value => value && Number.isFinite(value.x) ? value.x + ',' + value.y + ',' + value.z : undefined;
    const motion = object(fast.motion), budget = object(fast.tick_budget), op = fast.active_op;
    const fastRows = make('dl');
    fields(fastRows,[['Active op',op ? op.op + ' ' + (op.args ?? '') : 'idle'],
      ['Position',point(motion.position)],['Owner distance',motion.owner_distance == null ? undefined : motion.owner_distance + ' blocks'],
      ['Activity',motion.activity],['Tick budget',budget.deadline_ms == null ? undefined :
        (budget.state === 'running' ? 'running · ' : 'last ' + (budget.used_ms ?? '—') + 'ms of ') + budget.deadline_ms + 'ms'],
      ['Recent receipts',list(fast.receipts).slice(0,4).map(item => item.op + ' ' + item.status + (item.ms == null ? '' : ' ' + item.ms + 'ms')).join(' · ') || undefined]],true);
    const goal = object(slow.active_goal), plan = object(slow.plan), prompt = object(slow.prompt_xray);
    const slowRows = make('dl');
    fields(slowRows,[['Goal',goal.title ? goal.title + ' · ' + goal.status : undefined],
      ['Plan',plan.action ? plan.action.skill + ' ' + plan.action.args : plan.reply || undefined],
      ['Plan model time',plan.model_ms == null ? undefined : plan.model_ms + 'ms'],
      ['Prompt X-ray',list(prompt.layers).length ? list(prompt.layers).map(layer => layer.id + (layer.available === false ? ' (n/a)' : layer.size_est == null ? '' : ' ~' + layer.size_est + 'tok')).join(' · ') : undefined],
      ['Recent observations',list(slow.observations).slice(0,3).map(item => item.summary).join(' | ') || undefined]],true);
    const xray = make('div',undefined,'native-xray');
    for (const layer of list(prompt.layers)) {
      const section = make('details'), title = layer.id + ' · ' + layer.title;
      section.append(make('summary',title),make('p',layer.available === false ? 'Not observed in native planner input' : layer.content ?? 'No content reported'));
      xray.append(section);
    }
    $('loop-context').replaceChildren(make('h3','Fast Loop'),fastRows,make('h3','Slow Loop'),slowRows,xray);
    const counts = object(factory.counts), taskList = make('ul',undefined,'factory-list');
    for (const task of list(factory.tasks)) taskList.append(make('li',[task.status,task.title,Number.isFinite(task.progress?.percent) ? task.progress.percent + '%' : null,
      task.capability_gap ? 'gap ' + task.capability_gap.op : null].filter(Boolean).join(' · ')));
    const results = make('ul',undefined,'factory-list');
    for (const result of list(factory.results)) results.append(make('li',[result.kind.replace('_',' '),result.outcome,result.summary,
      result.op,result.code].filter(Boolean).join(' · ')));
    $('factory-tasks').replaceChildren(make('p',['queued','running','done','failed'].map(name => (counts[name] ?? 0) + ' ' + name).join(' · '),'muted'),taskList);
    if (!list(factory.tasks).length) $('factory-tasks').append(make('p','No Factory tasks','empty'));
    $('factory-results').replaceChildren(results);
    if (!list(factory.results).length) $('factory-results').append(make('p','No results yet','empty'));
  }
  $('hide-housekeeping').addEventListener('change',renderWork);
  function renderWork() {
    const tasks = list(overview.tasks);
    const goal = list(overview.goals).find(item => ['active','running','open','pending'].includes(item.status ?? item.state));
    const goalName = goal ? taskName(goal) : 'No active goal';
    const work = projectWork({...overview,tasks:[]},[...actions.values()],Date.now(),!streamStale);
    const currentWork = work.task.startsWith('No current') ? null : work.task;
    const realTasks = tasks.filter(task => !task.housekeeping);
    const scoped = goal?.id == null ? realTasks : realTasks.filter(task => String(task.goal_id ?? task.goal) === String(goal.id));
    const active = realTasks.filter(task => !terminalTask(task) &&
      (task.loop?.phase || task.live_activity?.phase || ['active','running','working','claimed'].includes(task.status ?? task.state)));
    const rejection = task => {
      const verification = task.verification?.args;
      const verdict = task.verdict ?? verification?.verdict ?? verification?.status ?? verification?.ok;
      return verdict === false || ['reject','rejected','fail','failed','refused'].includes(verdict);
    };
    const digest = task => {
      const progress = object(task.progress ?? task.loop?.progress);
      const count = progress.cells_done ?? progress.done ?? progress.done_count;
      return Number.isFinite(progress.percent) ? Math.round(progress.percent) + '%' :
        Number.isFinite(count) && progress.total > 0 ? Math.round(count / progress.total * 100) + '%' : null;
    };
    rackSummary('work',[goalName,scoped.filter(doneTask).length + '/' + scoped.length + ' tasks',
      ...active.map(task => taskName(task) + (digest(task) ? ' ' + digest(task) : ' · ' + (task.loop?.phase ?? task.status))),
      ...(currentWork ? [currentWork] : []),
      realTasks.filter(rejection).length + ' verifier rejects'].join(' · '));
    if (!panelOpen.work) return;
    renderLoops();
    const visible = tasks.filter(task => !$('hide-housekeeping').checked || !task.housekeeping);
    const key = JSON.stringify([goal,visible,pickedTask]);
    if (key === workPaint) return;
    workPaint = key;
    $('work-goal').textContent = goalName;
    const activeCards = active.filter(task => visible.includes(task));
    $('worker-cards').replaceChildren(...activeCards.map(task => {
      const card = make('article',undefined,'worker');
      const loop = object(task.loop), activity = object(task.live_activity);
      const phase = loop.phase ?? activity.phase;
      const track = make('div',undefined,'phase-track');
      for (const step of phases) {
        const pill = make('span',step);
        if (step === phase) pill.setAttribute('aria-current','step');
        track.append(pill);
      }
      const digestFields = make('dl');
      fields(digestFields,[['WHAT',task.what ?? taskName(task)],['WHY',task.why ?? task.doneCondition ?? task.done_condition ?? goalName],
        ['HOW',task.how ?? activity.last_thought ?? activity.last_tool ?? task.handoff ?? loop.worker]],true);
      card.append(make('h3',loop.worker ?? task.worker ?? taskName(task)),track,digestFields);
      return card;
    }));
    const dag = $('task-dag');
    const index = new Map(visible.map(task => [String(task.id),task]));
    const rank = new Map();
    function depth(task,route = new Set()) {
      const id = String(task.id);
      if (rank.has(id)) return rank.get(id);
      if (route.has(id)) return 0;
      const next = new Set([...route,id]);
      const dependencies = list(task.depends_on).map(id => index.get(String(id))).filter(Boolean);
      const level = dependencies.length ? 1 + Math.max(...dependencies.map(item => depth(item,next))) : 0;
      rank.set(id,level); return level;
    }
    const ordered = [...visible].sort((a,b) => depth(a)-depth(b));
    dag.replaceChildren(...ordered.map(task => {
      const row = make('div',undefined,'dag-row');
      const select = item => {
        pickedTask = item.id;
        renderWork();
        $('task-inspector').firstChild?.focus();
      };
      const node = item => {
        const button = make('button',taskName(item));
        button.type = 'button'; button.title = taskName(item);
        button.setAttribute('aria-pressed',String(item.id === pickedTask));
        button.addEventListener('click',() => select(item)); return button;
      };
      for (const dependency of list(task.depends_on)) {
        const previous = index.get(String(dependency));
        row.append(previous ? node(previous) : make('small',dependency),make('span','→'));
      }
      row.append(node(task),make('small',task.status ?? task.state ?? '—'));
      return row;
    }));
    if (!ordered.length) empty(dag,'No tasks reported');
    const selected = index.get(String(pickedTask)), inspector = $('task-inspector');
    inspector.replaceChildren();
    if (!selected) return;
    const readout = make('dl'); readout.tabIndex = -1;
    fields(readout,[['Task',taskName(selected)],['Done condition',selected.doneCondition ?? selected.done_condition],
      ['Handoff',selected.handoff ?? selected.loop?.handoff],['Claim',selected.claim ?? selected.loop?.claim],
      ['Verdict',selected.verdict ?? selected.verification?.args ?? selected.verification]],true);
    const all = make('details'); all.append(make('summary','All fields'),structured(selected));
    inspector.append(copyJSON(selected),readout,all);
  }
`;
