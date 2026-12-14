import test from 'node:test';
import assert from 'node:assert/strict';
import {harness as baseHarness,fixture,response,wait,walk,now,setNow} from './ui-harness.mjs';
const harness = options => baseHarness({storage:new Map([['flightdeck.build','true']]),...options});

const spatialFixture = () => {
  const boot = fixture();
  boot.status.steering_scope = 'selection-1';
  boot.bodies = [{body:'h_a',name:'Oak',verb:'Building'},{body:'h_b',name:'Pip',pos:{x:6,y:64,z:2}},
    {body:'h_c',name:'Dot',pos:{x:-5,y:64,z:3}}];
  boot.state = {body:'h_a',data:{pos:{x:0,y:64,z:0},owner:{player:'David',online:true,stop_epoch:'e1',
    pos:{x:3,y:64,z:4},snapshot:{looking_at:{x:40,y:64,z:0,block:'minecraft:stone'}}}}};
  return boot;
};
const roof = {id:'roof',name:'Spruce Roof'};
const roofDelta = {body:'h_a',job_id:'job',base_revision:0,revision:1,reset:true,total:3,done:0,counts:{refused:2},parts:[roof],
  materials:[{block:'minecraft:stone',rgb:[1,2,3],placed:0,observed:0,total:3}],
  upserts:[{x:0,y:64,z:0,block:'minecraft:stone',state:'refused',code:'out_of_reach',part:'roof'},
    {x:2,y:64,z:0,block:'minecraft:stone',state:'refused',code:'out_of_reach',part:'roof'},
    {x:1,y:64,z:1,block:'minecraft:stone',state:'planned',part:'roof'}]};
const ghost = {body:'h_a',preview_id:'pv1',digest:'ab'.repeat(32),state:'draft',count:3,owner_stop_epoch:'e1',
  bbox:{min:{x:0,y:64,z:0},max:{x:2,y:64,z:1}},expires_at:now + 60_000};

test('ghost bar shows the in-game confirm instruction and draft Clear binds to the exact current tuple',async () => {
  const h = harness({boot:spatialFixture()});
  h.event('voxel.delta',roofDelta);
  assert.equal(h.$('preview-bar').hidden,true);
  h.event('spatial.update',{body:'h_a',preview:ghost,claim:null,floor_y:null});
  assert.equal(h.$('preview-bar').hidden,false);
  assert.match(h.$('preview-text').textContent,/pv1.*abababababab.*3 cells/);
  assert.equal(h.$('preview-approve'),undefined);
  assert.match(h.$('preview-text').textContent,/confirm in Minecraft: \/helper preview pv1 confirm/);
  assert.equal(h.calls.some(call=>call.path==='/api/preview'),false);
  await h.$('preview-clear').fire('click');
  assert.deepEqual(h.calls.at(-1),{path:'/api/preview',method:'POST',
    body:{decision:'clear',body:'h_a',preview_id:'pv1',digest:ghost.digest,owner_stop_epoch:'e1'}});
  h.event('spatial.update',{body:'h_a',preview:{...ghost,state:'confirmed'}});
  assert.equal(h.$('preview-clear').disabled,true);
  // A rotated owner stop_epoch disables both buttons without a server round trip.
  const before = h.calls.length;
  h.event('state.update',{state:{body:'h_a',data:{owner:{player:'David',online:true,stop_epoch:'e2'}}}});
  assert.equal(h.$('preview-clear').disabled,true);
  assert.match(h.$('preview-text').textContent,/stale/);
  await h.$('preview-clear').fire('click');
  assert.equal(h.calls.filter(call => call.path === '/api/preview').length,1);
  assert.equal(h.calls.length,before);
  h.event('spatial.update',{body:'h_a',preview:null,claim:null,floor_y:null});
  assert.equal(h.$('preview-bar').hidden,true);
});

