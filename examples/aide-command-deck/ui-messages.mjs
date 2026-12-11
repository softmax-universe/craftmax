// Event filtering, error history, unread badges and diagnostics markup.
// Pure source fragments: ui.mjs composes scripts in one browser IIFE.
// Browser names resolve in that shared scope, not in this server module.

export const messagesHTML = String.raw`  <section id="panel-messages" class="panel" role="tabpanel" aria-labelledby="tab-messages" hidden>
    <div class="chips" role="group" aria-label="Message category"><button type="button" data-filter="all" aria-pressed="true">All</button><button type="button" data-filter="actions" aria-pressed="false">Actions</button><button type="button" data-filter="bus" aria-pressed="false">Bus</button><button type="button" data-filter="state" aria-pressed="false">State</button><button type="button" data-filter="errors" aria-pressed="false">Errors</button></div>
    <div class="filters"><input id="message-search" type="search" aria-label="Search messages" placeholder="Search payloads, publisher, event…"><select id="message-type" aria-label="Filter event type"><option value="">All event types</option></select><button id="pause" type="button" aria-pressed="false">Pause</button></div>
    <small id="message-count"></small><div id="messages"></div>
  </section>
  <section id="panel-errors" class="panel" role="tabpanel" aria-labelledby="tab-errors" hidden><p class="muted">Server errors and local request / stream diagnostics.</p><div id="errors"></div></section>
  <details class="diagnostics"><summary>Connection diagnostics</summary><div id="diagnostic-fields" class="metrics"></div><pre id="diagnostic-json"></pre></details>
`;

export const errorsScript = String.raw`function errorKey(entry) {
  return text(entry.id ?? (text(entry.time) + '|' + json(entry.data ?? entry))); } function updateBadge() {
  const unread = errors.filter(entry => !readErrors.has(errorKey(entry))).length; $('error-badge').textContent = unread ? String(unread) : ''; $('unread-errors').textContent = 'Errors · ' + unread + ' unread';
  $('unread-errors').className = unread ? 'unread' : ''; $('tab-errors').setAttribute('aria-label', 'Errors' + (unread ? ', ' + unread + ' unread' : '')); }
  function markVisibleErrors() { if (activeTab === 'errors' && !$('inspector-dock').hidden) for (const entry of errors) readErrors.add(errorKey(entry)); updateBadge(); }
  function addError(entry) { const key = errorKey(entry); if (!errors.some(item => errorKey(item) === key)) errors.push(entry);
  errors = errors.slice(-LIMIT); markVisibleErrors(); renderErrors(); updateBadge();
  } function localError(message, hint) { addError({id:'local-' + Date.now() + '-' + Math.random(), time:Date.now(), type:'error', data:{message, hint}});
  } function renderErrors() { const target = $('errors'); rememberDetails(target); target.replaceChildren();
  if (!errors.length) return empty(target, 'No errors reported in this snapshot.'); for (const entry of [...errors].reverse()) { const data = object(entry.data ?? entry);
  const row = make('article', undefined, 'entry'); row.append(make('small', time(entry.time)), make('p', data.message ?? data.error ?? entry, 'text bad')); if (data.hint) row.append(make('p', data.hint, 'text muted'));
  row.append(details('Full diagnostic', entry, 'error:' + errorKey(entry))); target.append(row); } }
`;

export const messagesScript = String.raw`function renderMessages() {
  const source = paused ? frozenMessages : messages; const select = $('message-type'); const chosen = select.value;
  const types = [...new Set(source.map(entry => text(entry.type)))].sort(); select.replaceChildren(); const all = make('option', 'All event types'); all.value = ''; select.append(all);
  if (chosen && !types.includes(chosen)) types.push(chosen); for (const type of types) { const option = make('option', type); option.value = type; select.append(option); } select.value = chosen;
  const query = $('message-search').value.toLowerCase(); const category = entry => messageFilter === 'all' || (messageFilter === 'actions' ? entry.type.startsWith('action.') : messageFilter === 'bus' ? entry.type === 'bus' : messageFilter === 'state' ? entry.type === 'state.update' : entry.type === 'error'); const filtered = source.filter(entry => category(entry) && (!chosen || entry.type === chosen) && json(entry).toLowerCase().includes(query));
  $('message-count').textContent = filtered.length + ' / ' + source.length + ' retained events · ' + (paused ? 'paused view; live capture continues' : 'live') + ' · latest ' + LIMIT + ' retained'; const target = $('messages'); rememberDetails(target); target.replaceChildren(); if (!filtered.length) return empty(target, 'No matching events.');
  for (const entry of [...filtered].reverse()) { const row = make('article', undefined, 'entry'); const data = object(entry.data);
  const meta = [data.publisher, data.direction, data.status, data.latency_ms == null ? undefined : text(data.latency_ms) + 'ms'].filter(value => value !== undefined).map(text).join(' · '); row.append(make('small', time(entry.time) + ' · ' + text(entry.id)), details(text(entry.type) + (meta ? ' · ' + meta : ''), entry, 'message:' + (entry.id ?? errorKey(entry)))); target.append(row);
  } } `;

export const messageEventsScript = String.raw`for (const chip of document.querySelectorAll('[data-filter]')) chip.addEventListener('click', () => {
  messageFilter = chip.dataset.filter; for (const button of document.querySelectorAll('[data-filter]')) button.setAttribute('aria-pressed', String(button === chip)); renderMessages();
  }); $('message-type').addEventListener('change', renderMessages); $('pause').addEventListener('click', () => {
  paused = !paused; if (paused) frozenMessages = messages.slice(); $('pause').textContent = paused ? 'Resume' : 'Pause'; $('pause').setAttribute('aria-pressed', String(paused)); renderMessages();
});
`;
