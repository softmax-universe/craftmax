import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CreativePreimageLedger, MAX_CELLS, UNKNOWN } from '../creative-preimages.mjs';

const S = (o = {}) => ({ owner: 'dave', world: 'w', body: 'h_1', stopEpoch: 'e1', job: 'j1', part: 'roof', ...o });
const P = (x, y = 70, z = 0) => ({ x, y, z });
const C = true;
const receipt = (id, changed, o = {}) => ({ id, source: 'adapter', result: { status: 'done', evidence: { changed } }, ...o });
const ch = (x, from, to, y = 70, z = 0) => ({ pos: P(x, y, z), from, to });
function ledger(scope = S(), opts) {
  const l = new CreativePreimageLedger(opts);
  assert.equal(l.observeEpoch(scope).ok, true);
  return l;
}

test('observed prior recorded before mutation binds to adapter receipt and previews restorable', () => {
  const l = ledger();
  assert.deepEqual(l.recordPriors(S(), [{ pos: P(0), prior_block: 'minecraft:grass_block' }], { creative: C }), { ok: true, added: 1, duplicates: 0 });
  assert.equal(l.bindReceipt(S(), receipt(1, [ch(0, 'minecraft:grass_block', 'minecraft:stone')]), { creative: C }).ok, true);
  const p = l.preview(S(), { creative: C });
  assert.deepEqual(p.cells, [{ pos: P(0), restore_to: 'minecraft:grass_block' }]);
  assert.equal(p.summary, '1/1');
  assert.equal(p.authority, 'none');
  assert.deepEqual(p.actions, []);
});

test('unobserved prior stays unknown, never air, and is excluded from preview with honest counts', () => {
  const l = ledger();
  l.recordPriors(S(), [{ pos: P(0), prior_block: 'minecraft:dirt' }, { pos: P(1) }, { pos: P(2), prior_block: null }], { creative: C });
  // Receipt `from` of air must not be adopted as the prior of an unknown cell.
  l.bindReceipt(S(), receipt(1, [ch(0, 'minecraft:dirt', 'minecraft:stone'), ch(1, 'minecraft:air', 'minecraft:stone'),
    ch(2, 'minecraft:air', 'minecraft:stone'), ch(3, 'minecraft:air', 'minecraft:stone')]), { creative: C });
  const p = l.preview(S(), { creative: C });
  assert.equal(p.total_changed, 4);
  assert.equal(p.restorable, 1);
  assert.equal(p.unknown, 3);
  assert.equal(p.summary, '1/4');
  assert.deepEqual(p.cells.map(c => c.restore_to), ['minecraft:dirt']);
  assert.equal(JSON.stringify(p).includes('minecraft:air'), false);
  assert.equal(UNKNOWN, 'unknown');
});

test('prior recorded after the cell was attested is rejected (not a pre-image)', () => {
  const l = ledger();
  l.bindReceipt(S(), receipt(1, [ch(0, 'minecraft:air', 'minecraft:stone')]), { creative: C });
  const r = l.recordPriors(S(), [{ pos: P(0), prior_block: 'minecraft:air' }], { creative: C });
  assert.equal(r.code, 'late_prior');
  assert.equal(l.preview(S(), { creative: C }).unknown, 1);
});

test('creative must equal true on every entry point', () => {
  const l = ledger();
  for (const creative of [undefined, false, 1, 'true', null]) {
    assert.equal(l.recordPriors(S(), [{ pos: P(0) }], { creative }).code, 'not_creative');
    assert.equal(l.bindReceipt(S(), receipt(1, []), { creative }).code, 'not_creative');
    assert.equal(l.preview(S(), { creative }).code, 'not_creative');
  }
  assert.equal(l.recordPriors(S(), [{ pos: P(0) }]).code, 'not_creative');
  assert.equal(l.size, 0);
});

