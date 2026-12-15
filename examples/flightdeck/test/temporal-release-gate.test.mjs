// Offline Minecraft event-to-memory-to-Flightdeck release gate (not physical Paper proof).
import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {NativeOwner} from '../native-owner.mjs';
import {BuildRegistry} from '../build-registry.mjs';
import {Sidecar} from '../sidecar.mjs';
import {nativeSidecarHTML} from '../ui.mjs';
import {harness, fixture, walk, wait} from './ui-harness.mjs';

function session(t) {
  const directory = mkdtempSync(join(tmpdir(), 'temporal-release-'));
  let now = 1_800_000_000_000;
  const registry = new BuildRegistry({file:join(directory, 'world.json'), now:() => now});
  // Exercise production owner wiring, including L0 rollup -> exact-coordinate registry hook.
  const owner = new NativeOwner({owner:'p_owner', directory, env:{}, registry, emit:() => {}});
  const timeline = owner.timeline;
  timeline.now = () => now;
  t.after(async () => { await timeline.close(); rmSync(directory, {recursive:true, force:true}); });
  const frame = (x, gaze) => ({pos:{x:0,y:64,z:0}, near:[],
    owner:{player:'p_owner', online:true, pos:{x,y:64,z:3}, snapshot:{looking_at:gaze}}});
  timeline.observeState('h_a', frame(0));
  const builds = [];
  for (let i = 0; i < 24; i++) {
    now += 31_000;
    const args = {x:-320+i*7,y:70,z:900,x2:-318+i*7,y2:71,z2:902,block:'minecraft:oak_planks'};
    const receipt = {source:'adapter',result:{status:'done',evidence:{completed:1,
      changed:[{pos:{x:args.x,y:args.y,z:args.z},from:'minecraft:air',to:args.block}]}}};
    timeline.observeAction('action.start', {id:'build-'+i,op:'mc.fill_area',args});
    timeline.observeAction('action.result', {id:'build-'+i,op:'mc.fill_area',args,receipt});
    registry.observe({op:'mc.fill_area',args,receipt,body:'h_a',turn:'build-'+i});
    builds.push(structuredClone(registry.builds.at(-1)));
    timeline.observeChat('owner', 'Steer the roof east, step '+i);
    const gaze = {x:args.x,y:args.y,z:args.z,block:args.block};
    now += 3000;
    timeline.observeState('h_a', frame((i+1)*4, gaze));
    now += 2500;
    timeline.observeState('h_a', frame((i+1)*4, gaze));
    timeline.observeChat('self', 'The wall is ready, step '+i);
    timeline.observeAction('action.result', {id:'error-'+i,op:'mc.goto',args:{x:999,y:64,z:i},
      receipt:{source:'adapter',result:{status:'rejected',code:'no_path'}}});
    assert.ok(timeline.entries.length <= 20);
    assert.ok(timeline.temporal.l0.length <= 20);
  }
  // Keep builds within the registry's independent 24-structure retention policy.
  for (let i = 0; i < 6; i++) timeline.observeChat('owner', 'Final steering note '+i);
  return {timeline, registry, builds, directory};
}

const summaries = timeline => [...timeline.temporal.summary_archive.values(), ...timeline.temporal.l2, ...timeline.temporal.l1]
  .filter((node, i, all) => all.findIndex(other => other.id === node.id) === i);

