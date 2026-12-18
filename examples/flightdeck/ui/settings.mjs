// Serialized with the deck: configuration belongs to the resident daemon, not this UI.
export function mountSettings({ document, queryRoute }) {
  const node = id => document.getElementById(id);
  const fields = ['planner_model', 'realtime_stt_model', 'wav_stt_model'];
  const ids = fields.map(key => `setting-${key.replaceAll('_', '-')}`);
  let loaded = false, pending = null, busy = false, epoch = 0;
  const status = text => { node('settings-status').textContent = text; };
  const controls = enabled => {
    for (const id of ['settings-save', 'settings-reset', ...ids, ...ids.map(id => `${id}-preset`)]) {
      node(id).disabled = !enabled;
    }
  };
  controls(false);
  function render(data) {
    if (!data?.ok || !data.active || !data.defaults || !data.overrides || !data.providers || !data.presets) {
      throw Error('Invalid settings response');
    }
    const providers = node('settings-providers');
    providers.textContent = '';
    for (const [name, available] of Object.entries(data.providers)) {
      const chip = document.createElement?.('span');
      const label = `${name}: ${available ? 'available' : 'unavailable'}`;
      if (chip) { chip.className = 'chip'; chip.textContent = label; providers.append(chip); }
      else providers.textContent += `${label} · `;
    }
    fields.forEach((key, index) => {
      const id = ids[index], input = node(id), select = node(`${id}-preset`);
      const override = data.overrides[key];
      input.value = override ?? '';
      input.placeholder = data.defaults[key] ?? '';
      node(`${id}-badge`).textContent = `${override == null ? 'Default' : 'Override'} · Active: ${data.active[key] ?? 'none'} · Default: ${data.defaults[key] ?? 'none'}`;
      const presets = data.presets[key] ?? [];
      select.textContent = '';
      for (const preset of [{ id: '', label: 'Use default', available: true }, ...presets,
        { id: '__custom__', label: 'Custom…', available: true }]) {
        const option = document.createElement?.('option');
        if (!option) continue;
        option.value = preset.id;
        option.textContent = preset.label ?? `${preset.id}${preset.available ? '' : ' (unavailable)'}`;
        option.disabled = !preset.available;
        select.append(option);
      }
      select.value = override == null ? '' : presets.some(p => p.id === override) ? override : '__custom__';
    });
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
    const payload = Object.fromEntries(fields.map((key, i) => [key, reset ? null : node(ids[i]).value.trim() || null]));
    try {
      const data = await queryRoute('/api/settings', 'POST', payload);
      if (generation !== epoch) return;
      render(data);
      status(reset ? 'Defaults restored' : 'Settings saved');
    } catch (err) { if (generation === epoch) failure(err); }
    finally { if (generation === epoch) { busy = false; controls(loaded); } }
  }
  ids.forEach(id => {
    node(`${id}-preset`).addEventListener('change', () => {
      const value = node(`${id}-preset`).value;
      if (value !== '__custom__') node(id).value = value;
      else node(id).focus?.();
    });
    node(id).addEventListener('input', () => { node(`${id}-preset`).value = node(id).value ? '__custom__' : ''; });
  });
  node('settings-form').addEventListener('submit', event => { event.preventDefault(); return save(); });
  node('settings-reset').addEventListener('click', () => save(true));
  function invalidate() {
    epoch++; loaded = false; pending = null; busy = false; controls(false);
    status('Daemon changed · select Model Settings again to reload');
  }
  return { load, invalidate };
}