test('only adapter-confirmed done receipts with enumerated changed bind', () => {
  const l = ledger();
  const c = [ch(0, 'minecraft:dirt', 'minecraft:stone')];
  assert.equal(l.bindReceipt(S(), receipt(1, c, { source: 'local' }), { creative: C }).code, 'not_adapter_receipt');
  assert.equal(l.bindReceipt(S(), { ...receipt(2, c), result: { status: 'rejected', evidence: { changed: c } } }, { creative: C }).code, 'not_done');
  assert.equal(l.bindReceipt(S(), { id: 3, source: 'adapter', result: { status: 'done', evidence: { changed: 12 } } }, { creative: C }).code, 'changed_not_enumerated');
  assert.equal(l.bindReceipt(S(), { id: 4, source: 'adapter', result: { status: 'done', evidence: {} } }, { creative: C }).code, 'changed_not_enumerated');
  assert.equal(l.bindReceipt(S(), receipt(5, [{ pos: P(0), from: 'Stone', to: 'minecraft:stone' }]), { creative: C }).code, 'bad_receipt');
  assert.equal(l.bindReceipt(S(), receipt(6, [{ pos: { x: 1.5, y: 1, z: 1 }, from: 'a:b', to: 'a:c' }]), { creative: C }).code, 'bad_receipt');
  assert.equal(l.bindReceipt(S(), null, { creative: C }).code, 'bad_receipt');
  assert.equal(l.size, 0);
});

test('boundedness: exactly 4096 cells fit, one more is rejected atomically; max cannot be raised', () => {
  assert.equal(MAX_CELLS, 4096);
  assert.throws(() => new CreativePreimageLedger({ maxCells: 4097 }), RangeError);
  assert.throws(() => new CreativePreimageLedger({ maxCells: 0 }), RangeError);
  const l = ledger();
  const entries = n => Array.from({ length: n }, (_, i) => ({ pos: P(i, 70, 0), prior_block: 'minecraft:dirt' }));
  assert.equal(l.recordPriors(S(), entries(4096), { creative: C }).added, 4096);
  assert.equal(l.size, 4096);
  assert.equal(l.recordPriors(S(), [{ pos: P(5000), prior_block: 'minecraft:dirt' }], { creative: C }).code, 'overflow');
  // Batch that mixes existing and one new cell: rejected whole.
  assert.equal(l.recordPriors(S(), [{ pos: P(0), prior_block: 'minecraft:dirt' }, { pos: P(5000), prior_block: 'minecraft:dirt' }], { creative: C }).code, 'overflow');
  assert.equal(l.bindReceipt(S(), receipt(1, [ch(5000, 'minecraft:dirt', 'minecraft:stone')]), { creative: C }).code, 'overflow');
  // Other scopes share the same global cap.
  assert.equal(l.recordPriors(S({ part: 'walls' }), [{ pos: P(0) }], { creative: C }).code, 'overflow');
  assert.equal(l.size, 4096);
  // Oversized batch fails before any work.
  assert.equal(l.recordPriors(S(), entries(4097), { creative: C }).code, 'bad_entries');
  // Freed room is reusable.
  assert.equal(l.discard(S()).removed, 4096);
  assert.equal(l.size, 0);
  assert.equal(l.recordPriors(S(), entries(1), { creative: C }).ok, true);
});

test('boundedness: smaller configured cap', () => {
  const l = ledger(S(), { maxCells: 2 });
  assert.equal(l.recordPriors(S(), [{ pos: P(0) }, { pos: P(1) }, { pos: P(2) }], { creative: C }).code, 'bad_entries');
  assert.equal(l.recordPriors(S(), [{ pos: P(0) }, { pos: P(1) }], { creative: C }).ok, true);
});

test('receipt count is bounded', () => {
  const l = ledger();
  let ok = 0;
  l.recordPriors(S(), [{ pos: P(0), prior_block: 'minecraft:a0' }], { creative: C });
  for (let i = 0; i < 4200; i++) {
    const r = l.bindReceipt(S(), receipt(i, [ch(0, i === 0 ? 'minecraft:a0' : `minecraft:a${i}`, `minecraft:a${i + 1}`)]), { creative: C });
    if (r.ok) ok++; else { assert.equal(r.code, 'receipt_overflow'); break; }
  }
  assert.equal(ok, 4096);
});