test('150 mixed Minecraft events form bounded tiers, preserve exact archives and World & Builds', async t => {
  const {timeline, registry, builds, directory} = session(t);
  await timeline.settled();
  assert.equal(timeline.temporal.totalEvents, 150);
  assert.equal(timeline.raw.size, 150);
  assert.deepEqual([...new Set([...timeline.raw.values()].map(row => row.category))].sort(), ['action','chat','gaze','move']);
  assert.ok(timeline.temporal.l1.length > 0);
  assert.ok(timeline.temporal.l2.length > 0);
  const expected = structuredClone([...timeline.raw.values()]);
  for (const summary of summaries(timeline)) {
    const exact = expected.filter(row => timeline.temporal.eventsFor(summary.id).some(event => event.text.startsWith('#'+row.id+' ')));
    assert.equal(exact.length, summary.event_count);
    assert.deepEqual(timeline.drillDown(summary.id), exact, summary.id);
  }
  const archived = [...timeline.temporal.l2, ...timeline.temporal.l1].flatMap(node => timeline.drillDown(node.id));
  assert.deepEqual([...archived, ...timeline.entries], expected, 'every event exactly once, in order');
  assert.deepEqual(registry.builds, builds, 'compression never rewrites exact build bounds/materials');
  assert.ok(registry.landmarks.some(row => row.center.x === -320 && row.center.y === 70 && row.center.z === 900));
  registry.save();
  const reopened = new BuildRegistry({file:join(directory, 'world.json')});
  assert.deepEqual(reopened.builds, builds);
  assert.deepEqual(reopened.landmarks, registry.landmarks);

  const prefix = timeline.temporal.render().prefix;
  const frozen = summaries(timeline).map(node => [node.id, JSON.stringify(node)]);
  for (let i = 0; i < 10; i++) timeline.observeChat('owner', 'new hot event '+i);
  await timeline.settled();
  assert.ok(timeline.context().startsWith(prefix), 'entire existing L2/L1 byte prefix survives 10 new events');
  for (const [id, bytes] of frozen) assert.equal(JSON.stringify(timeline.temporal.summary(id)), bytes, id);
  assert.deepEqual(registry.builds, builds);
  // Token estimate uses repository convention ceil(chars/4); the raw archive is never injected.
  for (let i = 160; i < 1600; i++) timeline.observeChat('owner', 'later event '+i);
  assert.ok(timeline.entries.length <= 20);
  assert.ok(timeline.temporal.l1.length <= 8);
  assert.ok(timeline.temporal.l2.length <= 8);
  assert.ok(Math.ceil(timeline.context().length/4) < 4500, 'bounded prompt despite >10x session growth');
});

test('mixed session reaches Flightdeck tiers and lazy child expansion through Sidecar transport', async t => {
  const {timeline} = session(t);
  const sidecar = new Sidecar();
  t.after(() => sidecar.close());
  sidecar.memoryContext = {timeline};
  sidecar.emit('memory.timeline', {body:'owner', ...timeline.snapshot()});
  for (const page of [undefined, nativeSidecarHTML]) {
    const calls = [];
    const h = harness({page, boot:{...fixture(), ...sidecar.snapshot()}, fetcher:async ({path}) => {
      calls.push(path);
      const id = new URL(path, 'http://localhost').searchParams.get('id');
      return {ok:true,text:async () => JSON.stringify(timeline.children(id))};
    }});
    await h.$('memory-toggle').fire('click');
    const panel = h.$('memory-timeline');
    assert.match(panel.textContent, /Now \(L0\).*Earlier \(L1 episodes\).*Sessions \(L2 digests\)/s);
    assert.doesNotMatch(panel.textContent, /\[object Object\]|\{"/);
    for (const tier of panel.children) {
      assert.equal(tier.tagName, 'DETAILS');
      assert.equal(tier.firstChild.tagName, 'SUMMARY', 'native click-to-collapse control');
    }
    assert.equal(panel.children[0].open, true, 'Now is visible by default');
    assert.equal(panel.children[2].open, false, 'Sessions starts collapsed');
    panel.children[0].open = false; await panel.children[0].fire('toggle');
    panel.children[2].open = true; await panel.children[2].fire('toggle');
    h.event('memory.timeline', {body:'owner', ...timeline.snapshot()});
    assert.equal(panel.children[0].open, false, 'Now stays collapsed after SSE');
    assert.equal(panel.children[2].open, true, 'Sessions stays open after SSE');
    const chapter = walk(panel).find(node => node.dataset.timelineId === timeline.temporal.l2[0].id);
    assert.equal(chapter.open, false);
    assert.equal(chapter.children[1].children.length, 0);
    chapter.open = true; await chapter.fire('toggle'); await wait();
    const episodeId = timeline.temporal.l2[0].children[0];
    const episode = walk(chapter).find(node => node.dataset.timelineId === episodeId);
    assert.ok(episode);
    episode.open = true; await episode.fire('toggle'); await wait();
    for (const row of timeline.drillDown(episodeId)) assert.ok(episode.children[1].textContent.includes(row.text));
    assert.equal(calls.filter(path => path.startsWith('/api/timeline')).length, 2);
  }
});
