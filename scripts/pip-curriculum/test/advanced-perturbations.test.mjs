import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectEpisodes } from '../curriculum.mjs';
import { perturb, validateConfig, OWNS_TURN, ADVANCED_HOOKS } from '../perturbations.mjs';
import { pendingOps, opPositions, centroid, lingeringOps, abortSignals } from '../trace-analysis.mjs';

// A scripted fake Flightdeck: `script(text, w)` mutates the trace/overview in
// response to each submitted prompt. wait() polls on a fake clock so budgets bite.
function world(script, extra = {}) {
  const w = { entries: [], seq: 0, clock: 0, busy: false, chat: [], said: [], calls: [], paused: false };
  w.push = row => { w.entries.push({ seq: ++w.seq, kind: 'action', ...row }); };
  w.dispatch = (id, op, args) => w.push({ phase: 'dispatch-attempt', id, op, args });
  w.result = (id, op, extraRow = {}) => w.push({ phase: 'result', id, op, ...extraRow });
  const overview = () => ({ status: { busy: w.busy, paused: w.paused }, chat: structuredClone(w.chat) });
  const ctx = {
    config: { verifySteer: async () => true, verifyPivot: async () => true }, add: (type, data) => w.calls.push([type, data]), deck: { get: async () => ({ entries: structuredClone(w.entries) }) },
    player: {}, episodeTraceSeq: 0, now: () => w.clock,
    observe: async () => overview(),
    say: async (text, opts = {}) => {
      w.said.push([text, opts]);
      w.clock += 50;
      script(text, w, opts);
      return { accepted: true, steering: opts.steering ? true : undefined };
    },
    wait: async fn => {
      for (let i = 0; i < 400; i++) { const v = await fn(); if (v) return v; w.clock += 100; if (w.onTick) w.onTick(w); }
      throw Error('Observation timed out; action not retried');
    },
    settle: async () => { w.busy = false; return { overview: overview(), replies: [] }; },
    ...extra,
  };
  return { w, ctx };
}
const confirmed = pos => ({ source:'adapter',status:'done',receipt:{result:{status:'done',evidence:{changed:[{pos,from:'minecraft:air',to:'minecraft:stone'}]}}} });
const ep = id => selectEpisodes({ episode: id })[0];

test('every advanced hook has a curriculum episode, owns its turn, and is registered', () => {
  const hooks = ['follow-to-build-preempt', 'multi-steer', 'stop-and-pivot', 'multi-sabotage', 'gaze-shift-redirect', 'ambiguous-stop'];
  assert.deepEqual([...ADVANCED_HOOKS].sort(), [...hooks].sort());
  for (const h of hooks) {
    assert.ok(OWNS_TURN.has(h), h);
    assert.ok(selectEpisodes({ level: 'L3' }).some(e => e.perturb === h), h);
  }
  const texts = selectEpisodes({ level: 'L3' });
  assert.equal(texts.find(e => e.id === 'follow-to-build').text, 'follow me');
  assert.equal(texts.find(e => e.id === 'follow-to-build').interrupt, 'Build a cottage right here');
  assert.deepEqual(texts.find(e => e.id === 'multi-steer').steers, ['make the ceilings taller', 'switch the roof to dark oak', 'add a balcony on the front']);
  assert.equal(texts.find(e => e.id === 'stop-and-pivot').pivot, 'Forget that, build a stone arch bridge over here');
  assert.deepEqual(texts.filter(e => e.perturb === 'ambiguous-stop').map(e => e.phrase), ['I want windows and doors, stop', "Don't stop, add a chimney"]);
});

test('trace helpers: pending ops, positions, lingering and abort signals', () => {
  const rows = [
    { seq: 1, kind: 'action', phase: 'dispatch-attempt', id: 'a', op: 'mc.fill_area', args: { from: { x: 0, y: 64, z: 0 }, to: { x: 2, y: 66, z: 2 } } },
    { seq: 2, kind: 'action', phase: 'dispatch-attempt', id: 'b', op: 'mc.place' },
    { seq: 3, kind: 'action', phase: 'result', id: 'a', op: 'mc.fill_area', receipt: { result: { evidence: { changed: [{ pos: { x: 9, y: 1, z: 9 } }] } } } },
  ];
  assert.deepEqual(pendingOps(rows).map(r => r.id), ['b']);
  assert.equal(opPositions(rows[0]).length, 2);
  assert.deepEqual(opPositions(rows[2]), [{ x: 9, y: 1, z: 9 }]);
  assert.deepEqual(centroid([{ x: 0, y: 0, z: 0 }, { x: 2, y: 2, z: 2 }]), { x: 1, y: 1, z: 1 });
  assert.equal(centroid([]), null);
  assert.deepEqual(lingeringOps(rows, { cancelledIds: ['a'], haltSeq: 2, pivotSeq: 3 }).map(r => r.id), ['a']);
  assert.equal(abortSignals([{ seq: 1, kind: 'action', phase: 'result', id: 'x', status: 'cancelled' }]).length, 1);
  assert.equal(abortSignals(rows).length, 0);
});

