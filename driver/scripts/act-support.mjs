#!/usr/bin/env node
// Static vocabulary documentation, never an executor or capability advertisement.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { ACT_KINDS, UPSTREAM_SHA } from '../test/fixtures/coworld-act-kinds.mjs';

const ROOT = new URL('../../', import.meta.url);
const json = path => JSON.parse(readFileSync(new URL(path, ROOT), 'utf8'));
const row = (act, support, ops, reason) => ({ act, support, ops, reason });
// These are semantic correspondences, not aliases accepted by the wire.
export const MAPPINGS = [
  row('stop', 'allay', ['mc.stop'], 'Cancel the active task; retain Stop and custody fences.'),
  row('walk_to', 'allay', ['mc.goto'], 'Adapt to 3D flight for allays, ground movement for golems; not literal walking parity.'),
  row('dig', 'allay', ['mc.dig'], 'One visible authorized block; reach and carried drop capacity still apply.'),
  row('place', 'allay', ['mc.place'], 'One authorized placement from carried stock; no creative permission implied.'),
  row('open', 'client', [], 'Raw window opening has no helper op; use separately authorized container operations instead.'),
  row('craft', 'allay', ['mc.craft'], 'Optional carried-material recipe subset, not arbitrary upstream crafting.'),
  row('eat', 'client', ['mc.eat'], 'Optional player hunger profile; mob helpers cannot eat.'),
  row('sleep', 'client', ['mc.sleep'], 'Optional player sleep/wake profile; mob helpers cannot occupy beds.'),
  row('equip', 'client', [], 'Raw equipment manipulation is not a helper operation.'),
  row('transfer', 'allay', ['mc.take', 'mc.store'], 'Directional container adaptation, not raw slot clicks; bounded counts and advertised inventory capacity.'),
  row('inspect_recipe', 'unsupported', [], 'No mc recipe-inspection operation; host recipe knowledge is not a body act.'),
  row('burst', 'client', [], 'Raw client control burst has no helper operation.'),
  row('obtain', 'unsupported', [], 'High-level acquisition planning has no single canonical body operation.'),
  row('collect', 'allay', ['mc.collect'], 'Optional bounded visible-block collection, not general acquisition.'),
  row('smelt', 'allay', ['mc.smelt'], 'Optional carried-material smelting subset; no arbitrary furnace parity.'),
  row('window', 'client', [], 'GUI/window clicks remain client-only; no helper raw-click operation.'),
  row('attack', 'unsupported', ['mc.attack'], 'Combat excluded from this allay skill surface; existing optional hostile-only profiles do not grant general combat.'),
  row('flee', 'unsupported', [], 'No canonical flee operation; do not invent an installed hazard capability.'),
  row('defend', 'unsupported', [], 'Combat policy/strategy is outside this static allay surface.'),
  row('pickup', 'allay', ['mc.pickup'], 'Visible authorized drops only, bounded by actual carrying capacity.'),
  row('query', 'allay', ['mc.query'], 'Read-only canonical queries; visibility and owner privacy still apply.'),
  row('plan_for', 'unsupported', [], 'Planner operation, not a canonical body operation.'),
  row('know', 'unsupported', [], 'Knowledge operation, not a canonical body operation.'),
  row('program', 'unsupported', [], 'Programs must compose individually admitted operations; no program wire bypass.'),
  row('seal_liquid', 'unsupported', [], 'No current canonical liquid-sealing op; proposed optional work is not installed support.'),
  row('escape_liquid', 'unsupported', [], 'No current canonical liquid-escape op.'),
  row('dig_down', 'unsupported', [], 'No shaft composite; flight goto is not downward digging parity.'),
  row('to_surface', 'unsupported', [], 'No surface-finding/digging composite; goto does not prove a route.'),
  row('break_at', 'allay', ['mc.dig'], 'Single-block adaptation only; no approach or scaffold behavior implied.'),
  row('store', 'allay', ['mc.store'], 'Bounded authorized container transfer; no drops or raw inventory clicks.'),
  row('take', 'allay', ['mc.take'], 'Bounded authorized container transfer; refuse insufficient capacity.'),
  row('give', 'allay', ['mc.give'], 'Only the authenticated owner, online and in reach; exact bounded material transfer, never public drops.'),
  row('stay', 'unsupported', [], 'No persistent stay operation; stop cancels work but does not install a standing mode.'),
  row('place_on', 'allay', ['mc.place'], 'Adapt to canonical target/face arguments; caller resolves a visible supported destination.'),
  row('torch', 'allay', ['mc.torch'], 'Optional carried-torch subset; not universally enabled.'),
  row('bed', 'client', ['mc.sleep'], 'Optional player sleep/wake adaptation, not bed construction or helper sleep.'),
  row('blueprint', 'allay', ['mc.blueprint'], 'Optional canonical named-shape subset; not arbitrary upstream blueprint parity.'),
  row('fill_area', 'allay', ['mc.fill_area'], 'Optional bounded fill; stock and final protection checks remain mandatory.'),
  row('activate', 'allay', ['mc.interact'], 'Optional canonical stationary interaction subset; no unrestricted use or ignition.'),
  row('board', 'client', [], 'Vehicle boarding is not a helper operation.'),
  row('stonecutter', 'unsupported', [], 'No distinct stonecutter op; recipe support must not be inferred from mc.craft schema existence.'),
  row('write_sign', 'unsupported', [], 'No canonical sign-writing op; owner reply does not authorize world text.'),
  row('door', 'allay', ['mc.interact'], 'Optional supported openable interaction only; canonical args, no arbitrary door automation guarantee.'),
  row('use_on', 'client', [], 'Unrestricted item use has no helper operation; narrow interact is not general use_on parity.'),
  row('till_sow', 'golem', ['mc.till_sow'], 'Optional hoe plus seed requires at least two stacks: default one-stack allay excluded; expanded allays may opt in.'),
  row('armor', 'client', [], 'Player armor controls are not helper operations.'),
  row('discard', 'client', [], 'No helper discard/drop operation; never bypass bounded transfers with public drops.'),
  row('view_container', 'allay', ['mc.view_container'], 'Read authorized visible in-reach containers only; no hidden inventories.'),
  row('goto', 'allay', ['mc.goto'], '3D flight for allays and ground travel for golems; advertised movement and host bounds govern.'),
  row('follow', 'allay', ['mc.follow'], 'Bounded owner-follow legs, not indefinite pursuit.'),
  row('look', 'client', [], 'No mc.look operation; villager.look is a different actor surface, not an alias.'),
  row('explore', 'allay', ['mc.explore'], 'Optional bounded ordinary-perception exploration, no hidden scans or scaffolding.'),
  row('fish', 'client', [], 'No canonical helper fishing operation.'),
  row('pillar', 'allay', ['mc.pillar'], 'Optional bounded in-claim climb-and-place column from carried blocks; not general scaffolding or bridge parity.'),
  row('bridge', 'unsupported', [], 'No bridge traversal/scaffolding composite.'),
  row('harvest', 'allay', ['mc.harvest'], 'Optional ripe-crop subset; harvest and replant evidence stay distinct.'),
  row('breed', 'client', ['mc.breed'], 'Optional player animal profile; schema does not imply Paper helper implementation.'),
  row('shoot', 'unsupported', [], 'Ranged combat excluded; no canonical shoot op.'),
  row('shield', 'unsupported', [], 'Combat excluded; no canonical shield op.'),
  row('trade', 'client', ['mc.trade'], 'Optional player merchant subset, not a mob-helper capability.'),
  row('reclaim', 'unsupported', [], 'No canonical reclaim op; claims/provenance grant no implicit digging authority.'),
  row('clear_area', 'allay', ['mc.clear_area'], 'Optional bounded protected clearing; floor exclusions and partial evidence remain binding.'),
];

