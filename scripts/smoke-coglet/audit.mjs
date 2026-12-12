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

// { id: forbidden-name, pattern: RegExp matched against the offending line, reason: string }. Keep empty unless a
// value is a legitimate user-authored string (e.g. owner chat) - never allowlist a Flightdeck-generated placeholder.
export const ALLOWLIST = [
  // Installed-skill catalog prose (coglets/minecraft-product/catalog.json, hash-pinned into the Wasm build): the dig
  // skill tells the planner to query first "if the block is unknown". Instruction text, not a missing-field placeholder.
  { id: 'unknown', pattern: /Query first if the block is unknown\./, reason: 'skill catalog prose for mc.dig' },
  // Product planner prompt (coglets/minecraft-product/src/lib.rs, pinned Wasm guest) shown verbatim in the Slow Loop X-ray.
  { id: 'unknown', pattern: /treat the target as unknown and ask for clarification/, reason: 'planner prompt prose' },
];

export function findViolations(snapshots, { allowlist = ALLOWLIST, forbidden = FORBIDDEN } = {}) {
  const out = [];
  for (const { label, text } of snapshots) for (const line of String(text).split(/\n+/)) for (const [name, re] of forbidden) {
    if (!re.test(line)) continue;
    if (allowlist.some(a => a.id === name && a.pattern.test(line))) continue;
    out.push({ rule: name, where: label, line: line.trim().slice(0, 200) });
  }
  const seen = new Set();
  return out.filter(v => { const k = v.rule + '|' + v.line; return seen.has(k) ? false : (seen.add(k), true); });
}

// Runs inside the page. Returns [{label, text}] snapshots. Everything is driven by real DOM clicks/open toggles.
const pageAudit = async () => {
  const snaps = [], tick = (ms = 20) => new Promise(r => setTimeout(r, ms));
  const shown = n => !n.closest('[hidden]');
  const openAll = async () => {
    for (let pass = 0; pass < 12; pass++) {
      const closed = [...document.querySelectorAll('details:not([open])')].filter(shown);
      if (!closed.length) return;
      for (const d of closed) d.open = true;
      await tick();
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
  const panel = async id => {
    const body = document.getElementById(id + '-body');
    if (body.hidden) { click(document.getElementById(id + '-toggle')); await tick(60); }
  };

  for (const id of ['memory', 'build', 'work', 'slow', 'bus']) { await panel(id); await tick(150); await snap('panel ' + id); }

  // Coglet inspector rows: select every topology node in turn.
  const names = [...document.querySelectorAll('.topology-node')].map(n => n.getAttribute('aria-label'));
  const node = name => [...document.querySelectorAll('.topology-node')].find(n => n.getAttribute('aria-label') === name);
  for (const name of names) {
    const n = node(name);
    if (!n) continue;
    if (n.getAttribute('aria-pressed') === 'true') { click(n); await tick(); }
    click(node(name)); await tick(40);
    await snap('coglet ' + name);
  }
  const picked = [...document.querySelectorAll('.topology-node')].find(n => n.getAttribute('aria-pressed') === 'true');
  if (picked) click(picked);

  // Bus: every category pill, then every hop row.
  for (const id of ['bus-all', 'bus-intent', 'bus-adapter', 'bus-presence', 'bus-errors']) {
    const b = document.getElementById(id);
    if (b) { click(b); await tick(40); await snap('bus filter ' + id); }
  }
  const all = document.getElementById('bus-all');
  if (all && all.getAttribute('aria-pressed') !== 'true') { click(all); await tick(40); }
  const hopCount = document.querySelectorAll('#bus-waterfall .bus-hop > button').length;
  for (let i = 0; i < hopCount; i++) {
    const b = document.querySelectorAll('#bus-waterfall .bus-hop > button')[i];
    if (!b) break;
    click(b); await tick(10);
    await snap('bus hop ' + i);
  }

  // Work & Factory task graph nodes, Build Plan parts.
  const tasks = document.querySelectorAll('#task-dag button').length;
  for (let i = 0; i < tasks; i++) { const b = document.querySelectorAll('#task-dag button')[i]; if (b) { click(b); await tick(30); await snap('task ' + i); } }
  const parts = document.querySelectorAll('#build-parts button').length;
  for (let i = 0; i < parts; i++) { const b = document.querySelectorAll('#build-parts button')[i]; if (b) { click(b); await tick(30); await snap('build part ' + i); } }

  // Settings popover (models table + pickers).
  const settings = document.getElementById('settings');
  if (settings) {
    click(settings); await tick(150); await snap('settings');
    const pop = document.getElementById('settings-popover');
    if (pop && !pop.hidden) click(settings);
  }
  await snap('final');
  return snaps;
};

export async function auditFlightdeck(page, { allowlist = ALLOWLIST } = {}) {
  const snapshots = await page.evaluate(pageAudit);
  // The audit must really have walked the UI: all 5 panels and at least one coglet inspector row.
  for (const id of ['memory', 'build', 'work', 'slow', 'bus']) assert.ok(snapshots.some(s => s.label === 'panel ' + id), `audit expanded panel ${id}`);
  assert.ok(snapshots.some(s => s.label.startsWith('coglet ')), 'audit expanded coglet inspector rows');
  assert.ok(snapshots.some(s => s.label === 'settings'), 'audit opened Settings');
  const violations = findViolations(snapshots, { allowlist });
  assert.deepEqual(violations, [], 'Flightdeck field audit found placeholder/broken/legacy values:\n' +
    violations.map(v => `  [${v.rule}] (${v.where}) ${v.line}`).join('\n'));
  return { snapshots: snapshots.length, chars: snapshots.reduce((n, s) => n + s.text.length, 0) };
}