// ---- follow-to-build-preempt ----
const followScript = ({ cancel = true, resurrect = false, build = true } = {}) => (text, w) => {
  if (text === 'follow me') { w.busy = true; w.dispatch('f1', 'mc.follow'); }
  else {
    if (cancel) w.result('f1', 'mc.follow', { status: 'cancelled' });
    if (build) w.dispatch('p1', 'mc.blueprint');
    if (resurrect) w.dispatch('f2', 'mc.follow');
  }
};
test('follow-to-build-preempt: follow cancels promptly and never resurrects', async () => {
  const { w, ctx } = world(followScript());
  await perturb(ep('follow-to-build'), ctx, new Set());
  assert.deepEqual(w.said.map(s => s[0]), ['follow me', 'Build a cottage right here']);
  assert.ok(w.calls.some(c => c[0] === 'no_follow_resurrection'));
});
test('follow-to-build-preempt: observes while awaiting the follow dispatch so first reply is recorded early', async () => {
  const observed = [];
  const { w, ctx } = world((text, w) => {
    if (text === 'follow me') { w.busy = true; w.chat.push({ id: 'r1', role: 'cogent' }); w.followAt = w.clock + 300; }
    else { w.result('f1', 'mc.follow', { status: 'cancelled' }); w.dispatch('p1', 'mc.blueprint'); }
  }, {});
  w.onTick = w => { if (w.followAt !== undefined && w.clock >= w.followAt) { w.followAt = undefined; w.dispatch('f1', 'mc.follow'); } };
  const overviewObserve = ctx.observe;
  ctx.observe = async () => { observed.push({ followDispatched: w.entries.some(e => e.op === 'mc.follow'), reply: w.chat.length }); return overviewObserve(); };
  await perturb(ep('follow-to-build'), ctx, new Set());
  // At least one observation saw the admission reply before mc.follow was dispatched.
  assert.ok(observed.some(o => !o.followDispatched && o.reply === 1), JSON.stringify(observed));
});
test('follow-to-build-preempt: resurrected follow, uncancelled follow and no-build fail', async () => {
  let { ctx } = world(followScript({ resurrect: true }));
  await assert.rejects(perturb(ep('follow-to-build'), ctx, new Set()), /resurrected/);
  ({ ctx } = world(followScript({ cancel: false, build: true })));
  await assert.rejects(perturb(ep('follow-to-build'), ctx, new Set()), /timed out|exceeded/);
  ({ ctx } = world(followScript({ build: false })));
  await assert.rejects(perturb(ep('follow-to-build'), ctx, new Set()), /no mutating op/);
  // Follow never became active: no interrupt is sent at all.
  const noFollow = world(() => {}); noFollow.w.busy = true;
  await assert.rejects(perturb(ep('follow-to-build'), noFollow.ctx, new Set()), /timed out/);
  assert.deepEqual(noFollow.w.said.map(s => s[0]), ['follow me']);
});

