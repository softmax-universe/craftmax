import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { captureObservationPackets, observeItemCount } from '../conformance/observation-fixture.mjs';

// Socket/teleport doubles only: these tests are not native custody evidence.
function rig(t, { refreshedCount = 2, spawn = true, metadata = true, unload = true, wrongUuid = false } = {}) {
  const client = new EventEmitter();
  const bot = { _client: client, username: 'Owner', entities: {}, entity: { position: { x: .5, y: 78, z: 3.5 } } };
  const makeEntity = (count, uuid = 'drop-uuid') => ({ id: 42, uuid, name: 'item', metadata: { 8: { itemId: 10, itemCount: count } } });
  const sendMetadata = count => client.emit('entity_metadata', { entityId: 42, metadata: [{ key: 8, value: { itemId: 10, itemCount: count } }] });
  const capture = captureObservationPackets(bot);
  t.after(() => capture.close());
  bot.entities[42] = makeEntity(3);
  sendMetadata(3);
  const commands = [];
  const f = { observationPackets: capture, o: { bot, entities: name => Object.values(bot.entities).filter(e => e.name === name), entityByUuid: uuid => Object.values(bot.entities).find(e => e.uuid === uuid) }, r: { async run(command) {
    commands.push(command);
    const [, , x, y, z] = command.split(' ');
    bot.entity.position = { x: Number(x), y: Number(y), z: Number(z) };
    if (commands.length === 1) {
      if (unload) { client.emit('entity_destroy', { entityIds: [42] }); delete bot.entities[42]; }
    } else {
      if (spawn) client.emit('spawn_entity', { entityId: 42, objectUUID: wrongUuid ? 'other' : 'drop-uuid' });
      bot.entities[42] = makeEntity(refreshedCount, wrongUuid ? 'other' : 'drop-uuid');
      if (metadata) sendMetadata(refreshedCount);
    }
    return 'teleport acknowledged';
  } } };
  return { f, commands, client, sendMetadata, capture };
}
const expected = { matches: e => e.uuid === 'drop-uuid', count: 2, itemId: 10 };
const fast = { staleMs: 1, timeoutMs: 5 };

test('raw capture snapshots metadata and collect before downstream mutations, then detaches', () => {
  const client = new EventEmitter();
  client.on('entity_metadata', p => { p.metadata[0].value.itemCount = 999; });
  const capture = captureObservationPackets({ _client: client });
  client.emit('entity_metadata', { entityId: 42, metadata: [{ key: 8, value: { itemCount: 3 } }] });
  client.emit('collect', { collectedEntityId: 42, collectorEntityId: 7, pickupItemCount: 1 });
  client.emit('collect', { collectedEntityId: 99, pickupItemCount: 4 });
  assert.equal(capture.forEntity(42)[0].packet.metadata[0].value.itemCount, 3);
  assert.equal(capture.forEntity(42)[1].packet.pickupItemCount, 1);
  assert.equal(capture.forEntity(42).length, 2);
  capture.close();
  assert.equal(client.listenerCount('collect'), 0);
  assert.equal(client.listenerCount('entity_metadata'), 1);
});

test('missing count update retracks via actual unload/spawn/metadata and preserves raw collect', async t => {
  const { f, commands, client, capture } = rig(t);
  client.emit('collect', { collectedEntityId: 42, collectorEntityId: 7, pickupItemCount: 1 });
  const old = f.o.entityByUuid('drop-uuid');
  const diagnostics = [];
  await observeItemCount(f, expected, { ...fast, diagnostic: d => diagnostics.push(d) });
  assert.equal(f.o.entityByUuid('drop-uuid').metadata[8].itemCount, 2);
  assert.equal(old.metadata[8].itemCount, 3, 'helper never modifies the stale entity');
  assert.deepEqual(commands, ['tp Owner 1024.5 78 1027.5', 'tp Owner 0.5 78 3.5']);
  assert.equal(capture.packets.filter(p => p.name === 'collect').length, 1);
  assert.deepEqual(diagnostics.map(d => d.phase), ['stale-before-retrack', 'after-retrack']);
  assert.equal(diagnostics[0].packets.at(-1).packet.pickupItemCount, 1);
});