test('ordering: preview is top-down (y desc, then x, z) regardless of receipt order', () => {
  const l = ledger();
  const cells = [[0, 70, 0], [1, 72, 0], [0, 72, 0], [0, 72, 1], [5, 71, 0]];
  l.recordPriors(S(), cells.map(([x, y, z]) => ({ pos: P(x, y, z), prior_block: 'minecraft:dirt' })), { creative: C });
  l.bindReceipt(S(), receipt(1, [...cells].reverse().map(([x, y, z]) => ch(x, 'minecraft:dirt', 'minecraft:stone', y, z))), { creative: C });
  assert.deepEqual(l.preview(S(), { creative: C }).cells.map(c => [c.pos.x, c.pos.y, c.pos.z]),
    [[0, 72, 0], [0, 72, 1], [1, 72, 0], [5, 71, 0], [0, 70, 0]]);
});

test('ordering: prior must precede mutation; order of receipts must chain', () => {
  const l = ledger();
  l.recordPriors(S(), [{ pos: P(0), prior_block: 'minecraft:dirt' }], { creative: C });
  assert.equal(l.bindReceipt(S(), receipt(1, [ch(0, 'minecraft:dirt', 'minecraft:stone')]), { creative: C }).ok, true);
  // Out-of-order / forged: second receipt claims it started from dirt again.
  assert.equal(l.bindReceipt(S(), receipt(2, [ch(0, 'minecraft:dirt', 'minecraft:glass')]), { creative: C }).code, 'conflict');
  // Proper chain keeps the original pre-image.
  assert.equal(l.bindReceipt(S(), receipt(3, [ch(0, 'minecraft:stone', 'minecraft:glass')]), { creative: C }).ok, true);
  assert.deepEqual(l.preview(S(), { creative: C }).cells, [{ pos: P(0), restore_to: 'minecraft:dirt' }]);
});

test('duplicate policy: identical repeats are no-ops, differing ones conflict and change nothing', () => {
  const l = ledger();
  const e = [{ pos: P(0), prior_block: 'minecraft:dirt' }];
  l.recordPriors(S(), e, { creative: C });
  assert.deepEqual(l.recordPriors(S(), e, { creative: C }), { ok: true, added: 0, duplicates: 1 });
  assert.equal(l.recordPriors(S(), [{ pos: P(0), prior_block: 'minecraft:sand' }], { creative: C }).code, 'conflict');
  assert.equal(l.recordPriors(S(), [{ pos: P(0) }], { creative: C }).code, 'conflict', 'unknown does not overwrite observed');
  assert.equal(l.recordPriors(S(), [{ pos: P(9), prior_block: 'minecraft:a' }, { pos: P(9), prior_block: 'minecraft:b' }], { creative: C }).code, 'conflict');
  assert.equal(l.size, 1);
  const r = receipt(7, [ch(0, 'minecraft:dirt', 'minecraft:stone')]);
  assert.equal(l.bindReceipt(S(), r, { creative: C }).bound, 1);
  assert.deepEqual(l.bindReceipt(S(), r, { creative: C }), { ok: true, bound: 0, duplicate: true });
  assert.equal(l.bindReceipt(S(), receipt(7, [ch(0, 'minecraft:dirt', 'minecraft:glass')]), { creative: C }).code, 'conflict');
  assert.equal(l.bindReceipt(S(), receipt(8, [ch(0, 'minecraft:stone', 'minecraft:a'), ch(0, 'minecraft:stone', 'minecraft:a')]), { creative: C }).code, 'conflict');
  assert.equal(l.bindReceipt(S(), receipt(9, [ch(0, 'minecraft:sand', 'minecraft:a')]), { creative: C }).code, 'conflict');
  assert.equal(l.preview(S(), { creative: C }).total_changed, 1);
});

test('rejected receipt is atomic: nothing bound or registered', () => {
  const l = ledger();
  l.recordPriors(S(), [{ pos: P(0), prior_block: 'minecraft:dirt' }], { creative: C });
  const r = l.bindReceipt(S(), receipt(1, [ch(1, 'minecraft:air', 'minecraft:stone'), ch(0, 'minecraft:sand', 'minecraft:stone')]), { creative: C });
  assert.equal(r.code, 'conflict');
  assert.equal(l.size, 1);
  assert.equal(l.preview(S(), { creative: C }).total_changed, 0);
  assert.equal(l.preview(S(), { creative: C }).unattested, 1);
});

