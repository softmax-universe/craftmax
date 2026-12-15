// Scenario registry. Each scenario boots a fresh isolated stack (see ../smoke-coglet/stack.mjs).
// S0/S1/S2/S8 run today; S3..S7 are declared with their exact assertions in docs/skills/craftmax-dogfood/SKILL.md
// and tracked as follow-up cards (they need the live Fabric world for gaze/dig/stop timing).
import assert from 'node:assert/strict';
import { sessionRegressions, rememberedBuilds, realGoal } from '../smoke-coglet/regressions.mjs';
import { panelText } from '../smoke-coglet/dom.mjs';
import { bootInvariants, noErrorSignals, naturalReplies, questionnaire } from '../smoke-coglet/invariants.mjs';
import { openDeck, uiHygiene, thoughtReplyFilter, settingsPanel } from '../smoke-coglet/dom.mjs';
import { until, sleep } from '../smoke-coglet/stack.mjs';

const opsOf = o => (o.recent_events ?? []).filter(e => e.type === 'action.result' || e.op);
const receipts = (stack, ops) => stack.world.ops.filter(x => ops.includes(x.op));

export const scenarios = {
  's0-boot': { title: 'Fresh boot invariants', async run(stack, ctx) {
    await until(async () => { const o = await stack.overview(); return o.status.connected && o.status.play_profile && o.coglets.length >= 13; }, 'boot', 120000);
    await sleep(1500);
    const o = await stack.overview();
    bootInvariants(o);
    assert.ok(o.status.models?.choices?.length >= 2, 'real model catalog');
    ctx.settings = await settingsPanel(ctx.deck.page);
    await ctx.deck.page.keyboard.press('Escape');
    noErrorSignals(o, await stack.get('/api/trace'));
  } },

  's1-follow': { title: 'come here -> follow me -> waypoints', async run(stack, ctx) {
    stack.world.helper = { x: 60, y: 66, z: 60 };
    stack.world.pushState();
    await until(async () => (await stack.overview()).state?.data?.pos?.x === 60, 'state sync');
    const come = await stack.say('come here');
    assert.equal(come.overview.status.busy, false, 'busy === false after come');
    naturalReplies(come.replies, { max: 2 });
    assert.ok(stack.world.distance() <= 4, `Pip within reach (${stack.world.distance().toFixed(1)})`);
    // Continuous following deliberately keeps its goal active until interrupted.
    // Wait for the real follow effect and its acknowledgement, not an idle goal.
    const beforeFollow = (await stack.overview()).chat.length;
    const follow = await stack.post('/api/chat', { text: 'follow me' });
    assert.equal(follow.status, 200);
    await until(async () => stack.world.following && (await stack.overview()).chat.slice(beforeFollow)
      .some(m => m.role === 'cogent' && m.message_id === follow.data.id), 'continuous follow acknowledgement');
    naturalReplies((await stack.overview()).chat.slice(beforeFollow).filter(m => m.role === 'cogent'), { max: 2 });
    assert.equal(stack.world.following, true, 'follow active');
    const start = { ...stack.world.owner };
    for (const [dx, dz] of [[8, 0], [8, 8], [0, 9]]) {
      stack.world.movePlayer({ x: stack.world.owner.x + dx, y: 64, z: stack.world.owner.z + dz });
      await sleep(600);
      assert.ok(stack.world.distance() <= 4, 'Pip tracks the player');
    }
    assert.ok(Math.hypot(stack.world.owner.x - start.x, stack.world.owner.z - start.z) >= 12, 'player travelled across waypoints');
    await until(async () => { const o = await stack.overview(); return (o.memory?.['memory/timeline']?.owner?.entries ?? []).length > 0; }, 'timeline entries');
    const o = await stack.overview();
    assert.ok(o.recent_events.length > 0, 'bus hops flow');
    noErrorSignals(o);
  } },

  's2-build-house': { title: 'build a house with no questionnaire', async run(stack, ctx) {
    const r = await stack.say('Pip, build a small 5x5 stone brick house with oak floor and no roof', { timeout: 90000 });
    assert.equal(r.overview.status.busy, false);
    naturalReplies(r.replies, { max: 3 });
    for (const x of r.replies) assert.doesNotMatch(x.text, questionnaire, 'no questionnaire: ' + x.text);
    const fills = receipts(stack, ['mc.fill_area', 'mc.place']);
    assert.ok(fills.length >= 5, 'real mc.fill_area/mc.place ops dispatched: ' + fills.length);
    assert.ok(stack.world.count('minecraft:oak_planks') >= 25, 'oak floor placed in world');
    assert.ok(stack.world.count('minecraft:stone_bricks') >= 40, 'walls placed in world');
    // World scan through the adapter itself (mc.query), not only the fake's internals.
    const q = await stack.world.respond({ method: 'mc.query', params: { args: { what: 'nearest_blocks' } } });
    assert.equal(q.status, 'done');
    assert.ok(q.evidence.blocks.some(b => b.block === 'minecraft:stone_bricks'), 'mc.query sees the house');
    assert.equal(stack.world.blocks.has([...stack.world.blocks.keys()].find(k => stack.world.blocks.get(k) === 'minecraft:stone_bricks') + '') , true);
    await until(async () => (await stack.get('/api/build-plan')).parts?.length > 0 || (await stack.get('/api/build-plan')).total > 0, 'build plan', 15000);
    const done = (await stack.overview()).recent_events.filter(e => e.type === 'action.result' && /fill_area|place/.test(e.data?.op ?? '') && e.data?.status === 'done').length;
    assert.ok(done >= 1, 'done receipts in feed');
    noErrorSignals(await stack.overview());
    const goal = (await stack.overview()).native?.slow_loop?.active_goal?.title;
    realGoal(goal, [/5x5/i, /stone brick/i, /oak floor/i, /no roof/i]);
    assert.match(await panelText(ctx.deck.page, 'work'), /5x5.*stone brick.*oak floor.*no roof/i);
    await until(async () => (await stack.overview()).memory?.world?.builds?.length >= 1, 'memory/world build registry');
    const builds = rememberedBuilds(await stack.overview());
    await panelText(ctx.deck.page, 'memory');
    await ctx.deck.page.click('#memory-tab-world');
    const memoryText = await ctx.deck.page.locator('#memory-world').innerText();
    assert.ok(await ctx.deck.page.locator('#memory-world .memory-entry').count() >= builds.length, 'Memory renders compact build entries');
    assert.doesNotMatch(await ctx.deck.page.locator('#memory-toggle').innerText(), /\b0 builds\b/);
    for (const build of builds) if (build.name) assert.ok(memoryText.includes(build.name), 'Memory displays recorded build');
    await stack.say("Yes, that's what I meant.");
    realGoal((await stack.overview()).native?.slow_loop?.active_goal?.title, [/5x5/i, /stone brick/i, /oak floor/i, /no roof/i]);
    assert.match(await panelText(ctx.deck.page, 'work'), /5x5.*stone brick.*oak floor.*no roof/i);
    // Task 3: recall. memory/timeline must have recorded the observed events and the reply must match them.
    await stack.say('come here');
    const recall = await stack.say('what happened recently?');
    naturalReplies(recall.replies, { max: 2 });
    const timeline = recall.overview.memory?.['memory/timeline']?.owner?.entries ?? [];
    assert.ok(timeline.length > 0, 'memory/timeline recorded events');
    assert.match(recall.replies.at(-1).text, /walked|came|here/i, 'recall mentions movement: ' + recall.replies.at(-1).text);
    assert.match(recall.replies.at(-1).text, /built/i, 'recall mentions building: ' + recall.replies.at(-1).text);
    assert.match(recall.replies.at(-1).text, new RegExp(String(stack.world.count('minecraft:stone_bricks'))), 'recall matches the real block count');
    noErrorSignals(recall.overview);
    // Quantified requests must finish every requested structure, not report done after one.
    const beforeStone = stack.world.count('minecraft:stone_bricks');
    const beforeOak = stack.world.count('minecraft:oak_planks');
    stack.world.movePlayer({ x: stack.world.owner.x + 40, y: 64, z: stack.world.owner.z });
    const pair = await stack.say('Build 2 houses with stone brick walls, oak floors and no roofs', { timeout: 90000 });
    assert.equal(pair.overview.status.busy, false);
    realGoal(pair.overview.native?.slow_loop?.active_goal?.title, [/2 houses/i, /stone brick/i, /oak floors/i, /no roofs/i]);
    assert.equal(stack.world.count('minecraft:oak_planks') - beforeOak, 50, 'both 5x5 floors completed');
    assert.equal(stack.world.count('minecraft:stone_bricks') - beforeStone, 96, 'both sets of walls completed');
  } },

  's8-ui-hygiene': { title: 'Flightdeck panels + hygiene gates', async run(stack, ctx) {
    const o = await stack.overview();
    await sessionRegressions(ctx.deck.page);
    const ui = await uiHygiene(ctx.deck.page, { expect: ctx.expectPanels ?? {} });
    await thoughtReplyFilter(ctx.deck.page, o.thoughts?.length > 0);
    assert.deepEqual(ctx.deck.pageErrors, [], 'no page errors');
    noErrorSignals(o);
    console.log(`  S8 field audit: ${ui.audit.snapshots} expanded snapshots, ${ui.audit.chars} chars, 0 forbidden values`);
    return ui;
  } },
};
export const order = ['s0-boot', 's1-follow', 's2-build-house', 's8-ui-hygiene'];
export const deferred = ['s3-multi-build', 's4-modify-structure', 's5-clear-area', 's6-stop-recovery', 's7-memory-recall'];
