export const nativeModelsHTML = `<section id="panel-settings"><h2>Native models</h2><form id="native-model-settings"><table class="model-table"><thead><tr><th scope="col">Role</th><th scope="col">Model</th><th scope="col">Type / Status</th></tr></thead><tbody id="model-pickers"></tbody></table><p id="model-note"></p><button id="save-native-models" type="submit">Save models</button><p id="model-notice" role="status"></p></form></section>`;
export const nativeModelsScript = String.raw`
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
      const row = make('tr'), label = make('th',role[0].toUpperCase() + role.slice(1)); label.setAttribute('scope','row');
      const cell = make('td'), status = make('td');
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
        status.textContent = choices.includes(select.value) ? 'Draft' : 'Unavailable';
        syncNativeModelSave(choices);
      });
      select.disabled = !choices.length; select.setAttribute('aria-label',role + ' model');
      status.textContent = !choices.length ? 'Unavailable' : nativeModelDraft.has(role) ? 'Draft' : list(config.active).includes(role) ? 'Model · active' : 'Deterministic · choice retained';
      status.className = 'muted'; cell.append(select); row.append(label,cell,status); container.append(row);
    }
    $('model-note').textContent = config.note ?? 'Model settings unavailable on this host.';
  }  $('native-model-settings')?.addEventListener('submit', async event => {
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

  const renderModels = renderNativeModels;
  const loadModels = renderNativeModels;
`;