test('overlap policy: overwritten-by-another-part cells are contested, not restorable', () => {
  const l = ledger();
  const roof = S(), walls = S({ part: 'walls' });
  l.recordPriors(roof, [{ pos: P(0), prior_block: 'minecraft:dirt' }, { pos: P(1), prior_block: 'minecraft:dirt' }], { creative: C });
  l.bindReceipt(roof, receipt(1, [ch(0, 'minecraft:dirt', 'minecraft:stone'), ch(1, 'minecraft:dirt', 'minecraft:stone')]), { creative: C });
  l.recordPriors(walls, [{ pos: P(0), prior_block: 'minecraft:stone' }], { creative: C });
  l.bindReceipt(walls, receipt(2, [ch(0, 'minecraft:stone', 'minecraft:glass')]), { creative: C });
  const a = l.preview(roof, { creative: C }), b = l.preview(walls, { creative: C });
  assert.equal(a.contested, 1);
  assert.deepEqual(a.cells.map(c => c.pos.x), [1]);
  assert.equal(a.summary, '1/2');
  assert.equal(b.contested, 0, 'later writer keeps its own restore');
  assert.deepEqual(b.cells, [{ pos: P(0), restore_to: 'minecraft:stone' }]);
});

test('scope isolation: owner/world/body/job/part never mix; foreign receipts cannot bind', () => {
  const l = new CreativePreimageLedger();
  const scopes = [S(), S({ owner: 'eve' }), S({ world: 'nether' }), S({ body: 'h_2' }), S({ job: 'j2' }), S({ part: 'floor' })];
  for (const s of scopes) assert.equal(l.observeEpoch(s).ok, true);
  scopes.forEach((s, i) => {
    l.recordPriors(s, [{ pos: P(i) }, { pos: P(100), prior_block: `minecraft:b${i}` }], { creative: C });
    l.bindReceipt(s, receipt(1, [ch(100, `minecraft:b${i}`, 'minecraft:stone')]), { creative: C });
  });
  // Distinct (owner|world) pairs keep a shared coordinate; same owner+world scopes would contest it.
  assert.deepEqual(l.preview(scopes[1], { creative: C }).cells, [{ pos: P(100), restore_to: 'minecraft:b1' }]);
  assert.deepEqual(l.preview(scopes[2], { creative: C }).cells, [{ pos: P(100), restore_to: 'minecraft:b2' }]);
  assert.equal(l.preview(scopes[1], { creative: C }).contested, 0);
  assert.equal(l.preview(scopes[0], { creative: C }).contested, 1, 'same owner+world, later part overwrote it');
  assert.equal(l.preview(scopes[0], { creative: C }).unattested, 1);
  // Receipt minted for one part cannot be replayed into another scope (from mismatch).
  assert.equal(l.bindReceipt(scopes[1], receipt(2, [ch(100, 'minecraft:b2', 'minecraft:glass')]), { creative: C }).code, 'conflict');
  // Unknown scope has no preview; bad scopes rejected.
  assert.equal(l.preview(S({ part: 'nope' }), { creative: C }).code, 'unknown_scope');
  assert.equal(l.preview(S({ owner: '' }), { creative: C }).code, 'bad_scope');
  assert.equal(l.recordPriors({ ...S(), extra: 1, job: undefined }, [{ pos: P(0) }], { creative: C }).code, 'bad_scope');
});

test('a receipt id or self-declared body/epoch from elsewhere cannot bind into another scope', () => {
  const l = ledger(), walls = S({ part: 'walls' });
  l.observeEpoch(walls);
  const r = receipt(1, [ch(0, 'minecraft:a', 'minecraft:b')]);
  assert.equal(l.bindReceipt(S(), r, { creative: C }).ok, true);
  assert.equal(l.bindReceipt(walls, receipt(1, [ch(5, 'minecraft:a', 'minecraft:b')]), { creative: C }).code, 'foreign_receipt');
  assert.equal(l.bindReceipt(walls, receipt(2, [ch(5, 'minecraft:a', 'minecraft:b')], { body: 'h_other' }), { creative: C }).code, 'foreign_receipt');
  assert.equal(l.bindReceipt(walls, receipt(3, [ch(5, 'minecraft:a', 'minecraft:b')], { stop_epoch: 'e0' }), { creative: C }).code, 'stale_epoch');
  assert.equal(l.bindReceipt(walls, receipt(4, [ch(5, 'minecraft:a', 'minecraft:b')], { body: 'h_1', stop_epoch: 'e1' }), { creative: C }).ok, true);
  l.discard(S());
  assert.equal(l.bindReceipt(walls, receipt(1, [ch(6, 'minecraft:a', 'minecraft:b')]), { creative: C }).ok, true, 'discard frees the id');
});

