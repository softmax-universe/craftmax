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
    <div id="loop-context"></div>
    <div id="worker-cards"></div><h3>Task dependencies</h3><div id="task-dag"></div><div id="task-inspector"></div>`],
  ['factory','Factory',factoryHTML],
  ['slow','Slow Prompt',`<div id="grounding" class="grounding"></div><div id="slow-layers"></div>`],
  ['bus','Coglets & Bus',`<div id="topology"></div><div id="coglet-inspector" hidden></div>
    <div class="row bus-filters" role="group" aria-label="Bus filters">
    ${['All','Intent','Adapter','Presence','Errors'].map(name =>
      `<button id="bus-${name.toLowerCase()}" type="button" aria-pressed="${['Intent','Adapter','Errors'].includes(name)}">${name}</button>`).join('')}
    </div><div id="bus-waterfall"></div>`],
];
export const rackHTML = `<aside id="instrument-rack" aria-label="Instrument rack">
  ${panels.map(([id,name,body]) => `<section class="instrument">
    <header><button id="${id}-toggle" class="disclosure" type="button" aria-controls="${id}-body" aria-expanded="false">${name}</button></header>
    <div id="${id}-body" class="instrument-body" hidden>${body}</div></section>`).join('')}
</aside>`;

export const rackScript = String.raw`
  const panelIds = ['memory','build','work','factory','slow','bus'];
  const panelNames = ['Memory','Build Plan','Work','Factory','Slow Prompt','Coglets & Bus'];
  const panelOpen = Object.fromEntries(panelIds.map(id => [id,loadPref(id,id === 'work') === true]));
  function setDisclosure(id,open,persist = true) {
    $(id === 'vitals' ? id : id + '-body').hidden = !open;
    $(id + '-toggle').setAttribute('aria-expanded',String(open));
    if (id !== 'vitals') panelOpen[id] = open;
    // Layout belongs to the user, not the current build/job or SSE snapshot.
    if (persist) savePref(id,open);
  }
  setDisclosure('vitals',loadPref('vitals',false) === true,false);
  $('vitals-toggle').addEventListener('click',() => { setDisclosure('vitals',$('vitals').hidden); renderVitals(); });
  for (const id of panelIds) {
    setDisclosure(id,panelOpen[id],false);
    $(id + '-toggle').addEventListener('click',() => { setDisclosure(id,!panelOpen[id]); renderRack(); });
  }
  function rackSummary(id,summary) {
    const button = $(id + '-toggle');
    const label = panelNames[panelIds.indexOf(id)] + ' · ' + summary;
    if (button.textContent !== label) button.textContent = label;
    button.title = label;
  }
  function renderRack() {
    renderBuild(); renderWork(); renderFactory(); renderSlow(); renderBus(); renderMemory(); renderTimeline(); renderKb();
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
    const all = make('details'); all.dataset.key = 'task:' + selected.id; all.append(make('summary','All fields'),structured(selected));
    inspector.append(copyJSON(selected),readout,all);
  }
`;