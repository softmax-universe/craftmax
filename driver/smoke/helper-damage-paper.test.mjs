// Opt-in native Paper health proof. RCON drives damage, never a helper capability.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fixture, sleep} from '../conformance/fixture.mjs';

const enabled = process.env.CRAFTMAX_DAMAGE_PAPER === '1';

test('Paper guards helper direct/projectile damage but preserves untagged damage', {skip: !enabled}, async t => {
  let f;
  const tag = 'craftmax_damage_smoke';
  // Register before fixture's socket teardown so operator cleanup still has RCON.
  t.after(async () => {
    if (!f) return;
    await f.r.run('gamemode creative Owner').catch(() => {});
    await f.r.run('difficulty peaceful').catch(() => {});
    await f.r.run(`kill @e[tag=${tag}]`).catch(() => {});
  });
  f = await fixture(t);
  await f.r.run(`kill @e[tag=${tag}]`); // discard leftovers from an interrupted prior run
  const selector = name => `@e[tag=${tag}_${name},limit=1]`;
  const health = async target => {
    const text = await f.r.run(`data get entity ${target} Health`);
    const match = text.match(/has the following entity data: ([\d.]+)f/);
    assert.ok(match, text);
    return Number(match[1]);
  };
  // Helper identity comes from the real /helper spawn path, not a name or test tag.
  const helperData = await f.r.run(`data get entity ${f.e.uuid} BukkitValues`);
  assert.match(helperData, /craftmaxadapter:helper_id/);
  await f.r.run('difficulty normal'); // peaceful suppresses mob damage, invalidating the control
  await f.r.run('tp Owner 12 78 12');
  await f.r.run('gamemode survival Owner');
  const ownerUuid = (await f.r.run('data get entity Owner UUID')).match(/\[I;[^\]]+\]/)?.[0];
  assert.ok(ownerUuid, 'native owner UUID needed to tame the pet');
  for (const [name, kind, extra] of [
    ['villager', 'villager', ''],
    ['pet', 'wolf', `,Owner:${ownerUuid},Sitting:1b`],
    ['named', 'cow', ',CustomName:{text:"Bessie"}'],
    ['ordinary', 'cow', ''],
    ['attacker', 'cow', ',CustomName:{text:"[AI] Pip"}'],
  ]) {
    assert.match(await f.r.run(`summon ${kind} 14 78 12 {NoAI:1b,Tags:["${tag}","${tag}_${name}"]${extra}}`), /Summoned/);
  }
  // A real Paper arrow with the persisted helper UUID as shooter. /damage uses
  // its native damage source; this is not a synthetic Bukkit event or mock.
  const helperUuid = (await f.r.run(`data get entity ${f.e.uuid} UUID`)).match(/\[I;[^\]]+\]/)?.[0];
  assert.ok(helperUuid);
  await f.r.run(`summon arrow 18 82 12 {NoGravity:1b,Owner:${helperUuid},Tags:["${tag}","${tag}_arrow"]}`);
  assert.match(await f.r.run(`data get entity ${selector('arrow')} Owner`), /\[I;/);
  const untaggedUuid = (await f.r.run(`data get entity ${selector('attacker')} UUID`)).match(/\[I;[^\]]+\]/)?.[0];
  assert.ok(untaggedUuid);
  await f.r.run(`summon arrow 20 82 12 {NoGravity:1b,Owner:${untaggedUuid},Tags:["${tag}","${tag}_ordinary_arrow"]}`);
  for (const target of ['Owner', selector('villager'), selector('pet'), selector('named')]) {
    for (const [origin, type] of [[f.e.uuid, 'mob_attack'], [selector('arrow'), 'arrow']]) {
      await sleep(600); // native hurt-resistance must not mask the positive control
      const before = await health(target);
      const response = await f.r.run(`damage ${target} 4 minecraft:${type} by ${origin}`);
      const after = await health(target);
      t.diagnostic(JSON.stringify({target, origin, type, before, after, response}));
      assert.equal(after, before, 'helper-origin damage must not change protected health');
    }
    for (const [origin, type] of [[selector('attacker'), 'mob_attack'], [selector('ordinary_arrow'), 'arrow']]) {
      await sleep(600);
      const before = await health(target);
      const response = await f.r.run(`damage ${target} 1 minecraft:${type} by ${origin}`);
      const after = await health(target);
      t.diagnostic(JSON.stringify({target, origin, type, before, after, response}));
      assert.ok(after < before, 'untagged direct/projectile positive control must actually damage each victim');
    }
  }
  await sleep(600);
  const before = await health(selector('ordinary'));
  const response = await f.r.run(`damage ${selector('ordinary')} 4 minecraft:mob_attack by ${f.e.uuid}`);
  const after = await health(selector('ordinary'));
  t.diagnostic(JSON.stringify({target:'ordinary cow', origin:'helper', before, after, response}));
  assert.ok(after < before, 'ordinary unnamed untamed mobs retain damage');
});
