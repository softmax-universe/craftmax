// Fast Loop episodic narrative memory: tick diffing, coalescing, retention, persistence.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EpisodicTimeline, TIMELINE_LIMIT, narrate } from '../episodic-timeline.mjs';

const clock = () => { const c = { t: 1_800_000_000_000, now: () => c.t, tick(ms) { c.t += ms; } }; return c; };
const state = ({ owner = { x: 0, y: 64, z: 0 }, near = [], gaze, online = true, helper = { x: 10, y: 64, z: 10 } } = {}) => ({
  pos: helper, owner: { player: 'p_owner', online, pos: owner, ...(gaze ? { snapshot: { looking_at: gaze } } : {}) },
  near: near.map(([x, y, z, block]) => ({ pos: { x, y, z }, block })),
});
const make = (options = {}) => { const c = clock(); return { c, tl: new EpisodicTimeline({ now: c.now, ...options }) }; };
const texts = tl => tl.entries.map(e => e.text);

test('walking ticks coalesce into one bounded summary instead of one entry per second', () => {
  const { c, tl } = make();
  for (let x = 0; x <= 40; x += 4) { tl.observeState('h_a', state({ owner: { x, y: 64, z: 0 } })); c.tick(1000); }
  const moves = tl.entries.filter(e => e.category === 'move');
  assert.equal(moves.length, 1);
  assert.equal(moves[0].count, 10);
  assert.match(moves[0].text, /walked about 40 blocks east, from \(0, 64, 0\) to \(40, 64, 0\)/);
});

test('sub-threshold jitter is noise and a long pause starts a new walk entry', () => {
  const { c, tl } = make();
  tl.observeState('h_a', state());
  tl.observeState('h_a', state({ owner: { x: 1, y: 64, z: 0 } }));
  assert.equal(tl.entries.length, 0);
  tl.observeState('h_a', state({ owner: { x: 10, y: 64, z: 0 } })); c.tick(60_000);
  tl.observeState('h_a', state({ owner: { x: 10, y: 64, z: -20 } }));
  assert.deepEqual(tl.entries.map(e => e.category), ['move', 'move']);
  assert.match(tl.entries[1].text, /north/);
});

test('digging and placing blocks are summarised from near-frame diffs with counts and location', () => {
  const { c, tl } = make();
  const stone = [[1, 64, 1, 'minecraft:stone'], [1, 65, 1, 'minecraft:stone'], [2, 64, 1, 'minecraft:stone'], [3, 64, 1, 'minecraft:dirt']];
  tl.observeState('h_a', state({ owner: { x: 2, y: 64, z: 2 }, near: stone }));
  c.tick(1000);
  tl.observeState('h_a', state({ owner: { x: 2, y: 64, z: 2 }, near: [[1, 64, 1, 'minecraft:air'], ...stone.slice(1)] }));
  c.tick(1000);
  tl.observeState('h_a', state({ owner: { x: 2, y: 64, z: 2 }, near: [[1, 64, 1, 'minecraft:air'], [1, 65, 1, 'minecraft:air'], [4, 64, 4, 'minecraft:air'], ...stone.slice(2)] }));
  const dug = tl.entries.filter(e => e.category === 'dig');
  assert.equal(dug.length, 1);
  assert.equal(dug[0].count, 2);
  assert.match(dug[0].text, /2 stone removed near \(1, 65, 1\)/);
  c.tick(1000);
  tl.observeState('h_a', state({ owner: { x: 2, y: 64, z: 2 }, near: [...stone.slice(2), [4, 64, 4, 'minecraft:oak_planks']] }));
  assert.match(texts(tl).at(-1), /1 oak planks added near \(4, 64, 4\)/);
});

test('truncated or helper-relative frames never produce phantom dig entries', () => {
  const { tl } = make();
  const near = [[1, 64, 1, 'minecraft:stone']];
  tl.observeState('h_a', state({ near }));
  tl.observeState('h_a', { ...state({ near: [] }), truncated: true });
  tl.observeState('h_a', state({ near, helper: { x: 99, y: 64, z: 99 } }));
  tl.observeState('h_a', state({ near: [], helper: { x: 50, y: 64, z: 50 } }));
  assert.equal(tl.entries.length, 0);
});