test('already-current observation needs no teleport', async t => {
  const { f, commands } = rig(t);
  f.o.entityByUuid('drop-uuid').metadata[8].itemCount = 2;
  await observeItemCount(f, expected, fast);
  assert.deepEqual(commands, []);
});

test('expected raw count with a stale cache is a decoding failure, not retracking permission', async t => {
  const { f, commands, sendMetadata } = rig(t);
  sendMetadata(2);
  await assert.rejects(observeItemCount(f, expected, fast), /investigate cache decoding/);
  assert.deepEqual(commands, []);
});

for (const [name, options] of [
  ['unchanged count', { refreshedCount: 3 }],
  ['missing fresh metadata', { metadata: false }],
  ['missing fresh spawn', { spawn: false }],
  ['different item UUID', { wrongUuid: true }],
  ['missing unload', { unload: false }],
]) test(`retracking rejects ${name} and restores observer`, async t => {
  const { f, commands } = rig(t, options);
  await assert.rejects(observeItemCount(f, expected, fast), /observation did not converge/);
  assert.equal(commands.at(-1), 'tp Owner 0.5 78 3.5');
});

test('no initial raw capture fails closed before any teleport', async t => {
  const { f, commands, capture } = rig(t);
  capture.packets.length = 0;
  await assert.rejects(observeItemCount(f, expected, fast), /missing initial raw item metadata/);
  assert.deepEqual(commands, []);
});

test('absent and ambiguous observations are not repaired', async t => {
  const { f, commands } = rig(t);
  const original = f.o.bot.entities[42];
  delete f.o.bot.entities[42];
  await assert.rejects(observeItemCount(f, expected, fast), /absent or ambiguous/);
  f.o.bot.entities[42] = original;
  f.o.bot.entities[43] = { ...original, id: 43 };
  await assert.rejects(observeItemCount(f, expected, fast), /absent or ambiguous/);
  assert.deepEqual(commands, []);
});

for(const variant of ['real-metadata','custody-changed','no-packet']) test(`stale tracker refresh ${variant} never supplies an item count`,async t=>{
  const client=new EventEmitter(),uuid='00000000-0000-0000-0000-000000000042';
  const bot={_client:client,username:'Owner',entity:{position:{x:0,y:78,z:0}},entities:{}};
  const capture=captureObservationPackets(bot);t.after(()=>capture.close());
  const entity=()=>({id:42,uuid,name:'item',metadata:{8:{itemId:10,itemCount:3}}});
  const metadata=n=>client.emit('entity_metadata',{entityId:42,metadata:[{key:8,value:{itemId:10,itemCount:n}}]});
  bot.entities[42]=entity();metadata(3);let reads=0,teleports=0;const commands=[];
  const f={data:{kind:'player'},observationPackets:capture,o:{bot,entities:()=>Object.values(bot.entities),entityByUuid:()=>bot.entities[42]},r:{async run(command){
    commands.push(command);
    if(command.startsWith('tp ')) {
      const [, , x,y,z]=command.split(' ');bot.entity.position={x:+x,y:+y,z:+z};
      if(++teleports===1) {client.emit('entity_destroy',{entityIds:[42]});delete bot.entities[42];}
      else {bot.entities[42]=entity();client.emit('spawn_entity',{entityId:42,objectUUID:uuid});metadata(3);}
      return 'teleported';
    }
    if(command.startsWith('data get ')) return `existing server stack ${++reads===2 && variant==='custody-changed'?999:2}`;
    assert.equal(command,`cmprotect refresh-item ${uuid}`);
    if(variant!=='no-packet') {bot.entities[42].metadata[8].itemCount=2;metadata(2);}
    return 'native item tracker refreshed';
  }}};
  const promise=observeItemCount(f,{matches:e=>e.uuid===uuid,count:2,itemId:10},{...fast,diagnostic:()=>{}});
  if(variant==='real-metadata') await promise;
  else await assert.rejects(promise,variant==='custody-changed'?/must not change item custody/:/did not converge/);
  assert.ok(commands.includes(`cmprotect refresh-item ${uuid}`));
});