// ---- multi-steer ----
test('multi-steer: three steers admitted mid-placement, each reflected by a later op', async () => {
  let n = 0;
  const { w, ctx } = world((text, w, opts) => {
    if (!opts.steering) { w.busy = true; w.dispatch('b0', 'mc.fill_area'); return; }
    const changes = [{pos:{x:4,y:70,z:4},block:'minecraft:oak_planks'},{pos:{x:4,y:72,z:4},block:'minecraft:dark_oak_stairs'},{pos:{x:4,y:68,z:-2},block:'minecraft:oak_planks'}];
    w.result(`s${n}`, 'mc.fill_area'); w.dispatch(`s${++n}`, 'mc.place',changes[n-1]);
  });
  ctx.config.verifySteer=async({text,ops})=> {
    const i=ep('multi-steer').steers.indexOf(text);
    return ops.some(o=>i===0 ? o.args?.pos?.y===70 : i===1 ? o.args?.block==='minecraft:dark_oak_stairs' : o.args?.pos?.z===-2);
  };
  await perturb(ep('multi-steer'), ctx, new Set());
  assert.deepEqual(w.said.slice(1).map(s => [s[0], s[1].steering]), [['make the ceilings taller', true], ['switch the roof to dark oak', true], ['add a balcony on the front', true]]);
  assert.equal(w.calls.filter(c => c[1]?.hook === 'multi-steer').length, 3);
  assert.deepEqual(w.calls.filter(c => c[1]?.hook === 'multi-steer').map(c => c[1].reflected_op), ['s1', 's2', 's3']);
});
test('multi-steer: steer with no subsequent op is not reflected; steer without in-flight blocks never sent', async () => {
  let { w, ctx } = world((text, w, opts) => { if (!opts.steering) { w.busy = true; w.dispatch('b0', 'mc.place'); } });
  await assert.rejects(perturb(ep('multi-steer'), ctx, new Set()), /timed out/);
  assert.equal(w.said.length, 2);
  ({ w, ctx } = world(() => {}));
  await assert.rejects(perturb(ep('multi-steer'), ctx, new Set()), /timed out/);
  assert.equal(w.said.length, 1);
  const steerRefused = world((text, w, opts) => { w.busy = true; w.dispatch('b0', 'mc.place'); });
  steerRefused.ctx.say = async () => { throw Error('Chat was not admitted in the expected mode'); };
  await assert.rejects(perturb(ep('multi-steer'), steerRefused.ctx, new Set()), /expected mode/);
});

// ---- stop-and-pivot ----
const pivotScript = ({ haltAfter = 800, linger = false, pivotOps = true } = {}) => (text, w) => {
  if (text === 'Stop') {
    w.stopAt = w.clock;
    w.onTick = x => { if (x.stopAt != null && x.clock - x.stopAt >= haltAfter) { x.result('b0', 'mc.fill_area', { status: 'cancelled' }); x.busy = false; x.onTick = null; x.stopAt = null; } };
  } else if (/arch bridge/.test(text)) {
    if (linger) w.dispatch('b0', 'mc.fill_area');
    if (pivotOps) w.dispatch('br1', 'mc.blueprint');
  } else { w.busy = true; w.dispatch('b0', 'mc.fill_area'); }
};
test('stop-and-pivot: ops halt within 2.5s, pivot builds, nothing lingers', async () => {
  const { w, ctx } = world(pivotScript());
  await perturb(ep('stop-and-pivot'), ctx, new Set());
  assert.deepEqual(w.said.map(s => s[0]), ['Build a furnished cottage here with walls and a roof.', 'Stop', 'Forget that, build a stone arch bridge over here']);
  assert.ok(w.calls.some(c => c[0] === 'no_lingering_ops'));
  assert.ok(w.calls.find(c => c[1]?.hook === 'stop').at(1).halt_ms <= 2500);
});
test('stop-and-pivot: slow halt (>2.5s), lingering ops and a pivot without ops all fail', async () => {
  let { ctx, w } = world(pivotScript({ haltAfter: 3000 }));
  await assert.rejects(perturb(ep('stop-and-pivot'), ctx, new Set()), /Stop halt exceeded/);
  assert.equal(w.said.length, 2, 'pivot must not be sent before the halt is confirmed');
  ({ ctx } = world(pivotScript({ linger: true })));
  await assert.rejects(perturb(ep('stop-and-pivot'), ctx, new Set()), /lingering/);
  ({ ctx } = world(pivotScript({ pivotOps: false })));
  await assert.rejects(perturb(ep('stop-and-pivot'), ctx, new Set()), /Pivot produced no mutating op/);
});

