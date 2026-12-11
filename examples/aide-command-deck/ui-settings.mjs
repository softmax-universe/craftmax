// Helper selection, identity details and responsive controls drawer.
// Pure source fragments: ui.mjs composes scripts in one browser IIFE.
// Browser names resolve in that shared scope, not in this server module.

export const settingsHTML = native => String.raw`  <button id="drawer-scrim" type="button" aria-label="Close helper drawer" tabindex="-1"></button>
  <aside id="helper-drawer" class="identity" aria-label="Helper controls">
    <button id="drawer-close" type="button">Close controls</button>
    <strong id="identity-name">Helper unknown</strong>
    <label for="helper">Live helper<select id="helper" disabled><option value="">Waiting for catalog</option></select></label>
    <div id="owner-fields" class="metrics"></div>

    <div class="quick-actions" aria-label="Direct helper actions"><button id="action-follow" type="button">Follow owner</button><button id="action-goto" type="button">Go to owner</button><button id="action-stop" type="button">Stop</button><button id="action-inventory" type="button">Sync inventory</button></div>
    <div id="action-notice" class="notice" role="status"></div>
    <div id="helper-notice" class="notice" role="status"></div>
    ${native ? `<details><summary>Settings · Models</summary><form id="native-model-settings">
      <div id="model-pickers"></div><p id="model-note" class="muted"></p>
      <button id="save-native-models" type="submit">Save models</button><p id="model-notice" role="status"></p>
    </form></details>` : ''}
    <details><summary>Identity &amp; exact state</summary><dl id="identity-fields"></dl><pre id="identity-json">unknown</pre></details>
  </aside>
`;

export const identityScript = String.raw`  function renderIdentity() { const status = object(overview.status); const body = selectedBody();
  $('identity-name').textContent = typeof body === 'object' && body ? text(body.name ?? body.body) : 'Helper ' + text(body); const state = selectedState(); const owner = {...object(object(body).owner), ...object(state.owner)};
  fields($('owner-fields'), [['Play profile (host-derived)', object(body).play_profile ?? status.play_profile], ['Reply policy', status.reply_mode], ['Owner', owner.player ?? owner.name ?? owner.id], ['Online', owner.online], ['Away-work', owner.away_work], ['Claim', state.claim ?? object(body).claim]], false); renderTelemetry(); fields($('identity-fields'), [
  ['Body', typeof status.body === 'object' ? status.body?.body : status.body], ['Adapter', status.adapter], ['Connected', status.connected], ['Busy', status.busy], ['Speaker', status.speaker_model], ['Factory', status.factory_model], ['SHA', status.sha],
  ['Play profile', object(body).play_profile ?? status.play_profile], ['Reply policy', status.reply_mode], ['Kind', object(body).kind], ['Position', state.pos], ['HP', state.hp ?? state.health], ['Inventory', state.inventory], ['Active task', state.task ?? state.active_task], ['Server', status.server_name], ['Paper', status.paper], ['Version', status.paper_version], ['Flaps', status.flaps] ], true);
  $('identity-json').textContent = json({status: overview.status ?? 'unknown', selected_body: body ?? 'unknown', state, raw_state: overview.state ?? 'unknown'}); const helper = $('helper'); helper.replaceChildren();
  const bodies = list(overview.bodies); const selected = typeof status.body === 'object' ? status.body?.body : status.body; if (!bodies.some(body => body.body === selected)) {
  const option = make('option', selected ? 'Current: ' + text(selected) + ' (not in catalog)' : 'Select a live helper'); option.value = ''; helper.append(option); }
  for (const body of bodies) { if (body.body === undefined || body.body === null) continue; const option = make('option', text(body.name ?? body.body) + ' · ' + text(body.body));
  option.value = String(body.body); option.selected = body.body === selected; helper.append(option); }
  helper.disabled = !bodies.length; renderNativeModels(); }
  const nativeModelRoles = ['fast','slow','face','factory'];
  const nativeModelDraft = new Map();
  let modelStamp, nativeModelRevision = 0, nativeModelEdit = 0, nativeModelSaving = false;
  function observeNativeModels(status, snapshot = false) {
    if ((snapshot || Object.hasOwn(object(status), 'models')) &&
        json(object(status).models) !== json(object(overview.status).models)) nativeModelRevision++;
  }
  function syncNativeModelSave(choices) {
    $('save-native-models').disabled = nativeModelSaving || !choices.length ||
      [...nativeModelDraft.values()].some(edit => !choices.includes(edit.value));
  }
  function renderNativeModels() {
    const container = $('model-pickers');
    if (!container) return;
    const config = object(object(overview.status).models), stamp = json(config);
    const choices = list(config.choices);
    syncNativeModelSave(choices);
    if (stamp === modelStamp) return; modelStamp = stamp;
    container.replaceChildren();
    for (const role of nativeModelRoles) {
      const label = make('label', role[0].toUpperCase() + role.slice(1) + ' model');
      const select = make('select'); select.id = 'model-' + role; select.name = role;
      const selected = nativeModelDraft.get(role)?.value ?? object(config.selected)[role];
      for (const model of choices) {
        const option = make('option', model); option.value = model;
        option.selected = selected === model; select.append(option);
      }
      if (nativeModelDraft.has(role) && !choices.includes(selected)) {
        const option = make('option', selected); option.value = selected;
        option.selected = option.disabled = true; select.append(option);
      }
      select.addEventListener('change', () => {
        nativeModelDraft.set(role, { value: select.value, generation: ++nativeModelEdit });
        syncNativeModelSave(choices);
      });
      select.disabled = !choices.length; label.append(select); container.append(label);
    }
    $('model-note').textContent = config.note ?? 'Model settings unavailable on this host.';
  } `;

