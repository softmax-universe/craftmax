export const memoryHTML = `<div class="row"><small>Read-only · remembered context is not world proof</small>
  <button id="memory-copy" class="badge" type="button">Copy JSON</button><span id="memory-copy-status" role="status"></span></div>
  <div id="memory-content"></div>`;

// Uses text nodes only: no raw JSON, even for nested bounds/materials.
export const memoryScript = String.raw`
  let memoryPaint;
  $('memory-copy').addEventListener('click',async () => {
    try {
      if (!navigator.clipboard?.writeText) throw Error('Clipboard unavailable');
      await navigator.clipboard.writeText(JSON.stringify({...object(overview.memory),inbox:list(slowData?.layers).find(l => l.id === 'L5') ?? null},null,2));
      $('memory-copy-status').textContent = 'Copied';
    } catch (_) { $('memory-copy-status').textContent = 'Copy unavailable'; }
  });
  function renderMemory() {
    const memory = object(overview.memory), world = object(memory.world), skills = object(memory.skills);
    const landmarks = list(world.landmarks), builds = list(world.builds), known = list(skills.known);
    rackSummary('memory',landmarks.length + ' landmarks · ' + builds.length + ' builds · ' + known.length + ' installed skills');
    if (!panelOpen.memory) return;
    const inbox = list(slowData?.layers).find(l => l.id === 'L5');
    const key = JSON.stringify([memory,inbox,streamStale]);
    if (key === memoryPaint) return;
    const target = $('memory-content'); target.replaceChildren();
    const scalar = value => ['string','number','boolean'].includes(typeof value) ? String(value) : '—';
    const point = value => value && ['x','y','z'].every(k => Number.isFinite(value[k]))
      ? ['x','y','z'].map(k => value[k]).join(', ') : '—';
    function copyPill(value) {
      const button = make('button','Copy JSON','badge'); button.type = 'button';
      button.addEventListener('click',async () => {
        try { await navigator.clipboard.writeText(JSON.stringify(value,null,2)); button.textContent = 'Copied'; }
        catch (_) { button.textContent = 'Copy unavailable'; }
      }); return button;
    }
    let group;
    function memoryGroup(id,title,value) {
      group = make('section'); group.id = 'memory-' + id;
      group.append(make('h2',title),make('small','memory/' + id + ' · read-only host projection'),copyPill(value));
      target.append(group);
    }
    function section(title,items,emptyLabel,renderItem) {
      const section = make('section'); section.append(make('h3',title));
      if (!items.length) section.append(make('p',emptyLabel,'empty'));
      for (const item of items) section.append(renderItem(item));
      (group ?? target).append(section);
    }
    function card(title,values) {
      const node = make('article',undefined,'worker'), dl = make('dl');
      fields(dl,values.filter(([,v]) => v !== undefined && v !== null),true);
      node.append(make('h4',scalar(title)),dl); return node;
    }
    const place = item => card(item.name ?? item.id,[['Kind',scalar(item.kind)],['Memory',scalar(item.fact)],
      ['Bounds',item.bbox ? point(item.bbox.min) + ' → ' + point(item.bbox.max) : undefined],
      ['Center',item.center ? point(item.center) : undefined],['Floor Y',Number.isFinite(item.floor_y) ? String(item.floor_y) : undefined],
      ['Doorway',item.doorway ? point(item.doorway.center) : undefined],
      ['Materials',list(item.materials).map(scalar).join(', ') || undefined],
      ['Build',typeof item.complete === 'boolean' ? item.complete ? 'Complete (remembered)' : 'Partial (remembered)' : undefined],
      ['Recorded',item.built_at || item.taught_at ? time(item.built_at ?? item.taught_at) : undefined],
      ['Gaze',item.gaze ? scalar(item.gaze) + (Number.isFinite(item.distance) ? ' · ' + item.distance + ' blocks' : '') : undefined]]);
    target.append(make('p',streamStale ? 'Stream stale · showing last observed memory' : 'Live observations · ' + (world.world ?? 'World not observed'),'empty'));
    memoryGroup('world','Build History & World-Memory',world);
    group.append(make('p',scalar(world.source),'empty'));
    section('World-Memory · Landmarks',landmarks,world.available ? 'No remembered landmarks' : 'World-Memory not observed',place);
    section('Recent builds',builds,'No remembered builds',place);
    section('Memory Update Log · memory/world',list(world.updates).slice().reverse(),'No memory updates yet',u => card(scalar(u.action),[['Time',u.at ? time(u.at) : scalar(u.timestamp)],['Coglet',scalar(u.coglet)],['Summary',scalar(u.summary)]]));
    const gaze = object(world.gaze);
    section('Gaze-grounded references',list(gaze.candidates),'No grounded references',place);
    if (gaze.selected) group.append(make('p','Selected reference · ' + scalar(gaze.selected)));
    if (gaze.question) group.append(make('p',scalar(gaze.question)));
    memoryGroup('skills','Skill Library',skills);
    section('Learned / verified skills',list(skills.learned),'No learned or verified skill records exposed',s => card(s.id,[['Description',scalar(s.description)],['Verification',scalar(s.status)],['Verified at',s.verified_at ? time(s.verified_at) : 'Not observed']]));
    section('Skill-Memory · Installed skills',known,'Skill catalog not observed',s => card(s.id,[
      ['Version',scalar(s.version)],['Operation',scalar(s.op)],['Description',scalar(s.description)],['Verification','Installed, not execution-verified']]));
    section('Active Recall · Recent selections / retrievals',list(skills.recalls),'No skill selections or retrievals observed',s => card(s.skill,[
      ['Source',scalar(s.source)],['Status',scalar(s.status)],['Time',time(s.at)]]));
    const receiptSeen = new Set();
    const receipts = list(skills.executions).filter(s => {
      const key = JSON.stringify([s.op,s.status,Math.floor(stamp(s) / 1000)]);
      return receiptSeen.has(key) ? false : receiptSeen.add(key);
    });
    section('Operation receipt observations (not skill verification)',receipts,'No skill execution receipts observed',s => card(s.op,[
      ['Result',scalar(s.status)],['Time',time(s.at)]]));
    const profile = object(memory.profile);
    memoryGroup('profile','User Profile & Requests',profile);
    section('Owner preferences',list(profile.preferences),'Owner preferences not exposed by this runtime',s => card(typeof s === 'string' ? s : s.name,[['Preference',scalar(s.value ?? s.text)]]));
    section('Standing rules',list(profile.rules),'Standing rules not exposed by this runtime',s => card(typeof s === 'string' ? s : s.name,[['Rule',scalar(s.value ?? s.text)]]));
    section('Requests & outcomes',list(profile.requests),'No observed user requests',s => card(s.text,[['Time',time(s.at)],['Outcomes',list(s.outcomes).map(e => scalar(e.op) + ' · ' + scalar(e.status)).join('; ') || 'No correlated adapter receipts'],['Replies',list(s.replies).map(scalar).join(' · ') || 'No correlated reply']]));
    section('Current episode',list(memory.episodes),'No episode entries observed',s => card(s.role,[['Message',scalar(s.text)],['Time',time(s.at)]]));
    section('Inbox memory entries',inbox?.available ? list(inbox.recent) : [],inbox?.available ? 'Inbox is empty' : 'Inbox memory not exposed by this runtime',s => card(s.type ?? s.id,[
      ['Stage',scalar(s.stage)],['Run',scalar(s.run)],['Messages',scalar(s.message_count)]]));
    memoryPaint = key;
  }
`;
