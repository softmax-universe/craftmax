// Independent scripted-input subset, never full helper/client-adapter parity.
import test from 'node:test';
import assert from 'node:assert/strict';
import { joinScriptedOwner } from '../test-support/scripted-owner.mjs';
import { rcon, sleep, until } from './fixture.mjs';

function numbers(text) {
  const body = text.slice(text.indexOf('[') + 1, text.lastIndexOf(']'));
  return body.split(',').map(s => Number(s.trim().replace(/[df]$/i, '')));
}
test('owner: real join, chat command, walk, look, point and teardown', { timeout: 60000 }, async t => {
  const r = await rcon(); let owner;
  const name = 'ScriptOwner';
  t.after(async () => {
    try { await r.run(`deop ${name}`); }
    finally { try { await owner?.quit(); } finally { r.close(); } }
  });
  owner = await joinScriptedOwner({ host: process.env.MC_HOST ?? '127.0.0.1', port: Number(process.env.MC_PORT ?? 25665), username: name, spawnTimeoutMs: 30000 });
  assert.match(await r.run(`data get entity ${name} Pos`), /\[/);
  await r.run(`op ${name}`); // Disposable test owner only, needed for command-chat witness.
  await r.run(`gamemode creative ${name}`);
  await r.run('fill -10 77 -10 10 77 20 stone');
  await r.run('fill -10 78 -10 10 85 20 air');
  await r.run(`tp ${name} 0.5 78 0.5 0 0`);
  await sleep(800);
  const pos = async () => numbers(await r.run(`data get entity ${name} Pos`));
  const rotation = async () => numbers(await r.run(`data get entity ${name} Rotation`));
  const witnessChat = async (send, timeout = 10000) => {
    await r.run(`tag ${name} remove scripted_owner_chat`);
    assert.ok(!(await r.run(`tag ${name} list`)).includes('scripted_owner_chat'), 'old chat effect must be absent');
    await send('/tag @s add scripted_owner_chat');
    await until(async () => (await r.run(`tag ${name} list`)).includes('scripted_owner_chat'), timeout);
  };
  // Seed a previous-run effect, then prove dropped chat cannot reuse it.
  await r.run(`tag ${name} add scripted_owner_chat`);
  await assert.rejects(witnessChat(async () => {}, 250), /observation did not converge/);
  await witnessChat(text => owner.chat(text));
  await owner.look(90, 20);
  await until(async () => { const [yaw, pitch] = await rotation(); return Math.abs(yaw - 90) < 2 && Math.abs(pitch - 20) < 2; });
  await owner.look(0, 0); await sleep(200);
  const start = await pos();
  await owner.walk('forward', 750);
  await until(async () => (await pos())[2] > start[2] + 0.5);
  const stopped = await pos(); await sleep(500);
  const rest = await pos();
  assert.ok(Math.hypot(rest[0] - stopped[0], rest[2] - stopped[2]) < 0.4, 'walk input must stop');
  await owner.point(rest[0], 85, rest[2] + 10);
  await until(async () => { const [yaw, pitch] = await rotation(); return Math.abs(yaw) < 2 && pitch < -15; });
  await owner.quit(); owner = null;
  await until(async () => !(await r.run('list')).includes(name));
});