test('part chips and refused cells pre-bind structured steer context and bounded retry',async () => {
  const h = harness({boot:spatialFixture()});
  h.event('voxel.delta',roofDelta);
  assert.equal(h.$('part-actions').hidden,true);
  await h.$('build-parts').children[1].fire('click');
  assert.equal(h.$('part-actions').hidden,false);
  assert.match(h.$('part-target').textContent,/Spruce Roof · 0,64,0\.\.2,64,1/);
  await h.$('steer-part').fire('click');
  assert.equal(h.$('steer-context').hidden,false);
  assert.match(h.$('steer-pill').textContent,/Spruce Roof · 0,64,0\.\.2,64,1/);
  h.$('chat-input').value = 'make it spruce';
  await h.$('chat-form').fire('submit');
  assert.equal(h.calls.at(-1).path,'/api/chat');
  assert.deepEqual(h.calls.at(-1).body,{text:'make it spruce',steer:{
    body:'h_a',scope:'selection-1',revision:1,job_id:'job',mode:'steer',part_id:'roof',cells:[]}});
  assert.equal(h.$('steer-context').hidden,true);
  // Clicking a refused cell narrows the bbox to the refused cluster and offers a bounded retry.
  await h.$('build-parts').children[0].fire('click');
  await h.$('build-floor').fire('click',{clientX:1,clientY:1});
  await h.$('build-parts').children[1].fire('click');
  assert.equal(h.$('retry-stance').hidden,true);
});

test('retry from stance only appears for all-out_of_reach refusal clusters', async () => {
  const h = harness({boot:spatialFixture()});
  h.event('voxel.delta',roofDelta);
  // Select a refused voxel through the floorplan hit-test; the projection is deterministic so scan the canvas.
  const canvas = h.$('build-floor');
  let found = false;
  for (let x = 0; x < 640 && !found; x += 8) for (let y = 0; y < 300 && !found; y += 8) {
    await canvas.fire('click',{clientX:x,clientY:y});
    if (!h.$('part-actions').hidden && /refused/.test(h.$('part-target').textContent)) found = true;
  }
  assert.equal(found,true);
  assert.equal(h.$('retry-stance').hidden,false);
  await h.$('retry-stance').fire('click');
  const sent = h.calls.at(-1);
  assert.equal(sent.path,'/api/chat');
  assert.equal(sent.body.steer.mode,'retry');
  assert.equal(sent.body.steer.cells.length,1);
  assert.deepEqual(sent.body.steer.cells,[sent.body.steer.seed]);
  await h.$('steer-part').fire('click');
  h.event('state.update',{status:{body:'h_b',steering_scope:'selection-2'}});
  h.$('chat-input').value = 'revise this';
  const before = h.calls.filter(call=>call.path==='/api/chat').length;
  await h.$('chat-form').fire('submit');
  assert.equal(h.calls.filter(call=>call.path==='/api/chat').length,before);
  assert.match(h.$('chat-notice').textContent,/target changed/);
});

test('floorplan draws every roster helper reach circle plus claim and floor_y, and flags out-of-claim gaze',async () => {
  const feed = {total:{estimate:{count:1}},layers:[{id:'L3',title:'Gaze',command_id:'c',owner_snapshot:{looking_at:{x:40,y:64,z:1,block:'minecraft:stone'}}}]};
  const h = harness({boot:spatialFixture(),fetcher:request => request.path.includes('slow-loop') ? response(feed) : undefined});
  await wait();
  h.$('build-floor').canvasCalls.length = 0;
  h.event('voxel.delta',roofDelta);
  const labels = () => h.$('build-floor').canvasCalls.filter(call => call[0] === 'fillText').map(call => call[1]);
  const circles = () => h.$('build-floor').canvasCalls.filter(call => call[0] === 'arc' && call[3] > 4);
  assert.deepEqual(labels().filter(text => /4\.0 m/.test(text)).sort(),['Dot · 4.0 m','Oak · 4.0 m','Pip · 4.0 m']);
  assert.equal(circles().length >= 3,true);
  assert.equal(labels().some(text => /^claim/.test(text)),false);
  assert.equal(labels().some(text => /^floor_y/.test(text)),false);
  h.event('spatial.update',{body:'h_a',preview:null,claim:{min:{x:-8,y:60,z:-8},max:{x:12,y:90,z:12}},floor_y:64,floor_bounds:{min:{x:0,y:64,z:0},max:{x:2,y:65,z:1}}});
  assert.equal(labels().some(text => /^claim -8,-8\.\.12,12/.test(text)),true);
  assert.equal(labels().some(text => /^floor_y 64 · datum layer/.test(text)),true);
  assert.equal(h.$('build-floor').canvasCalls.some(call => call[0] === 'strokeRect'),true);
  // looking_at x=40 is outside the claim: amber badge on the Gaze Anchor chip and rack summary.
  assert.match(h.$('slow-toggle').title,/outside claim/);
  await h.$('slow-toggle').fire('click');
  assert.equal(walk(h.$('grounding')).some(node => node.dataset.badge === 'gaze-claim'),true);
  h.event('spatial.update',{body:'h_a',preview:null,claim:{min:{x:30,y:60,z:-8},max:{x:50,y:90,z:12}},floor_y:null});
  assert.doesNotMatch(h.$('slow-toggle').title,/outside claim/);
  assert.equal(walk(h.$('grounding')).some(node => node.dataset.badge === 'gaze-claim'),false);
});