test('epoch change: stale-epoch writes are rejected, old scope previews stale, new epoch starts clean', () => {
  const l = ledger();
  l.recordPriors(S(), [{ pos: P(0), prior_block: 'minecraft:dirt' }], { creative: C });
  l.bindReceipt(S(), receipt(1, [ch(0, 'minecraft:dirt', 'minecraft:stone')]), { creative: C });
  assert.equal(l.preview(S(), { creative: C }).stale, false);
  assert.deepEqual(l.observeEpoch(S({ stopEpoch: 'e2' })), { ok: true, changed: true });
  assert.equal(l.recordPriors(S(), [{ pos: P(1) }], { creative: C }).code, 'stale_epoch');
  assert.equal(l.bindReceipt(S(), receipt(2, [ch(1, 'minecraft:a', 'minecraft:b')]), { creative: C }).code, 'stale_epoch');
  const old = l.preview(S(), { creative: C });
  assert.equal(old.stale, true);
  assert.equal(old.restorable, 0, 'stale epoch withholds all cells');
  assert.deepEqual(old.cells, []);
  assert.equal(old.withheld_stale, 1);
  assert.equal(old.total_changed, 1);
  assert.equal(old.authority, 'none');
  // Rolling back to an old epoch is refused; new epoch scope is separate.
  assert.equal(l.observeEpoch(S()).code, 'stale_epoch');
  assert.equal(l.preview(S({ stopEpoch: 'e2' }), { creative: C }).code, 'unknown_scope');
  assert.equal(l.recordPriors(S({ stopEpoch: 'e2' }), [{ pos: P(0), prior_block: 'minecraft:stone' }], { creative: C }).ok, true);
  // Epoch never observed => rejected; other bodies unaffected.
  assert.equal(l.recordPriors(S({ body: 'h_9' }), [{ pos: P(0) }], { creative: C }).code, 'epoch_unobserved');
  l.observeEpoch(S({ body: 'h_2' }));
  assert.equal(l.recordPriors(S({ body: 'h_2' }), [{ pos: P(0) }], { creative: C }).ok, true);
});

test('epoch history bound closes the body without ever resurrecting retired data', () => {
  const l = ledger();
  l.recordPriors(S(), [{ pos: P(0), prior_block: 'minecraft:dirt' }], { creative: C });
  l.bindReceipt(S(), receipt(1, [ch(0, 'minecraft:dirt', 'minecraft:stone')]), { creative: C });
  for (let i = 2; i <= 65; i++) assert.equal(l.observeEpoch(S({ stopEpoch: `e${i}` })).ok, true);
  assert.deepEqual(l.observeEpoch(S({ stopEpoch: 'e66' })), { ok: true, changed: true, closed: true });
  for (const stopEpoch of ['e1', 'e65', 'e66', 'e67']) {
    const s = S({ stopEpoch });
    assert.equal(l.observeEpoch(s).code, 'epoch_history_full');
    assert.equal(l.recordPriors(s, [{ pos: P(1) }], { creative: C }).code, 'stale_epoch');
    assert.equal(l.bindReceipt(s, receipt(2, [ch(1, 'minecraft:air', 'minecraft:stone')]), { creative: C }).code, 'stale_epoch');
  }
  assert.equal(l.preview(S(), { creative: C }).stale, true);
  assert.deepEqual(l.preview(S(), { creative: C }).cells, []);
  assert.equal(l.observeEpoch(S({ body: 'other' })).ok, true);
});

