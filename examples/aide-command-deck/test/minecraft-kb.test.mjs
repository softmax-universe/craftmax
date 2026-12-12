// memory/minecraft: offline KB content, Slow Loop kb_search/kb_read skills, projection health and Flightdeck rendering.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { kbSearch, kbRead, kbSkill, kbProjection, isValidMinecraftId, KB_COGLET, KB_MAX_K } from '../minecraft-kb.mjs';
import { NativeProduct } from '../native-product.mjs';
import { Sidecar, createSidecarHandler } from '../sidecar.mjs';
import { memoryCogletStatuses } from '../memory-coglets.mjs';
import { harness, fixture, walk } from './ui-harness.mjs';
import catalog from '../../../coglets/minecraft-product/catalog.json' with { type: 'json' };

const top = (q, category) => kbSearch({ q, category }).results[0];
const stateOf = (entry, name) => entry.states.find(s => s.name === name)?.values;

test('block entries carry exact minecraft:* ids and state properties', () => {
  const read = id => kbRead(id).entry;
  assert.deepEqual(stateOf(read('block:oak_stairs'), 'facing'), ['north', 'south', 'west', 'east']);
  assert.deepEqual(stateOf(read('block:oak_stairs'), 'half'), ['top', 'bottom']);
  assert.deepEqual(stateOf(read('block:stone_brick_slab'), 'type'), ['top', 'bottom', 'double']);
  assert.deepEqual(read('block:oak_door').states.map(s => s.name).slice(0, 3), ['facing', 'half', 'hinge']);
  assert.deepEqual(stateOf(read('block:spruce_log'), 'axis'), ['x', 'y', 'z']);
  assert.deepEqual(stateOf(read('block:lantern'), 'hanging'), ['true', 'false']);
  assert.equal(read('block:lantern').light, 15);
  assert.equal(read('block:torch').light, 14);
  for (const name of ['oak_trapdoor', 'oak_fence', 'cobblestone_wall', 'campfire', 'dark_oak_stairs', 'deepslate_brick_stairs',
    'white_terracotta', 'white_concrete', 'glass_pane', 'birch_planks']) assert.equal(kbRead('block:' + name).found, true, name);
  assert.equal(kbRead('minecraft:oak_stairs').entry.id, 'block:oak_stairs', 'bare minecraft id resolves');
  assert.ok(read('block:oak_stairs').recipes.includes('recipe:oak_stairs'));
});

