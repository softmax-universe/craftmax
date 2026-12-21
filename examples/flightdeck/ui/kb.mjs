import { readFileSync } from 'node:fs';

function readJson(name) {
  try {
    return JSON.parse(readFileSync(new URL(`../minecraft-kb/${name}`, import.meta.url), 'utf8'));
  } catch {
    return [];
  }
}

export function buildCuratedKb() {
  const palettes = readJson('palettes.json').slice(0, 8).map(p => ({
    cat: 'palette', title: p.title, body: p.summary, notes: p.notes ?? ''
  }));
  const mechanics = readJson('mechanics.json').slice(0, 14).map(m => ({
    cat: 'mechanic', title: m.title, body: m.text
  }));
  const recipes = readJson('recipes.json').slice(0, 24).map(r => ({
    cat: 'recipe', title: `${r.title} (${r.type})`,
    body: `${r.result} ×${r.count ?? 1}${r.notes ? ' · ' + r.notes : ''}`
  }));
  const blocks = readJson('blocks.json').slice(0, 32).map(b => ({
    cat: 'block', title: b.title || b.block,
    body: `${b.block} · ${b.kind}${b.light ? ` · light ${b.light}` : ''}`
  }));
  return [...palettes, ...mechanics, ...recipes, ...blocks];
}

export function loadBuildPalette() {
  try {
    const parsed = JSON.parse(readFileSync(new URL('../../../minds/core/build-palette.json', import.meta.url), 'utf8'));
    return parsed?.blocks && typeof parsed.blocks === 'object' ? parsed.blocks : {};
  } catch {
    return {};
  }
}

export const BUILD_PALETTE = loadBuildPalette();
export const CURATED_KB = buildCuratedKb();

export function mountKb({ document, kbData }) {
  const node = id => document.getElementById(id);
  const details = node('kb-details');
  const list = node('kb-list');
  const filter = node('kb-filter');
  const cats = ['all', 'palette', 'mechanic', 'recipe', 'block'];
  let activeCat = 'all';
  if (typeof document?.createElement !== 'function' || typeof list?.replaceChildren !== 'function') {
    return { render() {} };
  }
  let rendered = false;
  function render(term = '') {
    const query = String(term).trim().toLowerCase();
    const items = Array.isArray(kbData) ? kbData : [];
    const matches = items.filter(item =>
      (activeCat === 'all' || item.cat === activeCat) &&
      (!query ||
        String(item.title ?? '').toLowerCase().includes(query) ||
        String(item.cat ?? '').toLowerCase().includes(query) ||
        String(item.body ?? '').toLowerCase().includes(query))
    ).slice(0, 60);
    const cards = matches.map(item => {
      const card = document.createElement('div');
      card.className = 'kb-card';
      const head = document.createElement('strong');
      head.textContent = `[${item.cat}] ${item.title}`;
      const body = document.createElement('span');
      body.className = 'muted';
      body.textContent = item.body + (item.notes ? ` — ${item.notes}` : '');
      card.append(head, body);
      return card;
    });
    if (!cards.length) {
      const empty = document.createElement('p');
      empty.className = 'muted empty';
      empty.textContent = 'No matching KB entries.';
      list.replaceChildren(empty);
      return;
    }
    list.replaceChildren(...cards);
  }
  for (const cat of cats) {
    const btn = node(`kb-cat-${cat}`);
    btn?.addEventListener?.('click', () => {
      activeCat = cat;
      for (const other of cats) node(`kb-cat-${other}`)?.setAttribute?.('aria-pressed', String(other === cat));
      if (!rendered) rendered = true;
      render(filter?.value ?? '');
    });
  }
  if (!details || details.open) {
    rendered = true;
    render(filter?.value ?? '');
  }
  details?.addEventListener?.('toggle', () => {
    if (details.open && !rendered) { rendered = true; render(filter?.value ?? ''); }
  });
  filter?.addEventListener?.('input', () => {
    if (!rendered) rendered = true;
    render(filter.value);
  });
  return { render };
}
