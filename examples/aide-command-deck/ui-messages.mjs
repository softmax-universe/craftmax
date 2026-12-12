export const diagnosticsHTML = `<section id="diagnostics" class="popover" aria-label="Connection diagnostics" hidden>
  <dl id="diagnostic-fields"></dl>
  <button id="copy-trace" type="button">Copy Trace</button><p id="trace-status" role="status"></p>
  <details id="trace-fallback" hidden><summary>Session trace</summary><pre id="trace-text" tabindex="0"></pre></details>
</section>
<section id="error-popover" class="popover" aria-label="Unread errors" hidden><div id="errors"></div></section>`;

export const diagnosticsScript = String.raw`
  const readErrors = new Set();
  let renderedErrors;
  const errorKey = entry => String(entry.id ?? (entry.time + '|' + json(entry.data ?? entry)));
  function mergeErrors(incoming) {
    const entries = new Map(errors.map(entry => [errorKey(entry),entry]));
    for (const item of incoming) {
      const entry = typeof item === 'string' ? {type:'error',data:{message:item}} : item;
      entries.set(errorKey(entry),entry);
    }
    errors = [...entries.values()].slice(-LIMIT);
    if (readErrors.size > LIMIT * 2) {
      const retained = new Set(errors.map(errorKey));
      for (const key of readErrors) if (!retained.has(key)) readErrors.delete(key);
    }
  }
  function localError(message,hint) {
    mergeErrors([{id:'local-' + Date.now() + '-' + Math.random(),time:Date.now(),type:'error',data:{message,hint}}]);
    scheduleRender();
  }
  function renderDiagnostics() {
    const status = object(overview.status);
    const latest = [...actions.values()].findLast(action => Number.isFinite(action.latency_ms));
    const adapterKind = [status.adapter_kind,status.adapter,status.server_name,status.paper,status.paper_version].join(' ');
    const adapter = /fabric/i.test(adapterKind) ? 'Fabric' : /paper/i.test(adapterKind) ? 'Paper' : 'Adapter';
    const latency = status.latency_ms ?? latest?.latency_ms;
    const connected = !streamStale && status.connected === true;
    $('connection').textContent = (connected ? '● ' : '○ ') + adapter + (latency != null ? ' · ' + milliseconds(latency) : '');
    $('connection').title = transport;
    if (!$('diagnostics').hidden) fields($('diagnostic-fields'),[
      ['Transport',transport],['Adapter',status.connected === true ? 'Connected' : status.connected === false ? 'Disconnected' : 'Unknown'],
      ['Last event',lastEventAt == null ? '—' : age(Date.now()-lastEventAt)],['Snapshots',snapshots],
      ['Mode',status.mode],['Speaker',status.speaker_model],['Factory',status.factory_model]
    ],true);
    if (!$('error-popover').hidden) {
      for (const entry of errors) readErrors.add(errorKey(entry));
      const key = JSON.stringify(errors);
      if (key !== renderedErrors) {
        renderedErrors = key;
        const target = $('errors');
        rememberDetails(target);
        if (!errors.length) empty(target,'No errors reported');
        else target.replaceChildren(...[...errors].reverse().map(entry => {
          const data = entry.data ?? entry;
          return details(text(data.message ?? data.error ?? data),entry,'error:' + errorKey(entry));
        }));
      }
    }
    const unread = errors.filter(entry => !readErrors.has(errorKey(entry))).length;
    $('unread-errors').textContent = '⚠ Errors' + (unread ? ' · ' + unread : '');
    $('unread-errors').setAttribute('aria-label','Errors · ' + unread + ' unread');
    $('unread-errors').className = unread ? 'unread' : '';
  }
  $('copy-trace').addEventListener('click', async () => {
    const button = $('copy-trace');
    button.disabled = true;
    $('trace-status').textContent = 'Fetching trace…';
    try {
      const response = await fetch('/api/trace?format=md',{method:'GET',cache:'no-store'});
      if (!response.ok) throw Error('Trace request failed (' + response.status + ')');
      const trace = await response.text();
      try {
        await navigator.clipboard.writeText(trace);
        $('trace-status').textContent = 'Trace copied';
        $('trace-fallback').hidden = true;
      } catch (_) {
        $('trace-text').textContent = trace;
        $('trace-fallback').hidden = false;
        $('trace-fallback').open = true;
        $('trace-status').textContent = 'Clipboard unavailable · select and copy below';
      }
    } catch(error) { $('trace-status').textContent = error.message; }
    finally { button.disabled = false; }
  });
`;