test('slow walking accumulates past the noise threshold', () => {
  const {tl} = make();
  for (let x = 0; x <= 10; x++) tl.observeState('h_a', state({owner:{x,y:64,z:0}}));
  assert.match(texts(tl)[0], /walked about 10 blocks east/);
});

test('visibility changes never become invented edits or owner authorship', () => {
  const {tl} = make();
  const stone = [1,64,1,'minecraft:stone'];
  tl.observeState('h_a', state({near:[stone]}));
  tl.observeState('h_a', state({near:[]}));
  tl.observeState('h_a', state({near:[stone]}));
  assert.equal(tl.entries.length,0);
  tl.observeState('h_a', state({near:[[1,64,1,'minecraft:air']]}));
  assert.match(texts(tl)[0], /stone removed/);
  assert.doesNotMatch(texts(tl)[0], /You dug/);
});

test('gaze must dwell, then shifts coalesce into one bounded line', () => {
  const { c, tl } = make();
  const look = (block, x) => state({ gaze: { x, y: 64, z: 0, block } });
  tl.observeState('h_a', look('minecraft:stone', 1)); c.tick(500);
  tl.observeState('h_a', look('minecraft:dirt', 2)); c.tick(500);
  tl.observeState('h_a', look('minecraft:oak_log', 3));
  assert.equal(tl.entries.length, 0, 'flicking across blocks is not a fixation');
  for (const [block, x] of [['minecraft:oak_log', 3], ['minecraft:chest', 4], ['minecraft:chest', 4]]) {
    c.tick(2500); tl.observeState('h_a', look(block, x));
    c.tick(500); tl.observeState('h_a', look(block, x));
    c.tick(2000); tl.observeState('h_a', look(block, x));
  }
  const gazes = tl.entries.filter(e => e.category === 'gaze');
  assert.equal(gazes.length, 1);
  assert.deepEqual(gazes[0].data.targets, ['oak log', 'chest']);
  assert.match(gazes[0].text, /You looked at oak log and chest around \(4, 64, 0\)/);
});

test('helper actions are narrated from receipts, coalesce per op, and mask their own block changes', () => {
  const { c, tl } = make();
  const near = [[1, 64, 1, 'minecraft:stone'], [2, 64, 1, 'minecraft:stone']];
  tl.observeState('h_a', state({ near }));
  tl.observeAction('action.start', { id: 'a1', op: 'mc.dig', args: { expectedBlock: 'minecraft:stone' } });
  tl.observeState('h_a', state({ near: near.slice(1) }));
  tl.observeAction('action.result', { id: 'a1', op: 'mc.dig', args: { expectedBlock: 'minecraft:stone' }, receipt: { source: 'adapter', result: { status: 'done' } } });
  c.tick(500);
  tl.observeState('h_a', state({ near: [] }));
  assert.deepEqual(tl.entries.map(e => e.category), ['action']);
  assert.equal(texts(tl)[0], 'I dug 1 block of stone.');
  c.tick(1000);
  tl.observeAction('action.start', { id: 'a2', op: 'mc.goto', args: { x: 5, y: 64, z: 5 } });
  tl.observeAction('action.result', { id: 'a2', op: 'mc.goto', args: { x: 5, y: 64, z: 5 }, receipt: { source: 'adapter', result: { status: 'rejected', code: 'no_path' } } });
  tl.observeAction('action.result', { id: 'q', op: 'mc.query', args: {}, receipt: { source: 'adapter', result: { status: 'done' } } });
  assert.deepEqual(tl.entries.map(e => e.category), ['action', 'action'], 'read-only queries are not narrated');
  assert.match(texts(tl)[1], /I tried to walk but it ended rejected/);
});

