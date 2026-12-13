import {memoryHTML} from './ui-memory.mjs';
import { factoryHTML } from './ui-factory.mjs';
const panels = [
  ['memory','Memory',memoryHTML],
  ['build','Build Plan',`<div id="preview-bar" class="preview-bar" role="group" aria-label="Ghost preview approval" hidden>
      <span id="preview-text"></span>
      <button id="preview-clear" type="button">✕ Clear Ghost</button>
    </div>
<div class="row build-tools"><span class="viewport-hint">Drag to rotate · scroll or pinch to zoom</span><button id="view-reset" type="button" title="Reset rotation and zoom">Reset</button><output id="build-elevation"></output></div>
    <div id="build-parts" class="part-list" aria-label="Isolate part"></div>
    <div id="part-actions" class="row" hidden><span id="part-target"></span>
      <button id="steer-part" type="button">Steer Part…</button>
      <button id="retry-stance" type="button" hidden>Retry from Stance</button></div>
    <figure><figcaption>Isometric · full build · drag to rotate, scroll or pinch to zoom</figcaption><canvas id="build-iso" width="640" height="300" aria-label="Isometric build projection"></canvas></figure>
    <figure><figcaption>Floorplan · Y layer</figcaption><canvas id="build-floor" width="640" height="300" aria-label="Build layer with helper reach and owner gaze"></canvas></figure>
    <small id="build-legend">Confirmed · dashed planned · amber in flight · pink refused · cyan helper reach (all helpers, 4.0 m) · amber dashed claim · violet floor_y · white gaze</small>
    <p id="voxel-hover" role="status"></p><div id="voxel-inspection" hidden></div>
    <details id="materials"><summary>Materials</summary><ul id="material-list"></ul></details>`],
  ['work','Work',`<h2 id="work-goal"></h2>
    <label><input id="hide-housekeeping" type="checkbox" checked> Hide craftmax.md syncs</label>

    <div id="worker-cards"></div><h3>Task dependencies</h3><div id="task-dag"></div><div id="task-inspector"></div>`],
  ['factory','Factory',factoryHTML],
  ['slow','Prompts',`<div id="loop-context"></div><h3>Slow prompt X-ray</h3><div id="grounding" class="grounding"></div><div id="slow-layers"></div>`],
  ['bus','Coglets & Bus',`<div id="topology"></div><div id="coglet-inspector" hidden></div>
    <div class="row bus-filters" role="group" aria-label="Bus filters">
    ${['All','Intent','Adapter','Presence','Errors'].map(name =>
      `<button id="bus-${name.toLowerCase()}" type="button" aria-pressed="${['Intent','Adapter','Errors'].includes(name)}">${name}</button>`).join('')}
    </div><div id="bus-waterfall"></div>`],
];
const tabs = ['memory','build','factory','bus','slow'].map(id => panels.find(panel => panel[0] === id));
export const rackHTML = `<aside id="instrument-rack" aria-label="Instrument rack">
  <header id="current-work" aria-label="Currently Working On">
    <div class="row"><h2>Currently Working On</h2><span id="current-status" class="status-pill"></span></div>
    <strong id="current-goal">No active goal</strong>
    <div class="row"><span id="current-verb">Idle</span><output id="current-count"></output></div>
    <progress id="current-progress" max="100" value="0" aria-label="Work progress"></progress>
  </header>
  <div id="rack-tabs" role="tablist" aria-label="Right pane sections">
    ${tabs.map(([id,name]) => `<button id="${id}-toggle" role="tab" type="button" aria-controls="${id}-body" aria-selected="false"><span>${name}</span><span id="${id}-badge" class="rack-badge"></span></button>`).join('')}
  </div>
  <div id="rack-content">
    ${tabs.map(([id,,body]) => `<section id="${id}-body" class="instrument-body" role="tabpanel" aria-labelledby="${id}-toggle" tabindex="0" hidden>${body}${id === 'build' ? `<details id="work-body"><summary id="work-toggle">Task details</summary>${panels.find(panel => panel[0] === 'work')[2]}</details>` : ''}</section>`).join('')}
  </div>
</aside>`;

