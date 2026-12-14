// S8 field-by-field Flightdeck audit: expand EVERY panel, <details> accordion (recursively, incl. lazily built
// nested ones), coglet inspector row, bus hop, task node, build part and the Settings popover, then scan every
// rendered label/value (visible text + title/aria-label attributes + select options) for placeholder, broken
// or legacy text. Any hit fails S8 unless it matches an ALLOWLIST entry (empty by default; every entry needs a reason).
import assert from 'node:assert/strict';

export const FORBIDDEN = [
  ['unknown', /\bunknown\b/i],
  ['available: false', /\bavailable\s*:\s*false\b/i],
  ['not observed', /\bnot observed\b/i],
  ['non-v4', /\bnon-v4\b/i],
  ['refs/heads/speaker', /refs\/heads\/speaker/i],
  ['AIDE v4', /\bAIDE v4\b/],
  ['-> AIDE', /->\s*AIDE\b/],
  ['Historical configured store', /Historical configured store/i],
  ['unrounded decimal ms', /\b\d+\.\d+\s?ms\b/],
];

// { id: forbidden-name, pattern: RegExp matching the permitted text span, reason: string }. Keep empty unless a
// value is a legitimate user-authored string (e.g. owner chat) - never allowlist a Flightdeck-generated placeholder.
export const ALLOWLIST = [
  // Installed-skill catalog prose (coglets/minecraft-product/catalog.json, hash-pinned into the Wasm build): the dig
  // skill tells the planner to query first "if the block is unknown". Instruction text, not a missing-field placeholder.
  { id: 'unknown', pattern: /Query first if the block is unknown\./, reason: 'skill catalog prose for mc.dig' },
  // Product planner prompt (coglets/minecraft-product/src/lib.rs, pinned Wasm guest) shown verbatim in the Slow Loop X-ray.
  { id: 'unknown', pattern: /treat the target as unknown and ask for clarification/, reason: 'planner prompt prose' },
];

export function findViolations(snapshots, { allowlist = ALLOWLIST, forbidden = FORBIDDEN } = {}) {
  const global = re => new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  const rules = forbidden.map(([name, re]) => ({
    name, pattern: global(re),
    allowed: allowlist.filter(entry => entry.id === name).map(entry => global(entry.pattern)),
  }));
  const out = [];
  for (const { label, text } of snapshots) for (const line of String(text).split(/\n+/)) for (const { name, pattern, allowed } of rules) {
    const matches = [...line.matchAll(pattern)];
    if (!matches.length) continue;
    const permitted = allowed.flatMap(re => [...line.matchAll(re)]);
    const unallowed = matches.find(hit => !permitted.some(span => span.index <= hit.index &&
      span.index + span[0].length >= hit.index + hit[0].length));
    if (!unallowed) continue;
    const start = Math.max(0, unallowed.index - 100);
    out.push({ rule: name, where: label, line: line.slice(start, start + 200).trim() });
  }
  const seen = new Set();
  return out.filter(v => { const k = v.rule + '|' + v.line; return seen.has(k) ? false : (seen.add(k), true); });
}