test('a centered helper and all four claim edges fit on the floorplan', () => {
  const boot = spatialFixture();
  boot.bodies = boot.bodies.slice(0,1);
  boot.state.data.pos = {x:16,y:64,z:16};
  boot.state.data.owner.snapshot = null;
  const h = harness({boot});
  h.event('voxel.delta',roofDelta);
  const canvas = h.$('build-floor');
  canvas.canvasCalls.length = 0;
  h.event('spatial.update',{body:'h_a',claim:{min:{x:0,y:60,z:0},max:{x:31,y:90,z:31}}});
  const [,x,y,w,height] = canvas.canvasCalls.find(call => call[0] === 'strokeRect');
  assert.ok(w > 0 && height > 0);
  assert.ok(x > 0 && y > 0 && x + w < canvas.width && y + height < canvas.height);
  assert.ok(canvas.canvasCalls.some(call => call[0] === 'arc' && call[3] > 4));
});

test('isometric floor datum projects at its actual elevation while the 2D footprint stays fixed', () => {
  const h = harness({boot:spatialFixture()});
  h.event('voxel.delta',roofDelta);
  const iso = h.$('build-iso'), floor = h.$('build-floor');
  const bounds = {min:{x:0,y:64,z:0},max:{x:0,y:65,z:0}};
  const draw = y => {
    iso.canvasCalls.length = floor.canvasCalls.length = 0;
    h.event('spatial.update',{body:'h_a',floor_y:y,floor_bounds:bounds});
    const calls = iso.canvasCalls;
    const datumEnd = calls.findIndex(call => call[0] === 'setLineDash' && call[1].join() === '2,2');
    assert.ok(datumEnd > 0);
    const datum = calls.slice(0,datumEnd).filter(call => ['moveTo','lineTo'].includes(call[0]));
    assert.equal(datum.length,4);
    for (const [,x,y] of datum) assert.ok(x > 0 && x < iso.width && y > 0 && y < iso.height);
    // Helper markers now follow the voxel faces; exclude their triangles.
    const markerStart = calls.findIndex(call => call[0] === 'fillText');
    const firstMarker = calls.findLastIndex((call,i) => i < markerStart && call[0] === 'beginPath');
    const roofEnd = calls.findLastIndex((call,i) => i < firstMarker && call[0] === 'fill');
    const roofStart = calls.findLastIndex((call,i) => i < roofEnd && call[0] === 'beginPath');
    const roof = calls.slice(roofStart,roofEnd).filter(call => ['moveTo','lineTo'].includes(call[0]));
    const meanY = points => points.reduce((sum,point) => sum + point[2],0) / points.length;
    return {gap:meanY(datum)-meanY(roof), footprint:floor.canvasCalls.find(call => call[0] === 'strokeRect')};
  };
  const surface = draw(64), lower = draw(56);
  assert.ok(lower.gap > surface.gap + 10);
  assert.ok(surface.footprint);
  assert.deepEqual(lower.footprint,surface.footprint);
});