export const drawerScript = String.raw`const narrow = window.matchMedia('(max-width:859px)');
  let drawerOpen = false; function setDrawer(open, restore = true) { drawerOpen = open && narrow.matches;
  document.body.classList.toggle('drawer-open', drawerOpen); $('drawer-open').setAttribute('aria-expanded', String(drawerOpen)); $('helper-drawer').inert = narrow.matches && !drawerOpen;
  $('helper-drawer').setAttribute('role', drawerOpen ? 'dialog' : 'complementary'); if (drawerOpen) $('helper-drawer').setAttribute('aria-modal', 'true'); else $('helper-drawer').removeAttribute('aria-modal');
  $('workspace').inert = drawerOpen; document.querySelector('.telemetry').inert = drawerOpen; if (drawerOpen) $('drawer-close').focus();
  else if (restore && narrow.matches) $('drawer-open').focus(); } $('drawer-open').addEventListener('click', () => setDrawer(true));
  for (const id of ['drawer-close','drawer-scrim']) $(id).addEventListener('click', () => setDrawer(false)); document.addEventListener('keydown', event => { if (!drawerOpen) return;
  if (event.key === 'Escape') { event.preventDefault(); setDrawer(false); } if (event.key === 'Tab') { const nodes = [...$('helper-drawer').querySelectorAll('button:not(:disabled),select:not(:disabled),summary,input,textarea,[tabindex="0"]')];
  const first = nodes[0], last = nodes[nodes.length-1]; if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  } }); narrow.addEventListener('change', () => setDrawer(false, false));
  setDrawer(false, false); `;

export const helperEventsScript = String.raw`$('helper').addEventListener('change', async () => { const selected = $('helper').value;
  if (!selected) return; $('helper').disabled = true; $('helper-notice').textContent = 'Selecting helper…'; try { await post('/api/helper', {body:selected}); $('helper-notice').textContent = 'Selection accepted; identity follows the stream.'; }
  catch (error) { $('helper-notice').textContent = error.message; localError('Helper selection failed', error.message); } finally { renderIdentity(); } });
  $('native-model-settings')?.addEventListener('submit', async event => {
    event.preventDefault();
    const save = $('save-native-models');
    if (nativeModelSaving || save.disabled) return;
    const selected = {};
    for (const role of nativeModelRoles) selected[role] = $('model-' + role).value;
    const revision = nativeModelRevision, generation = nativeModelEdit;
    nativeModelSaving = save.disabled = true;
    try {
      const result = await post('/api/models', selected);
      if (revision === nativeModelRevision) overview.status = {...object(overview.status), models: result};
      for (const [role, edit] of nativeModelDraft) {
        if (edit.generation <= generation) nativeModelDraft.delete(role);
      }
      modelStamp = undefined;
      $('model-notice').textContent = 'Saved. Applies to the next model call.';
    } catch (error) { $('model-notice').textContent = error.message; }
    finally {
      nativeModelSaving = false;
      renderNativeModels();
    }
  });
`;