// Runs inside the page. Returns [{label, text}] snapshots. Everything is driven by real DOM clicks/open toggles.
const pageAudit = async () => {
  const snaps = [], tick = (ms = 20) => new Promise(r => setTimeout(r, ms));
  snaps.push({label:'panel vitals',text:document.querySelector('#vitals')?.innerText ?? document.querySelector('#status-strip')?.innerText ?? ''});
  const shown = n => n && !n.closest('[hidden]');
  const openAll = async () => {
    for (let pass = 0; pass < 12; pass++) {
      const closed = [...document.querySelectorAll('details:not([open])')].filter(shown);
      if (!closed.length) return;
      for (const d of closed) d.open = true;
      await tick();
    }
    if ([...document.querySelectorAll('details:not([open])')].some(shown)) {
      throw Error('audit could not open all visible details');
    }
  };
  const gather = () => {
    const attrs = [...document.querySelectorAll('[title],[aria-label]')].filter(shown)
      .flatMap(n => [n.getAttribute('title'), n.getAttribute('aria-label')]).filter(Boolean);
    const options = [...document.querySelectorAll('select option')].filter(shown).map(o => o.textContent);
    // <dt>/<dd> label/value pairs rendered as one "label: value" line so `available: false` style fields are auditable.
    const pairs = [...document.querySelectorAll('dt')].filter(shown).map(dt => {
      const dd = dt.nextElementSibling;
      return dd && dd.tagName === 'DD' ? dt.textContent.trim() + ': ' + dd.textContent.trim().replace(/\s+/g, ' ') : null;
    }).filter(Boolean);
    return [document.body.innerText, ...pairs, ...attrs, ...options].join('\n');
  };
  const snap = async label => { await openAll(); snaps.push({ label, text: gather() }); };
  const click = n => n.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  const disclose = async (id, label) => {
    const button = document.getElementById(id);
    const body = document.getElementById(button.getAttribute('aria-controls'));
    if (body.hidden) { click(button); await tick(150); }
    if (!shown(body)) throw Error('audit could not open ' + label);
    await snap(label);
    return button;
  };

  // Select each exclusive rack tab before discovering its nested disclosures/tabs.
  const panels = [...document.querySelectorAll('#instrument-rack > [role="tablist"] button[aria-controls], #vitals-toggle')];
  if (!panels.length) throw Error('audit found no panel disclosures');
  for (const button of panels) {
    await disclose(button.id, 'panel ' + button.id.replace(/-toggle$/, ''));
    const tabs = [...document.querySelectorAll('[role="tab"]')]
      .filter(n => shown(n) && !panels.includes(n)).map(n => n.id);
    for (const id of tabs) {
      click(document.getElementById(id)); await tick(40);
      if (document.getElementById(id)?.getAttribute('aria-selected') !== 'true') throw Error('audit could not select tab ' + id);
      await snap('tab ' + id);
    }
  }

  // Enable every chat layer together so fleet-scope rows are included too. Restore the initial filters.
  const changedFilters = [];
  for (const id of ['ops', 'tools', 'thought', 'hud', 'scope']) {
    const button = document.getElementById('filter-' + id);
    if (button.getAttribute('aria-pressed') !== 'true') { click(button); changedFilters.push(button); }
    if (button.getAttribute('aria-pressed') !== 'true') throw Error('audit could not enable chat filter ' + id);
    await tick(40);
    await snap('chat filter ' + id);
  }
  for (const button of changedFilters) click(button);
  await tick(40);

  await disclose('bus-toggle','Coglets & Bus');

  // Live boot updates can add/reorder topology nodes while the audit runs. Follow stable runtime names,
  // not positions or display labels (which can collide), and include newly arriving nodes before finishing.
  const nodes = () => [...document.querySelectorAll('.fd-node')];
  const inspected = new Set();
  if (!nodes().length) throw Error('audit found no coglet inspector rows');
  for (let pass = 0; ; pass++) {
    if (pass >= 200) throw Error('audit coglet topology did not settle');
    const node = nodes().find(n => !inspected.has(n.dataset.focusKey?.slice(7)));
    if (!node) {
      await tick(40);
      if (nodes().every(n => inspected.has(n.dataset.focusKey?.slice(7)))) break;
      continue;
    }
    const name = node.dataset.focusKey?.slice(7);
    if (!name) throw Error('audit coglet row lacks runtime identity');
    const label = 'coglet ' + (inspected.size + 1) + ' ' + node.getAttribute('aria-label');
    if (node.getAttribute('aria-pressed') !== 'true') { click(node); await tick(40); }
    // Memory nodes deliberately route to the Memory tab; audit that destination,
    // then return to Bus to inspect the same selected node's runtime fields.
    if (name.startsWith('memory/')) {
      const memory = document.getElementById('memory-body');
      if (!shown(memory)) throw Error('audit could not open Memory for ' + label);
      await snap(label + ' Memory');
      await disclose('bus-toggle','Coglets & Bus');
    }
    const selected = nodes().find(n => n.dataset.focusKey?.slice(7) === name);
    if (!selected || selected.getAttribute('aria-pressed') !== 'true' ||
        !shown(document.querySelector('.fd-coglet-inspector .fd-coglet-line'))) throw Error('audit could not open ' + label);
    await snap(label);
    inspected.add(name);
  }
  const picked = [...document.querySelectorAll('.fd-node')].find(n => n.getAttribute('aria-pressed') === 'true');
  if (picked) click(picked);

  // Bus: every category pill, then every hop row.
  for (const id of ['bus-all', 'bus-intent', 'bus-adapter', 'bus-presence', 'bus-errors']) {
    const b = document.getElementById(id);
    if (b) { click(b); await tick(40); await snap('bus filter ' + id); }
  }
  const all = document.getElementById('bus-all');
  if (all && all.getAttribute('aria-pressed') !== 'true') { click(all); await tick(40); }
  const hopCount = document.querySelectorAll('#bus-waterfall details > summary').length;
  for (let i = 0; i < hopCount; i++) {
    const b = document.querySelectorAll('#bus-waterfall details > summary')[i];
    if (!b) break;
    click(b); await tick(10);
    await snap('bus hop ' + i);
  }

  await disclose('build-toggle','Build Plan');

  // Work dependency details and Build Plan parts. Factory rows are opened in its panel above.
  const tasks = document.querySelectorAll('#shared-work details > summary').length;
  for (let i = 0; i < tasks; i++) { const b = document.querySelectorAll('#shared-work details > summary')[i]; if (b) { click(b); await tick(30); await snap('task ' + i); } }
  const parts = document.querySelectorAll('#build-parts button').length;
  for (let i = 0; i < parts; i++) { const b = document.querySelectorAll('#build-parts button')[i]; if (b) { click(b); await tick(30); await snap('build part ' + i); } }

  // Top-bar popovers, including the Settings models table and pickers.
  for (const id of ['connection', 'unread-errors', 'settings']) {
    const button = await disclose(id, id);
    click(button);
  }
  await snap('final');
  return snaps;
};

export async function auditFlightdeck(page, { allowlist = ALLOWLIST } = {}) {
  const snapshots = await page.evaluate(pageAudit);
  const violations = findViolations(snapshots, { allowlist });
  assert.deepEqual(violations, [], 'Flightdeck field audit found placeholder/broken/legacy values:\n' +
    violations.map(v => `  [${v.rule}] (${v.where}) ${v.line}`).join('\n'));
  return { snapshots: snapshots.length, chars: snapshots.reduce((n, s) => n + s.text.length, 0) };
}
