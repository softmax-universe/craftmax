// Observation-only recovery: never patch Mineflayer state or manufacture packets.
import assert from 'node:assert/strict';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const packetNames = ['entity_metadata', 'collect', 'spawn_entity', 'entity_destroy'];

export function captureObservationPackets(bot) {
  const packets = [];
  const listeners = packetNames.map(name => {
    // Clone before Mineflayer consumes/mutates the decoded wire packet.
    const listener = packet => packets.push({ name, packet: structuredClone(packet) });
    bot._client.prependListener(name, listener);
    return [name, listener];
  });
  return {
    packets,
    forEntity(id, since = 0) {
      return packets.slice(since).filter(({ packet: p }) => p.entityId === id || p.collectedEntityId === id || p.entityIds?.includes(id));
    },
    close() { for (const [name, listener] of listeners) bot._client.off(name, listener); },
  };
}

export function installObservationFixture(t, f) {
  f.observationPackets = captureObservationPackets(f.o.bot);
  t.after(() => f.observationPackets.close());
}

async function waitFor(predicate, timeoutMs) {
  const end = Date.now() + timeoutMs;
  do {
    if (await predicate()) return;
    await pause(Math.min(50, timeoutMs));
  } while (Date.now() < end);
  throw new Error('observer observation did not converge');
}
const rawStack = entry => entry.packet.metadata?.find(m => m.key === 8)?.value;
const seesCount = (entity, count, itemId) => entity?.metadata[8]?.itemCount === count && entity.metadata[8]?.itemId === itemId;

/** Assert a real item observation, refreshing ONLY a stale nonempty stack.
 * RCON moves the observer away and back; all item evidence stays on its socket.
 * Callers must separately assert server custody. No action is retried here.
 */
export async function observeItemCount(f, { matches, count, itemId }, { staleMs = 500, timeoutMs = 10000,
  diagnostic = entry => console.log('OBSERVER_RETRACK ' + JSON.stringify(entry, (_, v) => typeof v === 'bigint' ? v.toString() : v)) } = {}) {
  const items = () => f.o.entities('item').filter(matches);
  const agrees = () => count === 0 ? items().length === 0 : items().length === 1 && seesCount(items()[0], count, itemId);
  try { await waitFor(agrees, staleMs); return; } catch (error) {
    if (error.message !== 'observer observation did not converge') throw error;
  }
  // Missing/wrong items are not the partial-pickup stale-count hazard.
  assert.ok(count > 0 && items().length === 1, 'cannot retrack absent or ambiguous item observation');
  const entity = items()[0], id = entity.id, uuid = entity.uuid;
  assert.equal(entity.metadata[8]?.itemId, itemId, 'cannot retrack a different item');
  assert.ok(uuid, 'retracking requires the observed item UUID');
  const capture = f.observationPackets;
  assert.ok(capture, 'raw capture must be installed before the pickup');
  const before = capture.forEntity(id);
  diagnostic({ phase: 'stale-before-retrack', id, uuid, count: entity.metadata[8]?.itemCount, packets: before });
  const latest = before.filter(e => e.name === 'entity_metadata' && rawStack(e)).at(-1);
  assert.ok(latest, 'missing initial raw item metadata; capture must precede the action');
  assert.equal(rawStack(latest).itemCount, entity.metadata[8]?.itemCount,
    'wire and cache disagree; investigate cache decoding instead of retracking');
  assert.equal(rawStack(latest).itemId, itemId, 'wire reported a different item');
  assert.ok(rawStack(latest).itemCount !== count || rawStack(latest).itemId !== itemId,
    'wire already delivered expected count; investigate cache decoding instead of retracking');

  const p = f.o.bot.entity.position;
  const original = { x: p.x, y: p.y, z: p.z };
  const username = f.o.bot.username;
  assert.match(username, /^[A-Za-z0-9_]{1,16}$/, 'unsafe observer username');
  const start = capture.packets.length;
  const near = at => Math.hypot(f.o.bot.entity.position.x - at.x, f.o.bot.entity.position.y - at.y, f.o.bot.entity.position.z - at.z) < .3;
  const move = at => f.r.run(`tp ${username} ${at.x} ${at.y} ${at.z}`);
  try {
    // Beyond even a far client view distance and normal entity tracking range.
    await move({ x: original.x + 1024, y: original.y, z: original.z + 1024 });
    await waitFor(() => capture.forEntity(id, start).some(e => e.name === 'entity_destroy') && !f.o.entityByUuid(uuid), timeoutMs);
  } finally {
    // Restore even when unload/teleport fails. Never move the actor or the drop.
    await move(original);
    await waitFor(() => near(original), timeoutMs);
  }
  try {
    await waitFor(() => {
      const fresh = f.o.entityByUuid(uuid);
      const wire = capture.forEntity(id, start);
      return fresh && fresh !== entity && fresh.id === id && agrees()
        && wire.some(e => e.name === 'spawn_entity' && e.packet.objectUUID === uuid)
        && wire.some(e => e.name === 'entity_metadata' && rawStack(e)?.itemCount === count && rawStack(e)?.itemId === itemId);
    }, timeoutMs);
  } catch(error) {
    if(error.message!=='observer observation did not converge' || f.data?.kind!=='player') throw error;
    // A real destroy/spawn can itself carry Paper's cached pre-pickup stack.
    // Ask the disposable fixture to mark the EXISTING stack dirty, without
    // supplying a count/item. Assert byte-identical server custody around it;
    // acceptance still requires a genuine incoming metadata packet, not RCON.
    const fresh=f.o.entityByUuid(uuid);
    assert.ok(fresh && fresh!==entity && fresh.id===id && capture.forEntity(id,start).some(e=>e.name==='spawn_entity' && e.packet.objectUUID===uuid),'tracker refresh requires proven genuine re-track first');
    diagnostic({phase:'retrack-still-stale',id,uuid,packets:capture.forEntity(id,start)});
    assert.match(uuid,/^[0-9a-f-]{36}$/i);
    const custody=await f.r.run(`data get entity ${uuid} Item`);
    const refresh=await f.r.run(`cmprotect refresh-item ${uuid}`);
    assert.match(refresh,/native item tracker refreshed/);
    assert.equal(await f.r.run(`data get entity ${uuid} Item`),custody,'tracker refresh must not change item custody');
    await waitFor(()=>agrees() && capture.forEntity(id,start).some(e=>e.name==='entity_metadata' && rawStack(e)?.itemCount===count && rawStack(e)?.itemId===itemId),timeoutMs);
    diagnostic({phase:'unchanged-server-stack-republished',id,uuid,custody});
  } finally {
    diagnostic({ phase: 'after-retrack', id, uuid, packets: capture.forEntity(id, start) });
  }
}