export const rackScript = String.raw`
  const panelIds = ['memory','build','factory','bus','slow'];
  const panelNames = {memory:'Memory',build:'Build Plan',work:'Work',factory:'Factory',slow:'Prompts',bus:'Coglets & Bus'};
  let rackTab = loadPref('right-tab','build');
  if (!panelIds.includes(rackTab)) rackTab = 'build';
  const panelOpen = {};
  function selectRackTab(id,persist = true) {
    if (!panelIds.includes(id)) return;
    rackTab = id;
    for (const key of panelIds) {
      const active = key === id, button = $(key + '-toggle');
      panelOpen[key] = active;
      $(key + '-body').hidden = !active;
      button.setAttribute('aria-selected',String(active));
      button.tabIndex = active ? 0 : -1;
    }
    panelOpen.work = id === 'build';
    if (persist) savePref('right-tab',id);
  }
  function setDisclosure(id,open,persist = true) {
    if (id !== 'vitals') { if (open) selectRackTab(id,persist); return; }
    $('vitals').hidden = !open;
    $('vitals-toggle').setAttribute('aria-expanded',String(open));
    if (persist) savePref(id,open);
  }
  setDisclosure('vitals',loadPref('vitals',false) === true,false);
  $('vitals-toggle').addEventListener('click',() => { setDisclosure('vitals',$('vitals').hidden); renderVitals(); });
  selectRackTab(rackTab,false);
  for (const id of panelIds) {
    $(id + '-toggle').firstChild.textContent = panelNames[id];
    $(id + '-toggle').addEventListener('click',() => { selectRackTab(id); renderRack(); });
    $(id + '-toggle').addEventListener('keydown',event => {
      const index = panelIds.indexOf(id);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? panelIds.length - 1 :
        event.key === 'ArrowRight' ? (index + 1) % panelIds.length :
        event.key === 'ArrowLeft' ? (index + panelIds.length - 1) % panelIds.length : -1;
      if (next < 0) return;
      event.preventDefault(); selectRackTab(panelIds[next]); renderRack(); $(panelIds[next] + '-toggle').focus();
    });
  }
  function rackSummary(id,summary) {
    const button = $(id + '-toggle');
    button.title = panelNames[id] + ' · ' + summary;
    if (id === 'work') button.textContent = button.title;
  }
  function renderRack() {
    renderCurrentWork();
    renderBuild(); renderWork(); renderFactory(); renderSlow(); renderBus(); renderMemory(); renderTimeline(); renderKb();
    if (panelOpen.slow) renderLoops();
  }
  // This header lives outside rack-content: only the selected panel scrolls.
  function renderCurrentWork() {
    const native = object(overview.native), slow = object(native.slow_loop), status = object(overview.status);
    const nativeGoal = object(slow.active_goal);
    const goal = list(overview.goals).find(item => !terminalTask(item) && ['active','running','open','pending'].includes(item.status ?? item.state)) ?? (!terminalTask(nativeGoal) ? nativeGoal : {});
    const task = list(overview.tasks).find(item => !item.housekeeping && !terminalTask(item) && item.loop?.worker !== 'factory');
    const mission = list(object(overview.intent).inspectors).find(item => item.id === 'slow' && item.status !== 'idle');
    const plan = plans.get(selectedId());
    const runningPlan = plan && plan.job_status === 'running';
    const rawProgress = mission?.progress ?? task?.progress ?? task?.loop?.progress ?? goal.progress ?? nativeGoal.progress ?? (runningPlan ? plan : null);
    const ratio = typeof rawProgress === 'string' ? rawProgress.match(/^(\d+)\/(\d+)$/) : null;
    const progress = ratio ? {done:Number(ratio[1]),total:Number(ratio[2])} : object(rawProgress);
    const done = progress.cells_done ?? progress.done ?? progress.done_count;
    const total = progress.total ?? progress.cells_total;
    const hasCount = Number.isFinite(done) && Number.isFinite(total) && total > 0;
    const percent = hasCount ? done / total * 100 : progress.percent;
    const clean = value => String(value ?? '').replace(/\[[^\]]*\]|<[^>]*>/g,'').replace(/\s+/g,' ').trim();
    const title = clean(goal.title ?? goal.name ?? task?.title).replace(/\s+\(\d+\/\d+\)$/, '');
    $('current-goal').textContent = title || 'No active goal';
    const stale = streamStale || status.connected === false;
    const verb = stale ? 'Status unavailable' : status.hud || overview.presence?.label || selectedBody().verb || (task ? taskName(task) : 'Idle');
    $('current-verb').textContent = clean(verb) || 'Idle';
    $('current-count').textContent = stale ? '—' : hasCount ? done + '/' + total : Number.isFinite(percent) ? Math.round(percent) + '%' : '—';
    $('current-progress').value = stale || !Number.isFinite(percent) ? 0 : Math.max(0,Math.min(100,percent));
    const pill = $('current-status');
    pill.textContent = stale ? 'Offline' : mission?.status ?? task?.status ?? goal.status ?? (verb === 'Idle' ? 'Idle' : 'Working');
    pill.dataset.tone = stale ? 'error' : pill.textContent === 'Idle' ? 'info' : 'working';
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
    const prose = make('div',undefined,'policy-text'); prose.append(structured(policy.text));
    body.append(prose,make('p',[policy.source,policy.estimate?.count != null ? '~' + policy.estimate.count + ' tok' : null,
      policy.truncated ? 'truncated' : null].filter(Boolean).join(' · '),'muted'));
    node.append(make('summary',item.id + ' · ' + item.title),body);
    return node;
  }
  function refreshInstruments() {
    void refreshBuild();
    void refreshSlow();
  }
  function renderSlow() { return retainUI($('slow-body'),paintSlow); }
  function paintSlow() {
    const layers = list(slowData?.layers);
    const layer = id => layers.find(item => item.id === id) ?? {};
    const registration = layer('L2'), command = layer('L3'), inbox = layer('L5');
    const gaze = command.owner_snapshot?.looking_at;
    const outOfClaim = gazeOutsideClaim(gaze);
    const gazeLabel = (gaze ? [gaze.block,xyz(gaze)].filter(Boolean).join(' · ') : 'No gaze target') + (outOfClaim ? ' · ⚠ outside claim' : '');
    const body = list(registration.bodies).find(item => item.body === selectedId());
    const pending = Number(inbox.counts?.queued ?? 0) + Number(inbox.counts?.sending ?? 0);
    const steer = list(inbox.recent).filter(item => (item.type === 'steer' || item.metadata?.source === 'steer') &&
      ['queued','sending','active'].includes(item.stage));
    const prewarm = overview.status?.prewarm_at ?? command.prewarm_at ?? prewarmTimes.get(selectedId());
    const captured = command.owner_snapshot?.captured_at;
    const ageLabel = prewarm != null ? 'prewarm ' + age(Date.now()-stamp({at:prewarm})) :
      'prewarm —' + (captured != null ? ' · snapshot ' + age(Date.now()-stamp({at:captured})) : '');
    const model = overview.status?.speaker_model ?? slowData?.model ?? 'Model —';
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
    const key = JSON.stringify([strips,layers,[...changedLayers],outOfClaim]);
    if (key === slowPaint) return;
    slowPaint = key;
    const grounding = $('grounding'), target = $('slow-layers');
    rememberDetails(grounding); rememberDetails(target);
    grounding.replaceChildren(...strips.map(([title,value],index) => {
      const node = details(title,value,'grounding:' + index);
      if (index === 0 && outOfClaim) { const badge = make('span','OUTSIDE CLAIM','badge warn'); badge.dataset.badge = 'gaze-claim'; node.firstChild.append(badge); }
      return node;
    }));
    target.replaceChildren(...layers.map(item => {
      const node = item.id === 'L1' && typeof item.policy?.text === 'string' && item.policy.available !== false ? policyDetails(item) :
        details(item.id + ' · ' + item.title,item,'xray:' + item.id);
      if (changedLayers.has(item.id)) node.firstChild.append(statusPill('Changed','working'));
      return node;
    }));
  }
  function statusPill(label,tone = 'info') { const pill = make('span',label,'status-pill'); pill.dataset.tone = tone; return pill; }
  const doneTask = task => ['done','completed','succeeded','delivered'].includes(task.status ?? task.state);
  const terminalTask = task => doneTask(task) || failedStatus(task.status ?? task.state) ||
    ['ended','canceled'].includes(task.status ?? task.state) || task.loop?.phase === 'ended';
  const phases = ['cond','work','verify','deliver','ended'];
  const taskName = task => task.title ?? task.name ?? task.description ?? task.id;
  let pickedTask, workPaint, loopPaint;
  // Live Fast/Slow loop context and the Factory task list + results queue, all as labelled rows.
  function renderLoops() {
    const native = object(overview.native), fast = object(native.fast_loop), slow = object(native.slow_loop);
    const key = JSON.stringify(native);
    if (key === loopPaint) return;
    loopPaint = key;
    const point = value => value && Number.isFinite(value.x) ? value.x + ',' + value.y + ',' + value.z : undefined;
    const motion = object(fast.motion), budget = object(fast.tick_budget), op = fast.active_op;
    const fastRows = make('dl');
    fields(fastRows,[['Concierge prompt',fast.concierge?.size_est == null ? undefined : fast.concierge.prompt_bytes + ' bytes · ~' + fast.concierge.size_est + ' tok'],
      ['Concierge latency',fast.concierge?.ms == null ? undefined : milliseconds(fast.concierge.ms) + ' · ' + fast.concierge.turns + '/2 turns'],['Active op',op ? op.op + ' ' + (op.args ?? '') : 'idle'],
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
      section.dataset.key = 'native-layer:' + layer.id;
      section.append(make('summary',title),(layer.available === false || layer.content == null) ? make('p',layer.available === false ? 'Not part of the native planner input' : 'No content reported') : structured(layer.content,'content'));
      xray.append(section);
    }
    $('loop-context').replaceChildren(make('h3','Fast Loop'),fastRows,make('h3','Slow Loop'),slowRows,xray);
  }
  $('hide-housekeeping').addEventListener('change',renderWork);
  function renderWork() { return retainUI($('work-body'),paintWork); }
  function paintWork() {
    // Factory patch tasks belong to the Factory panel, not Work.
    const tasks = list(overview.tasks).filter(task => task.loop?.worker !== 'factory');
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
    const slowMission = list(object(overview.intent).inspectors).find(item => item.id === 'slow');
    const p = object(slowMission?.progress);
    const mission = slowMission && slowMission.status !== 'idle' ? 'Mission ' + text(slowMission.status) +
      (p.total > 0 ? ' ' + p.done + '/' + p.total + ' ' + text(p.unit) : '') : null;
    rackSummary('work',[goalName,scoped.filter(doneTask).length + '/' + scoped.length + ' tasks',
      ...(mission ? [mission] : []),
      ...active.map(task => taskName(task) + (digest(task) ? ' ' + digest(task) : ' · ' + (task.loop?.phase ?? task.status))),
      ...(currentWork ? [currentWork] : []),
      realTasks.filter(rejection).length + ' verifier rejects'].join(' · '));
    if (!panelOpen.work) return;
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
    const all = make('details'); all.dataset.key = 'task:' + selected.id; all.append(make('summary','All fields'),structured(selected));
    inspector.append(copyJSON(selected),readout,all);
  }
`;