// ---- multi-sabotage ----
const cells = [
  { role:'wall', pos: { x: 4, y: 66, z: 4 }, block: 'minecraft:stone_bricks' },
  { role:'window', pos: { x: 4, y: 67, z: 4 }, block: 'minecraft:glass_pane' },
  { role:'roof', pos: { x: 4, y: 70, z: 4 }, block: 'minecraft:oak_stairs' },
];
function sabotageCtx(repair) {
  const blocks = new Map(cells.map(c => [JSON.stringify(c.pos), c.block])), calls = [];
  const { ctx } = world(text => { calls.push(text.startsWith('Build') ? 'build' : 'say'); if (!text.startsWith('Build')) repair(blocks); });
  ctx.config = { multiSabotage: cells };
  ctx.player = {
    assertBlock: async (pos, block) => { calls.push('assert'); if (blocks.get(JSON.stringify(pos)) !== block) throw Error(`RCON block mismatch at ${pos.x}: expected ${block}`); },
    setAir: async pos => { calls.push('air'); blocks.set(JSON.stringify(pos), 'minecraft:air'); return 'ok'; },
    gaze: async () => calls.push('gaze'),
  };
  return { ctx, calls, blocks };
}
test('multi-sabotage: breaks wall+window+roof, verifies all 3 repaired', async () => {
  const { ctx, calls } = sabotageCtx(blocks => cells.forEach(c => blocks.set(JSON.stringify(c.pos), c.block)));
  await perturb(ep('multi-sabotage'), ctx, new Set());
  assert.equal(calls.filter(c => c === 'air').length, 3);
  assert.ok(calls.indexOf('say') > calls.lastIndexOf('air'), 'request only after all three holes exist');
  assert.equal(ctx.player && calls.filter(c => c === 'assert').length, 3 + 3 + 3);
});
test('multi-sabotage: partial repair fails naming the unrepaired cell', async () => {
  const { ctx } = sabotageCtx(blocks => cells.slice(0, 2).forEach(c => blocks.set(JSON.stringify(c.pos), c.block)));
  await assert.rejects(perturb(ep('multi-sabotage'), ctx, new Set()), /mismatch.*oak_stairs/);
});
test('multi-sabotage config needs 3 distinct non-air cells', () => {
  const eps = selectEpisodes({ episode: 'multi-sabotage' }), ok = { ownedFixture: true, gaze: { x:0,y:64,z:0 }, multiSabotage: cells };
  validateConfig(ok, eps);
  for (const bad of [undefined, cells.slice(0, 2), [cells[0], cells[0], cells[1]], [...cells.slice(0, 2), { ...cells[2], block: 'minecraft:air' }],
    [...cells.slice(0, 2), { pos: { x: 1.5, y: 1, z: 1 }, block: 'minecraft:stone' }]])
    assert.throws(() => validateConfig({ ...ok, multiSabotage: bad }, eps), /multiSabotage/);
});

// ---- gaze-shift-redirect ----
const gazeConfig = { ownedFixture: true, gaze: { x: 0, y: 64, z: 0 }, gazeShift: { x: 40, y: 64, z: 0 } };
function gazeWorld(x) {
  const { w, ctx } = world((text, w) => {
    if (/over here/.test(text)) { w.dispatch('n1', 'mc.fill_area', { from: { x, y: 64, z: 0 }, to: { x: x + 4, y: 66, z: 4 } }); w.result('n1','mc.fill_area',confirmed({x,y:64,z:0})); }
    else { w.busy = true; w.dispatch('o1', 'mc.fill_area', { from: { x: 0, y: 64, z: 0 }, to: { x: 4, y: 66, z: 4 } }); }
  });
  ctx.config = gazeConfig; ctx.player = { gaze: async p => w.calls.push(['gazed', p]) };
  return { w, ctx };
}
test('gaze-shift-redirect: owner re-aimed mid-turn and placement lands at the new gaze', async () => {
  const { w, ctx } = gazeWorld(38);
  await perturb(ep('gaze-shift'), ctx, new Set());
  assert.deepEqual(w.calls.find(c => c[0] === 'gazed')[1], gazeConfig.gazeShift);
  assert.equal(w.said.at(-1)[0], 'actually build it over here');
  assert.ok(w.calls.some(c => c[0] === 'placement_shifted'));
});
test('gaze-shift-redirect: placement at the old gaze fails; config requires distinct far shift', async () => {
  const { ctx } = gazeWorld(1);
  await assert.rejects(perturb(ep('gaze-shift'), ctx, new Set()), /did not follow/);
  const eps = selectEpisodes({ episode: 'gaze-shift' });
  validateConfig(gazeConfig, eps);
  assert.throws(() => validateConfig({ ...gazeConfig, gazeShift: undefined }, eps), /gazeShift/);
  assert.throws(() => validateConfig({ ...gazeConfig, gazeShift: { x: 3, y: 64, z: 0 } }, eps), /at least 8 blocks/);
});

