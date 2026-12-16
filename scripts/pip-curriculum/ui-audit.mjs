// Offline legacy episode text audit, not a live Flightdeck renderer.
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

