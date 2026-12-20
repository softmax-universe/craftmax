// Serialized with the deck: configuration belongs to the resident daemon, not this UI.
export function mountSettings({ document, queryRoute }) {
  const node = id => document.getElementById(id);
  const fields = [
    { key: 'planner_model', id: 'setting-planner-model', custom: true },
    { key: 'realtime_stt_model', id: 'setting-realtime-stt-model', custom: false },
    { key: 'wav_stt_model', id: 'setting-wav-stt-model', custom: false },
  ];
  const providerLabels = {
    openai_configured: 'OpenAI',
    openrouter_configured: 'OpenRouter',
    custom_endpoint: 'Custom endpoint',
    realtime_stt_configured: 'Realtime STT',
    wav_stt_configured: 'Recorded STT',
  };
  let loaded = false, pending = null, busy = false, epoch = 0;
  const status = text => { const el = node('settings-status'); if (el) el.textContent = text; };
  const controls = enabled => {
    for (const id of ['settings-save', 'settings-reset']) {
      const el = node(id); if (el) el.disabled = !enabled;
    }
    for (const f of fields) {
      const sel = node(`${f.id}-preset`); if (sel) sel.disabled = !enabled;
      if (f.custom) { const inp = node(f.id); if (inp) inp.disabled = !enabled; }
    }
  };
  controls(false);
  function makeOption(value, label, disabled = false) {
    const option = document.createElement?.('option');
    if (!option) return null;
    option.value = value;
    option.textContent = label;
    option.disabled = !!disabled;
    return option;
  }
  function renderProviders(map) {
    const providers = node('settings-providers');
    if (!providers) return;
    providers.textContent = '';
    for (const [name, available] of Object.entries(map)) {
      if (name === 'has_any_key') continue;
      if (name === 'custom_endpoint' && !available) continue;
      const known = Object.hasOwn(providerLabels, name);
      const label = known ? providerLabels[name] : `${name}: ${available ? 'available' : 'unavailable'}`;
      const chip = document.createElement?.('span');
      if (chip) {
        chip.className = 'status-pill';
        chip.setAttribute?.('data-ok', String(!!available));
        chip.textContent = label;
        chip.title = `${label}: ${available ? 'configured' : 'unavailable'}`;
        providers.append(chip);
      } else {
        providers.textContent += `${label} · `;
      }
    }
  }
  function populateSelect(select, field, presets, defaultVal, override) {
    select.textContent = '';
    const defLabel = defaultVal ? `Default (${defaultVal})` : 'Use default';
    const defOpt = makeOption('', defLabel, false);
    if (defOpt) select.append(defOpt);
    const appendPreset = (parent, preset) => {
      const label = preset.label ?? `${preset.id}${preset.available ? '' : ' (unavailable)'}`;
      const opt = makeOption(preset.id, label, !preset.available);
      if (opt) parent.append(opt);
    };
    if (field.custom) {
      const direct = presets.filter(p => !String(p.id).includes('/'));
      const routed = presets.filter(p => String(p.id).includes('/'));
      if (direct.length && routed.length) {
        const directAvail = direct.some(p => p.available);
        const routedAvail = routed.some(p => p.available);
        const groups = routedAvail && !directAvail
          ? [['OpenRouter', routed], ['OpenAI', direct]]
          : [['OpenAI', direct], ['OpenRouter', routed]];
        for (const [groupLabel, list] of groups) {
          const group = document.createElement?.('optgroup');
          if (group) {
            group.label = groupLabel;
            for (const preset of list) appendPreset(group, preset);
            select.append(group);
          } else {
            for (const preset of list) appendPreset(select, preset);
          }
        }
      } else {
        for (const preset of presets) appendPreset(select, preset);
      }
      const customOpt = makeOption('__custom__', 'Custom…', false);
      if (customOpt) select.append(customOpt);
    } else {
      for (const preset of presets) appendPreset(select, preset);
      if (override != null && !presets.some(p => p.id === override)) {
        const currentOpt = makeOption(override, `${override} (current)`, false);
        if (currentOpt) select.append(currentOpt);
      }
    }
  }
  function render(data) {
    if (!data?.ok || !data.active || !data.defaults || !data.overrides || !data.providers || !data.presets) {
      throw Error('Invalid settings response');
    }
    renderProviders(data.providers);
    for (const f of fields) {
      const select = node(`${f.id}-preset`);
      const badge = node(`${f.id}-badge`);
      const override = data.overrides[f.key];
      const activeVal = data.active[f.key] ?? 'none';
      const defaultVal = data.defaults[f.key] ?? '';
      const presets = data.presets[f.key] ?? [];
      if (badge) {
        badge.textContent = override == null ? 'Default' : 'Override';
        badge.setAttribute?.('data-state', override == null ? 'default' : 'override');
        badge.title = `Active: ${activeVal} · Default: ${defaultVal || 'none'}`;
      }
      if (select) populateSelect(select, f, presets, defaultVal, override);
      if (f.custom) {
        const input = node(f.id);
        const isCustom = override != null && !presets.some(p => p.id === override);
        if (input) {
          input.value = override ?? '';
          input.placeholder = defaultVal || 'Enter model ID…';
          input.hidden = !isCustom;
        }
        if (select) select.value = override == null ? '' : isCustom ? '__custom__' : override;
      } else if (select) {
        select.value = override ?? '';
      }
    }
    loaded = true;
  }
  const failure = err => status(err.status === 404 ? 'Settings unavailable on this daemon version' : `Settings error: ${err.message}`);
  function load() {
    if (loaded) return Promise.resolve();
    if (pending) return pending;
    const generation = epoch;
    status('Loading settings…');
    pending = (async () => {
      try {
        const data = await queryRoute('/api/settings');
        if (generation !== epoch) return;
        render(data); status('Settings loaded');
      } catch (err) { if (generation === epoch) failure(err); }
      finally { if (generation === epoch) { pending = null; controls(loaded); } }
    })();
    return pending;
  }
  async function save(reset = false) {
    if (!loaded || busy) return;
    const generation = epoch;
    busy = true; controls(false); status(reset ? 'Resetting…' : 'Saving…');
    const payload = Object.fromEntries(fields.map(f => {
      if (reset) return [f.key, null];
      if (f.custom) {
        const raw = node(f.id)?.value ?? '';
        return [f.key, raw.trim() || null];
      }
      const raw = node(`${f.id}-preset`)?.value ?? '';
      return [f.key, raw.trim() || null];
    }));
    try {
      const data = await queryRoute('/api/settings', 'POST', payload);
      if (generation !== epoch) return;
      render(data);
      status(reset ? 'Defaults restored' : 'Settings saved');
    } catch (err) { if (generation === epoch) failure(err); }
    finally { if (generation === epoch) { busy = false; controls(loaded); } }
  }
  for (const f of fields) {
    if (!f.custom) continue;
    const select = node(`${f.id}-preset`);
    const input = node(f.id);
    select?.addEventListener('change', () => {
      const value = select.value;
      if (value === '__custom__') {
        if (input) { input.hidden = false; input.focus?.(); }
      } else if (input) {
        input.value = value;
        input.hidden = true;
      }
    });
    input?.addEventListener('input', () => {
      if (select) select.value = '__custom__';
      input.hidden = false;
    });
  }
  node('settings-form')?.addEventListener('submit', event => { event.preventDefault(); return save(); });
  node('settings-reset')?.addEventListener('click', () => save(true));
  function invalidate() {
    epoch++; loaded = false; pending = null; busy = false; controls(false);
    status('Daemon changed · select Models again to reload');
  }
  return { load, invalidate };
}