test('owner chat and presence are never coalesced; control characters and long text are bounded', () => {
  const { tl } = make();
  tl.observeState('h_a', state());
  tl.observeChat('owner', 'come over\nhere');
  tl.observeChat('owner', 'please ' + 'x'.repeat(500));
  tl.observeChat('self', 'On my way.');
  tl.observeState('h_a', state({ online: false }));
  assert.deepEqual(tl.entries.map(e => e.category), ['chat', 'chat', 'chat', 'presence']);
  assert.equal(tl.entries[0].text, 'You told me: “come over here”');
  assert.ok(tl.entries[1].text.length < 200);
  assert.equal(tl.entries[3].text, 'You went offline.');
});

test('self chat requires exact successful adapter shown evidence', () => {
  const { tl } = make();
  for (const receipt of [undefined, { source: 'local', result: { status: 'done', code: 'shown', evidence: { shown: 'local draft' } } },
    { source: 'adapter', result: { status: 'rejected', code: 'moderation_dropped', evidence: { shown: 'rejected' } } },
    { source: 'adapter', result: { status: 'done', code: 'shown' } },
    { source: 'adapter', result: { status: 'done', code: 'shown', evidence: { shown: 42 } } }]) tl.observeReply(receipt);
  assert.equal(tl.entries.length, 0);
  tl.observeReply({ source: 'adapter', result: { status: 'done', code: 'shown', evidence: { shown: 'Actual Minecraft text' } } });
  assert.deepEqual(texts(tl), ['I answered: “Actual Minecraft text”']);
});

test('retention keeps only the newest limit entries and recall is oldest-first with ages', () => {
  const { c, tl } = make({ limit: 5 });
  for (let i = 0; i < 12; i++) { tl.observeChat('owner', 'msg ' + i); c.tick(1000); }
  assert.equal(tl.entries.length, 5);
  assert.deepEqual(tl.entries.map(e => e.data.text), ['msg 7', 'msg 8', 'msg 9', 'msg 10', 'msg 11']);
  const recall = tl.recall(3);
  assert.deepEqual(recall.map(r => r.text), ['You told me: “msg 9”', 'You told me: “msg 10”', 'You told me: “msg 11”']);
  assert.equal(recall.at(-1).ago_s, 1);
  assert.equal(TIMELINE_LIMIT, 20);
  assert.throws(() => new EpisodicTimeline({ limit: 0 }), /Invalid timeline limit/);
});

