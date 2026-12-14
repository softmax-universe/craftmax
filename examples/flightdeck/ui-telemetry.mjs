import { spendHTML } from './ui-settings.mjs';
export const shellHTML = `<header class="topbar">
  <nav id="roster" aria-label="Fleet target lock"></nav>
  <button id="helper-add" type="button" aria-controls="helper-picker" aria-expanded="false" hidden>+ Helper</button>
  <div id="helper-picker" class="popover" aria-label="Add a helper" hidden>
    <label for="helper-name">Name (optional)</label>
    <input id="helper-name" type="text" maxlength="16" autocomplete="off" aria-describedby="helper-name-error">
    <span id="helper-name-error" role="status" hidden>Use up to 16 letters or digits.</span>
    <button id="helper-allay" type="button">Allay · Fly</button>
    <button id="helper-golem" type="button">Silicon Golem · Walk (9-stack)</button>
    <button id="helper-villager" type="button" disabled title="Unavailable for owner-scoped spawning">Villager</button>
  </div>
  <span id="helper-spawn-status" role="status" hidden></span>
  <button id="stop" type="button" title="Shift-click to stop the fleet">■ Stop</button>
  <button id="connection" type="button" aria-controls="diagnostics" aria-expanded="false">Connecting</button>
  <button id="unread-errors" type="button" aria-controls="error-popover" aria-expanded="false">⚠ Errors</button>
  ${spendHTML}
  <button id="settings" type="button" aria-controls="settings-popover" aria-expanded="false">Settings</button>
</header>`;

