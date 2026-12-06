// Real Paper lifecycle proof. Narrow LAB scope is NOT server claim authority.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { playerFixture } from '../conformance/player-fixture.mjs';
import { agree, serverPos, until, sleep, distance } from '../conformance/fixture.mjs';
import { inventory, setInventory } from '../conformance/blocks-fixture.mjs';
if (process.env.CRAFTMAX_CLIENT_PLAYER_SMOKE !== 'yes') throw new Error('explicit disposable player smoke required');
const cleanup = [];
let f;
try {
  const sessions = [], replies = [];
  f = await playerFixture({ after(fn) { cleanup.push(fn); } }, {
    port: Number(process.env.MC_PORT), upstreamDirectory: process.env.COWORLD_DIR,
    rcon: { port: Number(process.env.RCON_PORT), password: process.env.RCON_PASSWORD ?? readFileSync(process.env.RCON_PASSWORD_FILE, 'utf8').trim() },
    authorize(request) {
      const a = request.params.args;
      return request.method === 'mc.stop' || request.method === 'mc.reply' ||
        request.method === 'mc.goto' && a.x >= -23 && a.x <= 23 && a.z >= -23 && a.z <= 23 && a.y === 78;
    },
    // Closed recorded fixture vocabulary, NOT a general moderation policy.
    // Paper offline clients cannot sign /tell. This trusted private delivery seam
    // uses the same tellraw transport as the pinned upstream rcon-say module.
    async reply({ text, signal }) {
      if (text !== 'Still available during a task.') return { code: 'moderation_dropped' };
      signal.throwIfAborted();
      const response = await f.r.run(`tellraw ClientOwner ${JSON.stringify({ text })}`);
      assert.ok(response === '' || /Sent message/.test(response), response);
      await until(() => lines.includes(text)); // Actual private owner packet, not an empty RCON acknowledgment.
      replies.push(text);
      return { shown: text, moderation: 'passed' };
    },
    onSession: session => sessions.push(session),
  });
  const lines = [];
  f.o.bot.on('messagestr', text => lines.push(text));
  assert.equal(f.data.capabilities.inventory_stacks, 36);
  assert.ok(f.data.capabilities.ops.includes('mc.reply'));
  assert.equal(f.initialState.owner.online, true);
  await agree(f, { x: .5, y: 78, z: .5 }, .15);
  assert.doesNotMatch(JSON.stringify([f.body, f.data, f.initialState]), /ClientOwner|ClientProof|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-/i);
  console.log('PASS real player connect/identity: private stable pseudonyms; player36 declaration and independent server/owner position');

  const first = await f.c.act('mc.goto', f.body, { x: 3, y: 78, z: 0, r: 1 }, { id: 'reused' });
  assert.equal(first.result.code, 'arrived');
  await agree(f, { x: 3, y: 78, z: 0 }, 1.05);
  assert.deepEqual(await f.c.act('mc.goto', f.body, { x: -3, y: 78, z: 0 }, { id: 'reused' }), first);
  await setInventory(f, [{ item: 'minecraft:dirt', count: 3 }, ...Array(35).fill(null)]);
  const identity = structuredClone(f.identity);
  await f.reset();
  assert.deepEqual(f.identity, identity);
  await inventory(f, []);
  await agree(f, { x: .5, y: 78, z: .5 }, .15);
  const fresh = await f.c.act('mc.goto', f.body, { x: -3, y: 78, z: 0, r: 1 }, { id: 'reused' });
  assert.equal(fresh.result.code, 'arrived');
  assert.notDeepEqual(fresh, first);
  await agree(f, { x: -3, y: 78, z: 0 }, 1.05);
  console.log('PASS real player reset: input released before operator reset, empty36 inventory, stable identity, fresh connection-scoped reused ID');

  const oldSession = sessions.at(-1), old = f.c, start = await serverPos(f);
  const moving = f.c.act('mc.goto', f.body, { x: 22, y: 78, z: 0, r: 1 }, { id: 'disconnect-work', deadline_s: 20 });
  const outcome = moving.then(() => assert.fail('disconnected request must not become a response'), () => {});
  await until(async () => distance(await serverPos(f), start) > .5);
  await until(() => distance(f.o.entityByUuid(f.e.uuid).position, start) > .5);
  // Reply remains available without stealing the movement task slot.
  assert.equal((await f.c.act('mc.reply', f.body, { text: 'Still available during a task.' }, { id: 'reply' })).result.code, 'shown');
  await until(() => lines.includes('Still available during a task.'));
  assert.equal((await f.c.act('mc.reply', f.body, { text: '/say not allowed' })).result.code, 'moderation_dropped');
  assert.equal(replies.length, 1);
  await f.reconnect(); await outcome;
  assert.equal(oldSession.closed, true);
  assert.deepEqual(f.data.owner, identity.owner);
  const resting = await serverPos(f);
  await sleep(650); await agree(f, resting, .15);
  await assert.rejects(f.c.next(m => m.id === 'disconnect-work', { timeoutMs: 350 }), /no matching message/);
  assert.equal((await f.c.act('mc.goto', f.body, { x: 0, y: 78, z: 0, r: 1 }, { id: 'disconnect-work' })).result.code, 'arrived');
  await agree(f, { x: 0, y: 78, z: 0 }, 1.05);
  assert.deepEqual(old.violations, []); assert.deepEqual(f.c.violations, []);
  assert.equal(sessions.length, 3);
  console.log('PASS real player reconnect: actual movement cancelled/unwound, stable identity, no unsolicited replay; same ID executes fresh');
  console.log('PASS real instant reply: private owner receipt during movement; closed-vocabulary rejection; no public chat fallback');
  console.log(`PASS player/session lifecycle: 4 checks, upstream ${f.upstreamCommit}; NOT six-suite client acceptance or general moderation/claims`);
} finally { for (const close of cleanup.reverse()) await close(); }