export function loadCatalog() {
  const index = json('spec/v0.1/index.json');
  const ops = Object.fromEntries(Object.entries(index.ops).map(([name, entry]) => [name, {
    ...entry, schema: json(`spec/v0.1/${entry.file}`),
  }]));
  // Contract tier is not encoded in JSON Schema. Read the canonical interface's
  // explicit helper group, not adapter defaults (which may enable optional ops).
  const line = readFileSync(new URL('docs/interface.md', ROOT), 'utf8').split('\n')
    .find(line => line.startsWith('| `mc` (helpers) |'));
  const match = line?.match(/Every helper: (.*?)\. Optional: (.*?) \|$/);
  if (!match) throw new Error('Missing canonical helper contract tiers');
  const names = text => [...text.matchAll(/`(mc\.[a-z_]+)`/g)].map(m => m[1]);
  const tiers = {};
  for (const [text, tier] of [[match[1], 'required'], [match[2], 'optional']]) {
    for (const op of names(text)) {
      if (tiers[op] || !ops[op]) throw new Error(`Invalid contract tier: ${op}`);
      tiers[op] = tier;
    }
  }
  return { ops, tiers, result: index.result };
}

export function validateMappings(rows = MAPPINGS, acts = ACT_KINDS, catalog = loadCatalog()) {
  if (new Set(acts).size !== acts.length) throw new Error('Duplicate frozen act');
  const seen = new Set();
  for (const r of rows) {
    if (!acts.includes(r.act)) throw new Error(`Unknown act: ${r.act}`);
    if (seen.has(r.act)) throw new Error(`Duplicate act: ${r.act}`);
    seen.add(r.act);
    if (!['allay', 'golem', 'client', 'unsupported'].includes(r.support) || !r.reason?.trim()) {
      throw new Error(`Invalid support/reason: ${r.act}`);
    }
    if (!Array.isArray(r.ops) || new Set(r.ops).size !== r.ops.length) throw new Error(`Invalid ops: ${r.act}`);
    if (['allay', 'golem'].includes(r.support) && !r.ops.length) throw new Error(`Missing op: ${r.act}`);
    for (const op of r.ops) {
      const entry = catalog.ops[op];
      if (!op.startsWith('mc.') || !entry) throw new Error(`Nonexistent mc op: ${op}`);
      if (!entry.schema.properties?.args || !entry.schema.$defs?.done) throw new Error(`Missing canonical args/results: ${op}`);
      if (entry.schema.$defs.done.properties?.code?.const !== entry.done_code) throw new Error(`Done code drift: ${op}`);
    }
  }
  const missing = acts.filter(act => !seen.has(act));
  if (missing.length) throw new Error(`Missing acts: ${missing.join(', ')}`);
  return catalog;
}

