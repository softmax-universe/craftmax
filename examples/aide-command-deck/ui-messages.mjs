export const diagnosticsHTML = `<section id="diagnostics" class="popover" aria-label="Connection diagnostics" hidden>
  <dl id="diagnostic-fields"></dl>
  <button id="copy-trace" type="button">Copy Trace</button><p id="trace-status" role="status"></p>
  <details id="trace-fallback" hidden><summary>Session trace</summary><pre id="trace-text" tabindex="0"></pre></details>
</section>
<section id="error-popover" class="popover" aria-label="Unread errors" hidden><div id="errors"></div></section>`;

export const diagnosticsScript = String.raw`
  const readErrors = new Set();
  let renderedErrors, serverSession;
  // A snapshot from a different server session means the sidecar restarted: errors and
  // read-state belong to the dead session and must not keep the Errors badge red.
  function adoptServerSession(id) {
    if (typeof id !== 'string') return;
    if (serverSession !== undefined && serverSession !== id) { errors = []; readErrors.clear(); renderedErrors = undefined; }
    serverSession = id;
  }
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
  // Embedded provider JSON ({...}; usage={...}) is parsed into fields; the raw text
  // stays reachable only through the Copy JSON pill.
  function embeddedJSON(source) {
    const found = [];
    let rest = '', cursor = 0;
    for (let start = source.indexOf('{'); start >= 0; start = source.indexOf('{',cursor)) {
      let depth = 0, quoted = false, end = -1;
      for (let i = start; i < source.length && end < 0; i++) {
        const c = source[i];
        if (quoted) { if (c === '\\') i++; else if (c === '"') quoted = false; }
        else if (c === '"') quoted = true;
        else if (c === '{') depth++;
        else if (c === '}' && --depth === 0) end = i;
      }
      let parsed;
      if (end > 0) try { parsed = JSON.parse(source.slice(start,end + 1)); } catch (_) {}
      if (!parsed || typeof parsed !== 'object') { rest += source.slice(cursor,start + 1); cursor = start + 1; continue; }
      const label = /([A-Za-z_][\w.-]*)=\s*$/.exec(source.slice(cursor,start));
      rest += source.slice(cursor,label ? start - label[0].length : start);
      found.push({label:label?.[1],value:parsed}); cursor = end + 1;
    }
    return {text:(rest + source.slice(cursor)).replace(/\s*;\s*(?=;|$)/g,'').replace(/\s+/g,' ').replace(/^[\s;:,]+|[\s;:,]+$/g,''),found};
  }
  function errorSummary(entry) {
    const data = object(entry.data ?? entry), raw = data.message ?? data.error ?? data.hint;
    const source = typeof raw === 'string' ? raw : typeof raw?.message === 'string' ? raw.message : '';
    const {text:plain,found} = embeddedJSON(source);
    const detail = {};
    let code = typeof data.code === 'string' ? data.code : undefined, message = plain;
    for (const {label,value} of found) {
      const inner = object(value.error ?? value);
      code ??= typeof inner.code === 'string' ? inner.code : undefined;
      if (!message && typeof inner.message === 'string') message = inner.message;
      detail[label ?? (value.error ? 'error' : 'details')] = value;
    }
    if (!message && raw && typeof raw === 'object') message = text(raw.message ?? raw.error ?? raw);
    const fields = {...(code ? {code} : {}),message: message || 'Error',...(data.hint && data.hint !== raw ? {hint:data.hint} : {}),...detail};
    return {title:(code ? code + ' · ' : '') + (message || 'Error'),fields};
  }
  function errorItem(entry,key) {
    const {title,fields} = errorSummary(entry), node = make('details');
    if (key !== undefined) { node.dataset.key = String(key); node.open = expanded.get(String(key)) === true; }
    const body = make('div',undefined,'inspection'); body.append(copyJSON(entry),structured(fields));
    node.append(make('summary',title),body);
    return node;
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
          return errorItem(entry,'error:' + errorKey(entry));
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
