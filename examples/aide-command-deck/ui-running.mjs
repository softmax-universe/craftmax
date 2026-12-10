// Running coglets, policies, goals and factory task details.
// Pure source fragments: ui.mjs composes scripts in one browser IIFE.
// Browser names resolve in that shared scope, not in this server module.

export const runningHTML = String.raw`  <section id="panel-running" class="panel" role="tabpanel" aria-labelledby="tab-running" hidden>
    <h2>Coglets</h2><div id="coglets"></div><h2>Running policies</h2><pre id="policies"></pre><h2>Goals</h2><div id="goals"></div><h2>Tasks &amp; factory loops</h2><div id="tasks"></div>
  </section>
`;

export const runningScript = String.raw`  function renderRunning() { for (const id of ['coglets','goals','tasks']) rememberDetails($(id)); $('policies').textContent = json(selectedState().policies ?? selectedState().policy ?? 'unknown');
  renderTelemetry(); const coglets = $('coglets'); coglets.replaceChildren(); if (!list(overview.coglets).length) empty(coglets, 'No coglets reported. Health unknown.');
  for (const coglet of list(overview.coglets)) { const row = make('article', undefined, 'entry'); row.append(make('h3', coglet.name), make('p', 'Health: ' + text(coglet.health) + ' · ' + text(coglet.model), 'muted'));
  row.append(make('p', 'Calls ' + text(coglet.calls) + ' · p50 ' + text(coglet.p50_ms) + 'ms · p95 ' + text(coglet.p95_ms) + 'ms', 'muted')); row.append(details('Exact coglet', coglet, 'coglet:' + coglet.name)); coglets.append(row); }
  for (const [key, noun] of [['goals','goals'], ['tasks','tasks']]) { const target = $(key); target.replaceChildren(); if (!list(overview[key]).length) empty(target, 'No ' + noun + ' reported.');
  for (const item of list(overview[key])) { const data = object(item); const row = make('article', undefined, 'entry');
  row.append(make('h3', data.title ?? data.name ?? data.goal ?? data.id ?? item)); row.append(make('p', 'Status: ' + text(data.status ?? data.state), 'muted')); if (data.loop) {
  const loop = make('dl', undefined, 'loop-fields'); const value = object(data.loop); fields(loop, [['Phase', value.phase], ['Worker', value.worker ?? value.worker_id ?? (value.phase === 'work' ? 'active' : 'not active')], ['Verifier', value.verifier ?? value.verifier_id ?? (value.phase === 'verify' ? 'active' : 'not active')]], true); row.append(loop);
  row.append(details('Loop details', data.loop, key + ':' + data.id + ':loop')); } if (data.log_tail !== undefined) row.append(details('Log tail', data.log_tail, key + ':' + data.id + ':log'));
  if (data.verification !== undefined || data.links !== undefined) row.append(details('Verification & links', {verification:data.verification, links:data.links}, key + ':' + data.id + ':verification')); row.append(details('Full ' + (key === 'tasks' ? 'task' : 'goal') + ' · JSON', item, key + ':' + (data.id ?? data.name ?? data.title))); target.append(row); }
  } } `;
