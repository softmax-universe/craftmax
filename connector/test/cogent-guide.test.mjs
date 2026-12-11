import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cogentGuides, structureGuide, typedBuildGuide, typedClearGuide, registration } from '../aide2.mjs';

test('structure planning is advertised in hello and the query pull, not routed by intent regex', () => {
  const hello=registration({routes:new Map()});
  assert.ok(hello.guide.includes(structureGuide));
  assert.ok(hello.sensors.find(s=>s.name==='mc_query').description.includes(structureGuide));
  for(const phrase of ['remove the roof','demolish this building','make it bigger','truncated','floor_y','owner_snapshot.looking_at'])
    assert.ok(structureGuide.includes(phrase),phrase);
});

test('the cogent guide contains every operational guide string verbatim', () => {
  const guide = readFileSync(new URL('../../docs/cogent-guide.md', import.meta.url), 'utf8');
  assert.ok(cogentGuides.length >= 5);
  assert.ok(guide.includes(typedBuildGuide));
  assert.ok(guide.includes(typedClearGuide));
  assert.ok(registration({ routes: new Map() }, undefined, { builds: true }).guide.includes(typedBuildGuide));
  assert.ok(!registration({ routes: new Map() }).guide.includes(typedBuildGuide));
  for (const text of cogentGuides) assert.ok(guide.includes(text), `Missing guide: ${text}`);
  assert.equal(registration({ routes: new Map() }).guide, cogentGuides.join('\n\n'));
  const ops = ['mc.clear_area', 'mc.stop', 'mc.query'];
  const connector = { routes: new Map([['h_guide', { capabilities: { ops } }]]) };
  for (const builds of [false, true]) {
    const hello = registration(connector, undefined, { builds });
    assert.ok(hello.guide.includes(typedClearGuide));
    assert.equal(hello.guide.includes(typedBuildGuide), builds);
    for (const paragraph of hello.guide.split('\n\n')) {
      assert.ok(guide.includes(paragraph), `Missing conditional guide: ${paragraph}`);
    }
  }
  assert.ok(!registration({ routes: new Map() }).guide.includes(typedClearGuide));
  // A partial capability set must not advertise the local clear controller guide.
  connector.routes.get('h_guide').capabilities.ops = ops.slice(1);
  assert.ok(!registration(connector).guide.includes(typedClearGuide));
});
