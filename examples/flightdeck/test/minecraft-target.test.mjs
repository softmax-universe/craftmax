import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { minecraftTarget, minecraftState } from '../factory-skills.mjs';

test('Minecraft target advertises only installed primitives and live state fields', () => {
  const target = minecraftTarget();
  assert.equal(target.runtime_target, 'js-sandbox-v1');
  assert.deepEqual(Object.keys(target.primitives).sort(), ['mc.follow','mc.goto','mc.place','mc.fill_area','mc.clear_area','mc.dig','mc.query','mc.stop'].sort());
  assert.deepEqual(Object.keys(target.state_schema.properties), ['pos','owner','hp','inventory','gaze','playProfile']);
  assert.match(target.target_docs, /floor_y\+1/);
  assert.match(target.target_docs, /claim.*reach/);
  assert.equal(Object.keys(minecraftTarget(['mc.goto']).primitives).length, 1);
});
test('native and JS targets keep tolerance-aware bounce guidance in sync', () => {
  const target = minecraftTarget();
  const native = JSON.parse(readFileSync(new URL('../../coglet-companion/minecraft-target.json', import.meta.url)));
  assert.deepEqual(native, target);
  const guidance = target.primitives['mc.goto'].description;
  assert.match(guidance, /r:1.*fixed x\/z,y\/y\+4/);
  assert.match(guidance, />=2 blocks travel/);
  assert.match(guidance, /verify pos each leg; no no-ops/);
  // Factory stores this target in a text cell with a 4096-byte ABI limit.
  const policy = {owner: 'coglet:' + '0'.repeat(64), reply_sender: 'coglet:' + 'e'.repeat(64), model: 'minecraft-factory', target};
  assert.ok(Buffer.byteLength(JSON.stringify(policy)) <= 4096);
});

test('state projection is fresh, detached and includes owner gaze', () => {
  const wire = {params:{data:{pos:{x:1.5,y:80,z:2},owner:{player:'p_owner',gaze:{x:4,y:80,z:3}},hp:20,inventory:[]}}};
  const first = minecraftState(wire,'creative-sandbox');
  assert.equal(first.pos.x,1.5);
  assert.deepEqual(first.gaze,wire.params.data.owner.gaze);
  first.pos.x = 999;
  wire.params.data.pos.x = 3;
  assert.equal(minecraftState(wire,'creative-sandbox').pos.x,3);
  assert.equal(minecraftState(JSON.stringify(wire),'survival').playProfile,'survival');
});