// Unknown means no canonical tier, never required/installed by default.
export function operationTier(op, catalog) { return catalog.tiers[op] ?? 'unknown'; }
const link = (label, path) => `[${label}](../spec/v0.1/${path})`;
function operationCells(ops, catalog) {
  if (!ops.length) return ['—', 'unknown', '—'];
  return [
    ops.map(op => `\`${op}\``).join(', '),
    ops.map(op => `${op}: ${operationTier(op, catalog)}`).join('; '),
    ops.map(op => {
      const { file } = catalog.ops[op];
      return `${link(`${op} args`, `${file}#/properties/args`)} / ${link('done', `${file}#/$defs/done`)}`;
    }).join('; '),
  ];
}

export function generate(rows = MAPPINGS, acts = ACT_KINDS, catalog = loadCatalog()) {
  validateMappings(rows, acts, catalog);
  // Reply is a server-only non-act and must never inflate the frozen act count.
  validateMappings([row('__reply', 'allay', ['mc.reply'], 'Owner-private moderated text')], ['__reply'], catalog);
  const lines = [
    '# Static act support matrix', '',
    'Generated by `node driver/scripts/act-support.mjs`; verify with `--check`. Do not edit this file.', '',
    `Frozen vocabulary: [coworld fixture](../driver/test/fixtures/coworld-act-kinds.mjs), commit \`${UPSTREAM_SHA}\` (${acts.length} acts). The upstream bot SDK is retired; generation is offline, not a live dependency.`, '',
    'This is a static vocabulary correspondence, not an executable skill API, installed-capability declaration, semantic parity guarantee or qualification-kit measured level. Issue #2 skill API acceptance remains open. No safety/admission/Stop fence changes.', '',
    'Class is the narrow target of this adaptation: allay (also ordinary golem operations), golem (default multi-stack need), client (player-only or raw client control), unsupported (no mapping or excluded policy). Optional profiles and subsets are not full upstream parity.', '',
    'Tier comes from the canonical [helper contract group](interface.md#operations): required, optional, or unknown (no canonical tier). A schema only defines names/arguments/results, not an installed executor. Even required operations need a current authenticated body advertisement. Optional never means universally available; unknown never means supported.', '',
    'Always check current [body capabilities](../spec/v0.1/events/body.appeared.json#/properties/data/properties/capabilities): ops, moves and inventory_stacks. Missing ops refuse unsupported. Reference allays fly with one stack, golems walk with nine; host-configured capacity may differ. Hauling uses goto then bounded take/store, not raw clicks or unbounded inventory.', '',
    `All results use ${link('the canonical result envelope', catalog.result)} plus each operation’s done reference below. Arguments are links, not copied mutable schemas; adaptations do not accept upstream argument objects verbatim. Runtime claims, visibility, reach, stock, moderation, owner presence, kill, deadlines and Stop still govern every call.`, '',
    '| Frozen act | Class | mc operation(s) | Contract tier | Canonical args / done result | Support reason / adaptation |',
    '| --- | --- | --- | --- | --- | --- |',
  ];
  for (const act of acts) {
    const r = rows.find(r => r.act === act);
    const [ops, tier, refs] = operationCells(r.ops, catalog);
    lines.push(`| \`${act}\` | ${r.support} | ${ops} | ${tier} | ${refs} | ${r.reason} |`);
  }
  lines.push('', '## Server-only non-act: owner reply', '',
    `${operationCells(['mc.reply'], catalog)[2]}. Required contract operation, not a frozen coworld act. Owner-private adapter-moderated reply only, bounded by negotiated minor/adult text limits. There is no public say mapping; villager speech and raw client chat are not substitutes. Rejected/dropped text is not retried, and shown evidence is not authority for a later reply.`, '');
  return lines.join('\n');
}

export function main(argv = process.argv.slice(2)) {
  if (argv.some(arg => arg !== '--check') || argv.length > 1) throw new Error('Usage: act-support.mjs [--check]');
  const output = new URL('docs/act-support.md', ROOT);
  const expected = generate();
  if (argv.includes('--check')) {
    if (readFileSync(output, 'utf8') !== expected) throw new Error('docs/act-support.md drift; run node driver/scripts/act-support.mjs');
    console.log('act-support: checked frozen acts and canonical schema references');
  } else {
    writeFileSync(output, expected);
    console.log('act-support: wrote docs/act-support.md');
  }
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