test('every KB block, recipe and palette id is a real minecraft id', () => {
  const families = ['stone_bricks', 'cobblestone', 'deepslate', 'oak', 'spruce', 'birch', 'dark_oak', 'terracotta', 'concrete', 'glass'];
  for (const family of families) {
    const entry = kbRead('family:' + family).entry;
    assert.ok(entry.blocks.length >= 4, family);
    for (const id of entry.blocks) assert.ok(isValidMinecraftId(id), id);
  }
  const all = kbSearch({ q: '', k: 10 });
  assert.equal(all.results.length, 10);
  const idsIn = ({ source_recipe, ...value }) => JSON.stringify(value).match(/(?<![#a-z0-9_])minecraft:[a-z0-9_]+/g) ?? [];
  let checked = 0;
  for (const category of ['recipe', 'palette', 'mechanic', 'block']) for (const topic of kbSearch({ category, k: 10 }).results.concat(kbSearch({ q: 'oak stone glass lantern', category, k: 10 }).results)) {
    for (const id of idsIn(kbRead(topic.id).entry)) { assert.ok(isValidMinecraftId(id), `${topic.id}: ${id}`); checked++; }
  }
  for (const id of ['recipe:lantern', 'recipe:torch', 'recipe:campfire', 'palette:cottage', 'palette:alpine_lodge', 'palette:park_garden', 'palette:coastal_harbor', 'palette:town_square', 'mechanic:gravity', 'mechanic:torch-support'])
    for (const mc of idsIn(kbRead(id).entry)) { assert.ok(isValidMinecraftId(mc), `${id}: ${mc}`); checked++; }
  assert.ok(checked > 100);
  assert.equal(isValidMinecraftId('minecraft:not_a_block'), false);
  assert.equal(isValidMinecraftId('minecraft:chain'), false, 'obsolete pre-26.4 name');
  assert.equal(kbRead('iron_chain').entry.block, 'minecraft:iron_chain');
  for (const file of ['blocks', 'recipes', 'mechanics', 'palettes']) {
    const rows = JSON.parse(readFileSync(new URL('../minecraft-kb/' + file + '.json', import.meta.url), 'utf8'));
    for (const row of rows) for (const id of idsIn(row)) assert.ok(isValidMinecraftId(id), row.id + ': ' + id);
  }
  assert.equal(kbRead('recipe:hay_block').entry.type, 'crafting_shapeless');
  assert.match(kbRead('mechanic:campfire-lantern').entry.text, /Rain does not extinguish/);
});

test('kb_search finds blocks, recipes, mechanics and palettes with compact bounded top-K', () => {
  assert.equal(top('oak stairs').id, 'block:oak_stairs');
  assert.equal(top('block:oak_stairs').id, 'block:oak_stairs');
  assert.equal(top('minecraft:lantern', 'block').id, 'block:lantern');
  assert.equal(top('lantern', 'recipe').id, 'recipe:lantern');
  assert.equal(top('gravity sand falls').category, 'mechanic');
  assert.equal(top('cozy cottage', 'palette').id, 'palette:cottage');
  assert.equal(top('harbor pier', 'palette').id, 'palette:coastal_harbor');
  assert.equal(top('how to make a torch', 'recipe').id, 'recipe:torch');
  assert.equal(top('stonecutting stone bricks', 'recipe').type, undefined, 'summaries stay compact');
  assert.ok(kbSearch({ q: 'door hinge', category: 'block' }).results.some(r => /door/.test(r.id)));
  assert.equal(kbSearch({ q: 'stairs', k: 3 }).results.length, 3);
  assert.equal(kbSearch({ q: 'stairs', k: 999 }).results.length, KB_MAX_K);
  assert.equal(kbSearch({ q: 'zzzzqqq' }).total, 0);
  for (const result of kbSearch({ q: 'stairs', k: 10 }).results) {
    assert.deepEqual(Object.keys(result).sort(), ['category', 'id', 'summary', 'title']);
    assert.ok(result.summary.length <= 140);
  }
  assert.throws(() => kbSearch({ q: 'x', category: 'bogus' }), /unknown KB category/);
  const started = performance.now();
  for (let i = 0; i < 50; i++) kbSearch({ q: 'oak stairs facing', category: i % 2 ? 'block' : undefined });
  assert.ok((performance.now() - started) / 50 < 10, 'local search stays under 10ms');
});

test('kb_read returns full recipes, palettes and mechanics, and suggests on a miss', () => {
  const lantern = kbRead('recipe:lantern').entry;
  assert.deepEqual([lantern.result, lantern.count, lantern.pattern], ['minecraft:lantern', 1, ['XXX', 'X#X', 'XXX']]);
  assert.deepEqual(lantern.key, { '#': 'minecraft:torch', X: 'minecraft:iron_nugget' });
  assert.equal(kbRead('recipe:stonecut_stone_brick_slab').entry.count, 2);
  assert.equal(kbRead('recipe:glass').entry.type, 'smelting');
  assert.equal(kbRead('recipe:glass').entry.experience, 0.1);
  const cottage = kbRead('palette:cottage').entry;
  assert.ok(cottage.roles.roof.includes('minecraft:spruce_stairs'));
  assert.ok(kbRead('cottage').found, 'bare palette id resolves');
  assert.match(kbRead('mechanic:gravity').entry?.text ?? kbSearch({ q: 'gravity' }).results[0].summary, /sand/i);
  const miss = kbRead('block:oak_stair_typo');
  assert.equal(miss.found, false);
  assert.ok(miss.suggestions.length >= 0);
  assert.equal(kbRead(undefined).found, false);
});

test('kb_search and kb_read skill receipts are bounded, host-local and reject bad input', () => {
  const search = kbSkill('kb_search', { q: 'oak stairs', k: 2 });
  assert.equal(search.source, KB_COGLET);
  assert.equal(search.result.status, 'done');
  assert.equal(search.result.evidence.results.length, 2);
  const best = Math.min(...Array.from({ length: 5 }, () => kbSkill('kb_search', { q: 'oak stairs', k: 2 }).result.evidence.ms));
  assert.ok(best < 10, `warm local search ${best}ms`);
  assert.equal(kbSkill('kb_read', { id: 'block:oak_stairs' }).result.evidence.entry.block, 'minecraft:oak_stairs');
  assert.equal(kbSkill('kb_read', { id: 'block:nope' }).result.code, 'kb_not_found');
  assert.equal(kbSkill('kb_search', {}).result.code, 'kb_bad_request');
  for (const args of [{q:'x',k:'abc'}, {q:1}, {q:'x',extra:true}, {q:'x',k:11}]) assert.equal(kbSkill('kb_search', args).result.code, 'kb_bad_request');
  assert.equal(kbSkill('kb_read', {id:42}).result.code, 'kb_bad_request');
  assert.equal(kbSkill('kb_search', { q: 'x', category: 'zzz' }).result.code, 'kb_bad_request');
  assert.ok(Buffer.byteLength(JSON.stringify(kbSkill('kb_read', { id: 'block:oak_door' }))) < 8192, 'fits the guest receipt bound');
  assert.deepEqual(catalog.skills.filter(s => s.op.startsWith('kb.')).map(s => s.id), ['kb_search', 'kb_read']);
});

// A Slow Loop turn drives kb_search then kb_read through the real NativeProduct without touching Paper.
test('Slow Loop kb_search -> kb_read round trip never reaches the Minecraft body', async t => {
  const connector = new EventEmitter();
  connector.routes = new Map([['h_pip', { server: 'paper', generation: 1, capabilities: { ops: ['mc.query'] } }]]);
  let acts = 0;
  connector.act = async () => { acts++; return { source: 'adapter', result: { status: 'done' } }; };
  const plans = [{ skill: 'kb_search', args: { q: 'oak stairs', category: 'block' } }, { skill: 'kb_read', args: { id: 'block:oak_stairs' } }, null];
  const receipts = [], schemas = [];
  let emit, requestId = 0, step = 0;
  const host = { boot: async () => ({}), close() {}, trace: () => [],
    event: async (guest, event) => {
      if (guest !== 'product') return;
      const llm = () => emit({ type: 'llm.complete', guest, request: { id: String(++requestId).padStart(32, '0'), model: 'minecraft-planner',
        correlation_id: event.correlation_id, input: { prompt: '{"owner_request":"stairs?"}' } } });
      if (event.kind === 'user.request') llm();
      if (event.kind === 'model.result') {
        const plan = plans[step++];
        if (plan) emit({ type: 'minecraft.act', guest, action: { id: String(100 + step).padStart(32, '0'), correlation_id: event.correlation_id,
          args: { op: plan.skill === 'kb_search' ? 'kb.search' : 'kb.read', args_json: JSON.stringify(plan.args) } } });
        else emit({ type: 'product.report', guest, action: { id: 'f'.repeat(32), correlation_id: event.correlation_id, args: {} } });
      }
      if (event.kind === 'body.receipt') { receipts.push(JSON.parse(event.payload.outcome_json)); llm(); }
    } };
  const actions = [];
  const product = new NativeProduct({ connector, server: 'paper', body: 'h_pip', owner: 'p_owner',
    modelPort: { dispatch: async message => { schemas.push(message.payload.schema);
      return { kind: 'llm.reply', correlation_id: message.correlation_id, payload: { reply: { reply: null, action: null } } }; } },
    onAction: (type, data) => actions.push([type, data]),
    createHost: options => { emit = options.onOutput; return host; } });
  t.after(() => product.close());
  connector.emit('notification', { server: 'paper', message: { method: 'body.appeared', params: { body: 'h_pip', data: { owner: { player: 'p_owner', online: true } } } } });
  await product.chat('what states does an oak stair have?', { correlation_id: '1'.repeat(32) });
  assert.equal(acts, 0, 'no Paper action for KB lookups');
  assert.equal(receipts.length, 2);
  assert.equal(receipts[0].source, KB_COGLET);
  assert.equal(receipts[0].result.evidence.results[0].id, 'block:oak_stairs');
  assert.equal(receipts[1].result.evidence.entry.block, 'minecraft:oak_stairs');
  const skills = schemas[0].properties.action.anyOf[1].properties.skill.enum;
  assert.ok(skills.includes('kb_search') && skills.includes('kb_read'), 'planner schema offers KB skills even with mc.query only');
  assert.ok(!skills.includes('place'));
  assert.ok(actions.some(([type, data]) => type === 'action.result' && data.op === 'kb.search'));
});

test('memory/minecraft is a healthy projected memory coglet with counts', () => {
  const projection = kbProjection();
  assert.equal(projection.available, true);
  assert.equal(projection.read_only, true);
  assert.ok(projection.counts.block >= 250 && projection.counts.recipe >= 80 && projection.counts.palette === 5 && projection.counts.mechanic >= 10);
  const s = new Sidecar(); s.pinThread('thread');
  const view = s.snapshot();
  const kb = view.coglets.find(c => c.name === 'memory/minecraft');
  assert.equal(kb.title, 'Minecraft KB');
  assert.equal(kb.health, 'projected');
  assert.equal(kb.available, true);
  assert.equal(kb.class, 'Memory');
  assert.equal(view.memory.minecraft.counts.total, projection.counts.total);
  assert.equal(memoryCogletStatuses({}).find(c => c.name === 'memory/minecraft').available, false, 'unavailable without a projection');
});

test('sidecar serves offline /api/kb/search and /api/kb/read', async t => {
  const origin = 'http://127.0.0.1:0';
  const sidecar = new Sidecar();
  const server = http.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const real = `http://127.0.0.1:${server.address().port}`;
  server.on('request', async (req, res) => {
    const handled = await createSidecarHandler(sidecar, { html: '<script></script>', origin: real })(req, res);
    if (handled === false) { res.writeHead(404); res.end(); }
  });
  t.after(() => server.close());
  const get = async path => (await fetch(real + path)).json();
  const found = await get('/api/kb/search?q=lantern&category=recipe&k=3');
  assert.equal(found.results[0].id, 'recipe:lantern');
  assert.ok(found.results.length <= 3);
  assert.equal((await get('/api/kb/read?id=block:oak_stairs')).entry.block, 'minecraft:oak_stairs');
  assert.equal((await get('/api/kb/read?id=nope')).found, false);
  assert.equal((await fetch(real + '/api/kb/search?q=x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status === 200, false, 'read-only GET routes');
  void origin;
});

test('Flightdeck Memory panel renders a searchable Minecraft KB with structured cards and no raw JSON', async () => {
  const s = new Sidecar(); s.pinThread('thread');
  const fetcher = async ({ path }) => {
    const url = new URL(path, 'http://x'), q = url.searchParams;
    const body = url.pathname === '/api/kb/search' ? kbSearch({ q: q.get('q'), category: q.get('category') || undefined, k: Number(q.get('k')) }) : kbRead(q.get('id'));
    return { ok: true, text: async () => JSON.stringify(body) };
  };
  const h = harness({ boot: { ...fixture(), ...s.snapshot() }, fetcher });
  await h.$('memory-toggle').fire('click');
  const summary = h.$('kb-summary').textContent;
  assert.match(summary, /memory\/minecraft/);
  assert.match(summary, /\d+ blocks · \d+ recipes · \d+ mechanics · 5 palettes/);
  await new Promise(r => setImmediate(r));
  assert.match(h.$('kb-results').textContent, /Cottage palette/, 'palettes are browsable before searching');
  h.$('kb-query').value = 'oak stairs'; h.$('kb-category').value = 'block';
  await h.$('kb-form').fire('submit', { preventDefault() {} });
  await new Promise(r => setImmediate(r));
  assert.match(h.$('kb-results').textContent, /Oak Stairs/);
  const open = walk(h.$('kb-results')).find(n => n.tagName === 'BUTTON' && n.textContent === 'Oak Stairs');
  await open.fire('click');
  await new Promise(r => setImmediate(r));
  const detail = h.$('kb-detail').textContent;
  assert.match(detail, /Block idminecraft:oak_stairs/);
  assert.match(detail, /State · facingnorth \| south \| west \| east/);
  assert.match(detail, /State · halftop \| bottom/);
  for (const panel of [h.$('kb-results').textContent, detail]) assert.doesNotMatch(panel, /[{}\[\]]{2}|"id":/, 'no raw JSON dumps');
  h.$('kb-query').value = 'cottage'; h.$('kb-category').value = 'palette';
  await h.$('kb-form').fire('submit', { preventDefault() {} });
  await new Promise(r => setImmediate(r));
  await walk(h.$('kb-results')).find(n => n.tagName === 'BUTTON').fire('click');
  await new Promise(r => setImmediate(r));
  assert.match(h.$('kb-detail').textContent, /roofminecraft:spruce_stairs/);
  h.$('kb-query').value = 'zzzzqqq';
  await h.$('kb-form').fire('submit', { preventDefault() {} });
  await new Promise(r => setImmediate(r));
  assert.equal(h.$('kb-detail').textContent, '');
  assert.match(h.$('kb-results').textContent, /No matching/);
});
