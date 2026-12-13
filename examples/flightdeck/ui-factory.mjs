// Factory panel: skill & coglet patching. Distinct from Work (Fast/Slow loop).
// The Factory observes skills and proposes patches; the Fast Loop applies them.
// Text-only DOM: pure source fragments composed into the shared browser scope.

export const factoryHTML = `<h2 id="factory-headline"></h2>
    <h3>Observed skills</h3><div id="factory-skills"></div>
    <h3>Skill gaps &amp; candidates</h3><div id="factory-candidates"></div>
    <h3>Patch tasks</h3><div id="factory-tasks"></div>
    <h3>Generated patches</h3><div id="factory-patches"></div>
    <h3>Fast Loop patch receipts</h3><div id="factory-receipts"></div>
    <h3>Results queue</h3><div id="factory-results"></div>
    <details id="factory-audit-details"><summary>Audit trail</summary><div id="factory-audit"></div></details>`;

export const factoryScript = String.raw`
  let factoryPaint;
  function listOf(target,items,label) {
    const node = make('ul',undefined,'factory-list');
    for (const item of items) node.append(make('li',item));
    target.replaceChildren(node);
    if (!items.length) target.append(make('p',label,'empty'));
  }
  function renderFactory() {
    const factory = object(object(overview.native).factory), ticketCounts = object(factory.counts);
    const skills = object(factory.skills), patches = object(factory.patches), pcounts = object(patches.counts);
    const patchList = list(patches.patches), installed = list(skills.installed), candidates = list(skills.candidates);
    const pending = patchList.filter(patch => patch.status === 'queued' || patch.status === 'running').length;
    const tasks = [...patchList.map(patch => ({ title: patch.summary, status: patch.status, phase: patch.stage,
      patch })), ...list(factory.tasks)];
    const counts = Object.fromEntries(['queued','running','done','failed'].map(status =>
      [status,(ticketCounts[status] ?? 0) + (pcounts[status] ?? 0)]));
    rackSummary('factory',[installed.length + ' skills observed',candidates.length + ' gaps',
      patchList.length + ' patches · ' + pending + ' pending',(pcounts.failed ?? 0) + ' rejected'].join(' · '));
    $('factory-badge').textContent = installed.length + '/' + candidates.length;
    $('factory-badge').title = installed.length + ' skills / ' + candidates.length + ' gaps';
    if (!panelOpen.factory) return;
    const key = JSON.stringify(factory);
    if (key === factoryPaint) return;
    factoryPaint = key;
    $('factory-headline').textContent = 'Skill & Coglet Patching';
    listOf($('factory-skills'),installed.map(skill => [skill.id,skill.op,skill.uses + ' used',
      skill.failures ? skill.failures + ' failed' : null].filter(Boolean).join(' · ')),'No skills observed');
    listOf($('factory-candidates'),candidates.map(item => [item.kind + ' ' + item.op,item.target,item.reason,item.code].filter(Boolean).join(' · ')),'No gaps observed');
    const taskList = make('ul',undefined,'factory-list');
    for (const task of tasks) taskList.append(make('li',[task.status,task.title,Number.isFinite(task.progress?.percent) ? task.progress.percent + '%' : null,
      task.capability_gap ? 'gap ' + task.capability_gap.op : null,task.patch ? 'patch ' + task.patch.kind + ':' + task.patch.target : null].filter(Boolean).join(' · ')));
    $('factory-tasks').replaceChildren(make('p',['queued','running','done','failed'].map(name => (counts[name] ?? 0) + ' ' + name).join(' · '),'muted'),taskList);
    if (!tasks.length) $('factory-tasks').append(make('p','No Factory tasks','empty'));
    const cards = patchList.map(patch => {
      const card = make('article',undefined,'worker patch');
      const head = make('h3');
      head.append(make('span',patch.target,'badge target-coglet'),make('span',' ' + patch.kind + ' ' + patch.op + ' · ' + patch.status + ' (' + patch.stage + ')'));
      card.append(head,make('p',patch.summary));
      return card;
    });
    $('factory-patches').replaceChildren(...cards);
    if (!cards.length) $('factory-patches').append(make('p','No patches generated','empty'));
    listOf($('factory-receipts'),list(patches.receipts).map(item => ['Fast Loop',item.status,item.kind + ' ' + item.target,item.code,
      item.ms == null ? null : Math.round(item.ms) + 'ms'].filter(Boolean).join(' · ')),'No patch receipts yet');
    const results = list(factory.results).map(result => [String(result.kind).replace('_',' '),result.outcome,result.summary,result.op,result.code].filter(Boolean).join(' · '));
    listOf($('factory-results'),results,'No results yet');
    listOf($('factory-audit'),list(patches.audit).map(item => [item.actor,item.event,item.patch.slice(0,12),item.detail].filter(Boolean).join(' · ')),'No audit entries');
  }
`;