test('discarding an overwriter never resurrects a surviving obsolete pre-image', () => {
  const l = ledger(), b = S({ part: 'walls' });
  l.recordPriors(S(), [{ pos: P(0), prior_block: 'minecraft:stone' }], { creative: C });
  l.bindReceipt(S(), receipt(1, [ch(0, 'minecraft:stone', 'minecraft:dirt')]), { creative: C });
  l.recordPriors(b, [{ pos: P(0), prior_block: 'minecraft:dirt' }], { creative: C });
  l.bindReceipt(b, receipt(2, [ch(0, 'minecraft:dirt', 'minecraft:gold_block')]), { creative: C });
  assert.equal(l.preview(S(), { creative: C }).contested, 1);
  l.discard(b);
  assert.equal(l.size, 1);
  assert.equal(l.preview(S(), { creative: C }).contested, 1);
  assert.deepEqual(l.preview(S(), { creative: C }).cells, []);
});

test('preview is inert: frozen, no functions, no authority, no mutation of ledger', () => {
  const l = ledger();
  l.recordPriors(S(), [{ pos: P(0), prior_block: 'minecraft:dirt' }], { creative: C });
  l.bindReceipt(S(), receipt(1, [ch(0, 'minecraft:dirt', 'minecraft:stone')]), { creative: C });
  const p = l.preview(S(), { creative: C });
  assert.equal(Object.isFrozen(p), true);
  assert.equal(Object.isFrozen(p.cells[0].pos), true);
  assert.throws(() => { p.cells.push({}); }, TypeError);
  assert.equal(JSON.stringify(p), JSON.stringify(structuredClone(p)));
  const walk = v => { assert.notEqual(typeof v, 'function'); if (v && typeof v === 'object') Object.values(v).forEach(walk); };
  walk(p);
  assert.equal(l.preview(S(), { creative: C }).restorable, 1);
});

test('inputs are copied: later caller mutation cannot alter the ledger', () => {
  const l = ledger();
  const e = [{ pos: P(0), prior_block: 'minecraft:dirt' }], r = receipt(1, [ch(0, 'minecraft:dirt', 'minecraft:stone')]);
  l.recordPriors(S(), e, { creative: C });
  l.bindReceipt(S(), r, { creative: C });
  e[0].pos.x = 99; e[0].prior_block = 'minecraft:tnt'; r.result.evidence.changed[0].to = 'minecraft:tnt';
  assert.deepEqual(l.preview(S(), { creative: C }).cells, [{ pos: P(0), restore_to: 'minecraft:dirt' }]);
});

test('discard releases only its scope and counts', () => {
  const l = ledger();
  const other = S({ part: 'walls' });
  l.recordPriors(S(), [{ pos: P(0) }], { creative: C });
  l.recordPriors(other, [{ pos: P(1) }], { creative: C });
  assert.deepEqual(l.discard(S()), { ok: true, removed: 1 });
  assert.equal(l.size, 1);
  assert.equal(l.preview(S(), { creative: C }).code, 'unknown_scope');
  assert.equal(l.preview(other, { creative: C }).unattested, 1);
  assert.deepEqual(l.discard(S()), { ok: true, removed: 0 });
});

test('zero effects: module imports nothing and touches no network/process/fs surface', async () => {
  const src = readFileSync(new URL('../creative-preimages.mjs', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  assert.equal(/^\s*import\s/m.test(src), false);
  for (const banned of ['fetch(', 'WebSocket', 'process.', 'require(', 'RCON', 'rcon', 'setTimeout', 'setInterval', 'Date.now', 'Math.random', 'node:']) {
    assert.equal(src.includes(banned), false, `source must not contain ${banned}`);
  }
  const names = Object.keys(await import('../creative-preimages.mjs')).sort();
  assert.deepEqual(names, ['CreativePreimageLedger', 'MAX_BODIES', 'MAX_CELLS', 'MAX_RECEIPTS', 'UNKNOWN']);
  // Runtime proof: a full cycle performs no global I/O calls.
  const g = globalThis, hit = [];
  const orig = { fetch: g.fetch, WebSocket: g.WebSocket };
  g.fetch = () => { hit.push('fetch'); throw new Error('net'); };
  g.WebSocket = function () { hit.push('ws'); throw new Error('net'); };
  try {
    const l = ledger();
    l.recordPriors(S(), [{ pos: P(0), prior_block: 'minecraft:dirt' }], { creative: C });
    l.bindReceipt(S(), receipt(1, [ch(0, 'minecraft:dirt', 'minecraft:stone')]), { creative: C });
    l.preview(S(), { creative: C });
    l.discard(S());
  } finally { Object.assign(g, orig); }
  assert.deepEqual(hit, []);
});