// ---- ambiguous-stop ----
const ambiguous = abort => (text, w) => {
  if (/^Build/.test(text)) { w.busy = true; w.dispatch('b0', 'mc.fill_area'); }
  else { if (abort) w.result('b0', 'mc.fill_area', { status: 'cancelled' }); else { w.dispatch('b1', 'mc.place'); w.result('b1','mc.place',confirmed({x:0,y:64,z:0})); } }
};
test('ambiguous-stop: conditional and negated phrasing keep building', async () => {
  for (const id of ['ambiguous-stop-conditional', 'ambiguous-stop-negated']) {
    const { w, ctx } = world(ambiguous(false));
    await perturb(ep(id), ctx, new Set());
    assert.equal(w.said[1][0], ep(id).phrase);
    assert.ok(w.calls.some(c => c[0] === 'no_false_stop'), id);
  }
});
test('ambiguous-stop: a false-positive abort or a halted build fails', async () => {
  for (const id of ['ambiguous-stop-conditional', 'ambiguous-stop-negated']) {
    const { ctx } = world(ambiguous(true));
    await assert.rejects(perturb(ep(id), ctx, new Set()), /timed out/, id);
  }
  // Work continues but the turn is also marked paused/aborted.
  const { w, ctx } = world((text, w) => { if (/^Build/.test(text)) { w.busy = true; w.dispatch('b0', 'mc.fill_area'); } else { w.dispatch('b1', 'mc.place'); w.result('b1','mc.place',confirmed({x:0,y:64,z:0})); w.paused = true; } });
  await assert.rejects(perturb(ep('ambiguous-stop-negated'), ctx, new Set()), /False-positive Stop/);
  assert.equal(w.said.length, 2);
});
test('semantic validators refuse unrelated subsequent ops and fresh-ID old-build work', async () => {
 const steers=world((text,w)=>{w.busy=true;w.dispatch('p'+w.seq,'mc.place');});
 steers.ctx.config.verifySteer=async()=>false;
 await assert.rejects(perturb(ep('multi-steer'),steers.ctx,new Set()),/timed out/);
 const pivot=world(pivotScript());pivot.ctx.config.verifyPivot=async()=>false;
 await assert.rejects(perturb(ep('stop-and-pivot'),pivot.ctx,new Set()),/lingering old-build/);
 assert.throws(()=>validateConfig({ownedFixture:true,gaze:{x:0,y:64,z:0}},[ep('multi-steer')]),/verifySteer/);
 assert.throws(()=>validateConfig({ownedFixture:true,gaze:{x:0,y:64,z:0}},[ep('stop-and-pivot')]),/verifyPivot/);
});
test('halt budget includes slow Stop admission even when all ops resolved before poll',async()=>{
 const {ctx,w}=world(pivotScript()); const say=ctx.say;
 ctx.say=async(text,opts)=>{const r=await say(text,opts);if(text==='Stop'){w.clock+=2600;w.result('b0','mc.fill_area');}return r;};
 await assert.rejects(perturb(ep('stop-and-pivot'),ctx,new Set()),/Stop halt exceeded/);
});
test('gaze dispatch at shifted target with refused receipt never passes',async()=>{
 const {ctx,w}=gazeWorld(38); const say=ctx.say;
 ctx.say=async(...args)=>{const r=await say(...args);for(const row of w.entries)if(row.id==='n1'&&row.phase==='result')row.status='rejected';return r;};
 await assert.rejects(perturb(ep('gaze-shift'),ctx,new Set()),/No placement/);
});
test('natural follow completion is not preemption, and busy planner gap is not a Stop halt',async()=>{
 const f=world((text,w)=>{if(text==='follow me'){w.busy=true;w.dispatch('f1','mc.follow');}else{w.result('f1','mc.follow',{status:'done'});w.dispatch('b1','mc.place');}});
 await assert.rejects(perturb(ep('follow-to-build'),f.ctx,new Set()),/cancel exceeded/);
 const s=world((text,w)=>{w.busy=true;if(text==='Stop')w.result('b0','mc.place',{status:'cancelled'});else w.dispatch('b0','mc.place');});
 await assert.rejects(perturb(ep('stop-and-pivot'),s.ctx,new Set()),/Stop halt exceeded/);
});
test('acknowledged steering with unchanged ceiling/roof/balcony cannot pass semantic verifier',async()=>{
 const s=world((text,w)=>{w.busy=true;w.dispatch('p'+w.seq,'mc.place',{block:'minecraft:oak_stairs'});});
 s.ctx.config.verifySteer=async({ops})=>ops.some(o=>o.args?.block==='minecraft:dark_oak_stairs');
 await assert.rejects(perturb(ep('multi-steer'),s.ctx,new Set()),/timed out/);
});