test('timeline persists atomically under the state root, reloads bounded, and ignores corrupt files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'timeline-'));
  try {
    const file = join(dir, 'nested', 'timeline.json'), c = clock();
    const first = new EpisodicTimeline({ file, now: c.now, limit: 3 });
    for (let i = 0; i < 5; i++) { first.observeChat('owner', 'hello ' + i); c.tick(10); }
    first.close();
    const reloaded = new EpisodicTimeline({ file, now: c.now, limit: 3 });
    assert.deepEqual(reloaded.entries.map(e => e.text), first.entries.map(e => e.text));
    reloaded.observeChat('owner', 'after restart');
    assert.equal(reloaded.entries.at(-1).id, 6, 'ids continue after restart');
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).entries.length, 3);
    writeFileSync(file, '{not json');
    assert.equal(new EpisodicTimeline({ file, now: c.now }).entries.length, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('failed destinations never replace successful receipts', () => {
  const {tl} = make();
  for (const [x,status] of [[12,'done'],[99,'rejected']]) tl.observeAction('action.result',{
    id:String(x),op:'mc.goto',args:{x,y:70,z:0},receipt:{source:'adapter',result:{status}}});
  assert.equal(tl.entries.length,2);
  assert.match(texts(tl)[0], /walked to \(12, 70, 0\)/);
  assert.match(texts(tl)[1], /tried to walk/);
});

test('out-and-back walking is around, not a compass direction', () => {
  const {tl} = make();
  for (const x of [0,4,0]) tl.observeState('h_a',state({owner:{x,y:64,z:0}}));
  assert.match(texts(tl)[0], /8 blocks around/);
});

test('a gaze dwell is recorded on departure when unchanged ticks are suppressed', () => {
  const {tl,c} = make();
  tl.observeState('h_a',state({gaze:{x:1,y:64,z:0,block:'minecraft:stone'}}));
  c.tick(3000); tl.observeState('h_a',state());
  assert.match(texts(tl)[0], /looked at stone/);
});

test('malformed persisted rows cannot disable valid recall', () => {
  const dir=mkdtempSync(join(tmpdir(),'timeline-'));
  try {
    const file=join(dir,'timeline.json');
    writeFileSync(file,JSON.stringify({version:1,entries:[{id:1,at:1e20,until:1e20,category:'chat',text:'bad',data:{}}]}));
    const tl=new EpisodicTimeline({file}); tl.observeChat('owner','valid');
    assert.equal(tl.recall().length,1); tl.close();
  } finally {rmSync(dir,{recursive:true,force:true});}
});

test('change notifications are debounced and snapshots expose structured rows, not raw tick data', async () => {
  const seen = [], { tl } = make({ notifyDelayMs: 5, onChange: snapshot => seen.push(snapshot) });
  tl.observeChat('owner', 'one'); tl.observeChat('owner', 'two');
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(seen.length, 1);
  const [row] = seen[0].entries;
  assert.deepEqual(Object.keys(row).sort(), ['at', 'category', 'count', 'icon', 'id', 'text', 'until']);
  assert.equal(seen[0].coglet, 'memory/timeline');
  assert.equal(seen[0].capacity, 20);
  assert.equal(narrate({ category: 'unknown' }), '');
});

const build = (tl, id, op, args, changed, status = 'done') => {
  tl.observeAction('action.start', { id, op, args });
  tl.observeAction('action.result', { id, op, args, receipt: { source: 'adapter', result: { status, evidence: { completed: changed.length, changed } } } });
};
const cells = (block, n, from = 'minecraft:air', y = 64) => Array.from({ length: n }, (_, x) => ({ pos: { x, y, z: 0 }, from, to: block }));

test('7 consecutive mc.fill_area calls with owner gaze/move ticks collapse into one narrated entry', () => {
  const { c, tl } = make();
  tl.observeState('h_a', state());
  const mix = [['minecraft:oak_leaves', 4], ['minecraft:oak_leaves', 4], ['minecraft:oak_log', 2], ['minecraft:oak_leaves', 4],
    ['minecraft:oak_leaves', 4], ['minecraft:oak_log', 2], ['minecraft:oak_leaves', 4]];
  mix.forEach(([block, n], i) => {
    c.tick(2500);
    build(tl, `f${i}`, 'mc.fill_area', { block, x: i, y: 64, z: 0, x2: i + 3, y2: 64, z2: 0 }, cells(block, n));
    c.tick(2500);
    // Owner watches Pip: walks a few blocks and gazes at the build between helper actions.
    tl.observeState('h_a', state({ owner: { x: (i + 1) * 5, y: 64, z: 3 }, gaze: { x: i, y: 64, z: 0, block } }));
    c.tick(2500);
    tl.observeState('h_a', state({ owner: { x: (i + 1) * 5, y: 64, z: 3 }, gaze: { x: i, y: 64, z: 0, block } }));
  });
  const fills = tl.entries.filter(e => e.category === 'action');
  assert.equal(fills.length, 1);
  assert.equal(fills[0].text, 'I filled 20 oak leaves and 4 oak logs (7 ops).');
  assert.equal(fills[0].count, 7);
  assert.ok(!texts(tl).some(t => /I ran mc\./.test(t)));
  assert.ok(texts(tl).every(t => !/mc\.fill_area/.test(t)));
});

test('mc.clear_area bursts aggregate block totals and unrelated ops still break the run', () => {
  const { c, tl } = make();
  for (let i = 0; i < 3; i++) {
    build(tl, `c${i}`, 'mc.clear_area', { x: 0, y: 64, z: 0, x2: 3, y2: 65, z2: 3 }, cells(i === 0 ? 'minecraft:air' : 'minecraft:air', 32, i === 1 ? 'minecraft:dirt' : 'minecraft:stone'));
    c.tick(3000);
  }
  assert.equal(texts(tl).length, 1);
  assert.equal(texts(tl)[0], 'I cleared 96 blocks (3 ops).');
  build(tl, 'g', 'mc.goto', { x: 1, y: 64, z: 1 }, []);
  build(tl, 'c3', 'mc.clear_area', { x: 0, y: 64, z: 0, x2: 1, y2: 64, z2: 1 }, cells('minecraft:air', 4, 'minecraft:stone'));
  assert.deepEqual(texts(tl).slice(1), ['I walked to (1, 64, 1).', 'I cleared 4 blocks.']);
});

test('mc.blueprint narrates the shape, and fill bursts split on chat or after the coalescing window', () => {
  const { c, tl } = make();
  build(tl, 'b1', 'mc.blueprint', { block: 'minecraft:oak_planks', shape: 'hut', size: { x: 3, y: 3, z: 3 }, x: 0, y: 64, z: 0 }, cells('minecraft:oak_planks', 20));
  assert.equal(texts(tl)[0], 'I built a hut from 20 oak planks.');
  build(tl, 'f1', 'mc.fill_area', { block: 'minecraft:dirt' }, cells('minecraft:dirt', 3));
  tl.observeChat('self', 'Done.');
  build(tl, 'f2', 'mc.fill_area', { block: 'minecraft:dirt' }, cells('minecraft:dirt', 3));
  c.tick(31_000);
  build(tl, 'f3', 'mc.fill_area', { block: 'minecraft:dirt' }, cells('minecraft:dirt', 3));
  assert.deepEqual(texts(tl).slice(1), ['I filled 3 dirt.', 'I answered: “Done.”', 'I filled 3 dirt.', 'I filled 3 dirt.']);
  assert.equal(narrate({ category: 'action', data: { op: 'mc.fill_area', args: {}, ok: 0, failed: 1, status: 'rejected' } }),
    'I tried to fill an area but it ended rejected.');
});

test('cancelled and timed-out area work preserves confirmed partial changes', () => {
  for (const [op, status, block, from, expected] of [
    ['mc.fill_area', 'cancelled', 'minecraft:oak_log', 'minecraft:air', 'filled 3 oak logs'],
    ['mc.clear_area', 'timed_out', 'minecraft:air', 'minecraft:stone', 'cleared 3 blocks'],
  ]) {
    const { tl } = make();
    build(tl, 'partial', op, { block }, cells(block, 3, from), status);
    assert.equal(tl.entries[0].data.blocks, 3);
    assert.match(texts(tl)[0], new RegExp(expected));
    assert.match(texts(tl)[0], new RegExp('ended ' + status));
  }
});

test('zero-change area receipts never imply successful construction or an empty area', () => {
  for (const op of ['mc.fill_area', 'mc.clear_area', 'mc.blueprint']) {
    const { tl } = make();
    build(tl, 'zero', op, { block: 'minecraft:oak_planks', shape: 'hut' }, []);
    assert.match(texts(tl)[0], /no confirmed block changes/);
    assert.doesNotMatch(texts(tl)[0], /built a hut|nothing to clear|filled an area/);
  }
});

test('long material bursts stay bounded and survive persistence', () => {
  const dir = mkdtempSync(join(tmpdir(), 'timeline-'));
  try {
    const file = join(dir, 'timeline.json'), { tl } = make({ file });
    for (let i = 0; i < 12; i++) {
      const block = 'minecraft:' + String(i) + 'a'.repeat(117);
      build(tl, String(i), 'mc.fill_area', { block }, cells(block, 2));
    }
    assert.ok(tl.entries[0].text.length <= 400);
    assert.ok(JSON.stringify(tl.entries[0].data).length <= 2048);
    tl.close();
    const loaded = new EpisodicTimeline({ file });
    assert.deepEqual(texts(loaded), texts(tl));
    assert.equal(loaded.entries[0].data.blocks, 24);
  } finally { rmSync(dir, { recursive: true, force: true }); }});

test('20 hot events promote to L1, then overflow to L2, retaining exact archive and stable prefix', () => {
  const {tl,c} = make();
  for (let i=0;i<20;i++) {tl.observeChat('owner', 'event '+i);c.tick(1);}
  assert.equal(tl.temporal.l1.length,0);
  tl.observeChat('owner','event 20');c.tick(1);
  assert.equal(tl.temporal.l1.length,1);
  assert.equal(tl.temporal.l0.length,11);
  const prefix=tl.temporal.render().prefix;
  tl.observeChat('owner','event 21');c.tick(1);
  assert.equal(tl.temporal.render().prefix,prefix);
  for(let i=22;i<151;i++){tl.observeChat('owner','event '+i);c.tick(1);}
  assert.ok(tl.temporal.l2.length>0);
  assert.ok(tl.temporal.l0.length<=20);
  const chapter=tl.temporal.l2[0];
  assert.equal(tl.drillDown(chapter.id).length,chapter.event_count);
  assert.equal(tl.drillDown(chapter.id)[0].data.text,'event 0');
  tl.close();
});

test('failed and timed-out model summarizers use deterministic fallback and facts hook', async () => {
  const seen=[];
  const a=make({summarizer:()=>{throw Error('offline')},onFacts:rows=>seen.push(rows)}).tl;
  const d=make().tl;
  for(let i=0;i<111;i++){a.observeChat('owner','event '+i);d.observeChat('owner','event '+i);}
  await a.settled();
  assert.deepEqual(a.temporal.l1,d.temporal.l1);
  assert.deepEqual(a.temporal.l2,d.temporal.l2);
  assert.ok(seen.length>0);
  const hung=make({summarizer:()=>new Promise(()=>{}),summaryTimeoutMs:1}).tl;
  for(let i=0;i<21;i++)hung.observeChat('owner','event '+i);
  await hung.settled();
  assert.equal(hung.temporal.l1[0].method,'fallback');
  a.close();d.close();hung.close();
});

test('32k-event history reloads, drills every archived event, and accepts a staged model append', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'long-timeline-'));
  let loaded;
  try {
    const file = join(dir, 'timeline.json'), { tl, c } = make({ file });
    for (let i = 0; i < 32000; i++) { tl.observeChat('owner', 'event ' + i); c.tick(1); }
    const context = tl.context();
    await tl.close();
    loaded = new EpisodicTimeline({ file, now: c.now, summarizer: () => { throw Error('offline'); } });
    assert.equal(loaded.temporal.totalEvents, 32000);
    assert.equal(loaded.context(), context);
    const archived = [...loaded.temporal.l2, ...loaded.temporal.l1].flatMap(node => loaded.drillDown(node.id));
    const all = [...archived, ...loaded.entries];
    assert.deepEqual(all.map(row => row.data.text), Array.from({ length: 32000 }, (_, i) => 'event ' + i));
    loaded.observeChat('owner', 'after restart');
    await loaded.settled();
    assert.equal(loaded.temporal.totalEvents, 32001);
    assert.equal(loaded.entries.at(-1).data.text, 'after restart');
    assert.ok(loaded.temporal.l0.length <= 20);
  } finally {
    await loaded?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('all tiers and raw children survive a persistence round trip', () => {
  const dir=mkdtempSync(join(tmpdir(),'compressed-timeline-'));
  try {
    const file=join(dir,'timeline.json'), {tl,c}=make({file});
    for(let i=0;i<501;i++){tl.observeChat('owner','event '+i);c.tick(1);}
    const prefix=tl.context(), id=tl.temporal.l2[0].id, children=tl.drillDown(id);
    tl.flush();tl.close();
    const loaded=new EpisodicTimeline({file,now:c.now});
    assert.equal(loaded.context(),prefix);
    assert.deepEqual(loaded.drillDown(id),children);
    assert.equal(loaded.temporal.totalEvents,501);
    loaded.close();
  } finally {rmSync(dir,{recursive:true,force:true});}
});