export const shellScript = String.raw`
  function loadPref(key, fallback) {
    try { const value = window.localStorage.getItem('flightdeck.' + key); return value == null ? fallback : JSON.parse(value); }
    catch (_) { return fallback; }
  }
  function savePref(key, value) {
    try { window.localStorage.setItem('flightdeck.' + key, JSON.stringify(value)); } catch (_) {}
  }
  const popovers = [['spend','spend-popover'],['connection','diagnostics'],['unread-errors','error-popover'],['settings','settings-popover']];
  function openPopover(id) {
    for (const [button, panel] of popovers) {
      $(panel).hidden = panel !== id;
      $(button).setAttribute('aria-expanded', String(panel === id));
    }
    if (id) showHelperPicker(false);
    if (id === 'settings-popover') { $('panel-settings').hidden = false; loadModels(); }
    renderDiagnostics();
  }
  for (const [button,panel] of popovers) $(button).addEventListener('click', () => openPopover($(panel).hidden ? panel : null));
  $('settings-close').addEventListener('click', () => { openPopover(null); $('settings').focus(); });
  const roster = $('roster'), splitter = $('splitter'), workspace = $('workspace');
  let rosterKey, selecting = false, spawning = false;
  const addHelper = $('helper-add'), helperPicker = $('helper-picker'), helperName = $('helper-name');
  const spawnStatus = $('helper-spawn-status');
  function showHelperPicker(open) {
    helperPicker.hidden = !open;
    addHelper.setAttribute('aria-expanded', String(open));
    if (open) {
      openPopover(null);
      $('helper-name-error').hidden = true;
      helperName.focus();
      showSpawnStatus('');
    }
  }
  function showSpawnStatus(text) {
    spawnStatus.textContent = text;
    spawnStatus.hidden = !text;
  }
  addHelper.addEventListener('click', () => showHelperPicker(helperPicker.hidden));
  for (const kind of ['allay','golem']) $('helper-' + kind).addEventListener('click', async () => {
    if (spawning || addHelper.hidden || helperPicker.hidden) return;
    const name = helperName.value;
    if (name && (name.length > 16 || /[^A-Za-z0-9]/.test(name))) {
      $('helper-name-error').hidden = false;
      helperName.focus();
      return;
    }
    spawning = true;
    showHelperPicker(false);
    addHelper.focus();
    addHelper.disabled = true;
    showSpawnStatus('Waiting for helper confirmation…');
    try {
      const result = await post('/api/helper/spawn', {kind, ...(name ? {name} : {})});
      if (result.confirmed) {
        helperName.value = '';
        showSpawnStatus(result.selected ? '' : 'Helper confirmed. Current target lock kept.');
      } else showSpawnStatus('Helper spawn unconfirmed.');
    } catch {
      showSpawnStatus('Helper spawn unavailable or unconfirmed.');
    } finally {
      spawning = false;
      addHelper.disabled = false;
    }
  });
  function renderIdentity() {
    const bodies = list(overview.bodies), id = selectedId();
    const key = JSON.stringify(bodies.map(body => [body.body,body.name,rosterVerb(body),body.body === id]));
    if (key !== rosterKey) {
      rosterKey = key;
      roster.replaceChildren(...bodies.map((body, index) => {
        const verb = rosterVerb(body);
        const button = make('button', (index < 9 ? (index + 1) + ' ' : '') + (body.name ?? body.body) +
          (verb ? ' · ' + verb : ''));
        button.type = 'button';
        button.title = button.textContent;
        button.setAttribute('aria-pressed',String(body.body === id));
        if (index < 9) button.setAttribute('aria-keyshortcuts',String(index + 1));
        button.addEventListener('click',() => selectTarget(body.body));
        return button;
      }));
      if (!bodies.length) roster.append(make('span','No live helpers','muted'));
    }
    const max = overview.status?.max_helpers_per_owner;
    addHelper.hidden = overview.status?.spawn_available !== true || !Number.isSafeInteger(max) || bodies.length >= max;
    if (addHelper.hidden) showHelperPicker(false);
    renderVitals();
    renderWhisper();
  }
  function rosterVerb(body) {
    const state = stateFor(body.body);
    return state.verb ?? state.active_task?.verb ?? body.verb ??
      (body.body === selectedId() ? overview.presence?.verb : null);
  }
  async function selectTarget(body) {
    if (selecting || body === selectedId()) return;
    selecting = true;
    voice.interrupt();
    try { await post('/api/helper',{body}); }
    catch(error) { $('chat-notice').textContent = 'Helper selection failed: ' + error.message; localError('Helper selection failed',error.message); }
    finally { selecting = false; }
  }
  $('stop').addEventListener('click', async event => {
    const button = $('stop');
    if (button.disabled) return;
    const target = selectedId();
    const bodies = event.shiftKey ? [...new Set(list(overview.bodies).map(body => body.body).filter(Boolean))]
      : target == null ? [] : [target];
    voice.interrupt();
    button.disabled = true;
    const requests = [post('/api/cancel',event.shiftKey ? {fleet:true} : {body:target})];
    for (const body of bodies) requests.push(post('/api/action',{op:'mc.stop',body,args:{}}).then(checkReceipt));
    const results = await Promise.allSettled(requests);
    button.disabled = false;
    const failures = results.flatMap((result,index) => result.status === 'rejected'
      ? [(index ? bodies[index-1] : 'Cancel') + ' · ' + result.reason.message] : []);
    $('chat-notice').textContent = failures.length ? failures.join(' · ') : 'Stop requested · waiting for streamed outcome';
    if (failures.length) localError('Stop request failed', failures.join(' · '));
  });
  function setSplit(value, persist = true) {
    const n = Number.isFinite(value) ? Math.max(35, Math.min(65,value)) : 50;
    workspace.style.setProperty('--split', n + '%');
    splitter.setAttribute('aria-valuenow',String(Math.round(n)));
    if (persist) savePref('split',n);
  }
  setSplit(loadPref('split',50), false);
  splitter.addEventListener('keydown',event => {
    const value = Number(splitter.getAttribute('aria-valuenow'));
    const split = {ArrowLeft:value-2,ArrowRight:value+2,Home:35,End:65}[event.key];
    if (split === undefined) return;
    event.preventDefault();
    setSplit(split);
  });
  let drag = null;
  splitter.addEventListener('pointerdown',event => {
    if (event.button !== 0) return;
    drag = event.pointerId;
    splitter.setPointerCapture(drag);
  });
  splitter.addEventListener('pointermove',event => {
    if (drag !== event.pointerId) return;
    const bounds = workspace.getBoundingClientRect();
    setSplit((event.clientX - bounds.left) / bounds.width * 100);
  });
  for (const type of ['pointerup','pointercancel','lostpointercapture']) splitter.addEventListener(type, () => { drag = null; });
  document.addEventListener('keydown',event => {
    if (event.key === 'Escape') {
      if (!helperPicker.hidden) { showHelperPicker(false); addHelper.focus(); }
      const open = popovers.find(([,panel]) => !$(panel).hidden);
      if (open) { openPopover(null); $(open[0]).focus(); }
    }
    if (event.repeat || event.isComposing || event.ctrlKey || event.altKey || event.metaKey ||
        /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable) return;
    if (event.key === '/') {
      event.preventDefault();
      $('chat-input').focus();
    }
    if (/^[1-9]$/.test(event.key)) {
      const body = list(overview.bodies)[Number(event.key)-1];
      if (body) { event.preventDefault(); void selectTarget(body.body); }
    }
  });
`;
