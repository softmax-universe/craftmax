import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { AzaleaScriptedOwner, joinAzaleaOwner } from '../test-support/azalea-scripted-owner.mjs';
import { joinScriptedOwner } from '../test-support/scripted-owner.mjs';

test('scripted owner: explicit selection and no silent fallback', async () => {
  await assert.rejects(joinScriptedOwner({}, 'typo'), /unsupported OWNER_CLIENT/);
  await assert.rejects(joinAzaleaOwner({ port: 1, binary: '/no/such/azalea', spawnTimeoutMs: 200 }), /ENOENT/);
});
test('owner suite is explicit-only and refuses mixed/profile overrides', () => {
  for (const args of [['--suite','owner','--suite','talk'], ['--suite','owner','--proxy']]) {
    const r = spawnSync(process.execPath, ['conformance/run.mjs', ...args], { cwd: new URL('..', import.meta.url), encoding:'utf8' });
    assert.equal(r.status, 2); assert.match(r.stderr, /owner must run alone/);
  }
});
// Real executable tests are opt-in; no fake process counts as protocol qualification.
test('Azalea executable: correlation, duplicate IDs, shutdown', { skip: !process.env.AZALEA_OWNER_BIN }, async () => {
  const owner = new AzaleaScriptedOwner();
  try {
    await assert.rejects(owner.request('chat', { text:'hello' }), /not_spawned/);
    owner.sequence = 0; // Replay the previous wire ID, not an accepted new effect.
    await assert.rejects(owner.request('chat', { text:'hello' }), /duplicate_id/);

  } finally { await owner.quit(); }
  assert.equal(owner.closed, true);
});

test('Azalea executable: malformed requests fail closed without a fake observation', { skip: !process.env.AZALEA_OWNER_BIN }, async () => {
  for (const [op, args] of [['unknown', {}], ['chat', { text:'bad\ntext' }], ['look', { yaw:181, pitch:0 }], ['join', { address:'example.org:25565', username:'Owner' }]]) {
    const owner = new AzaleaScriptedOwner();
    try { await assert.rejects(owner.request(op, args), op === 'unknown' ? /invalid_command/ : /invalid_arguments/); }
    finally { await owner.quit(); }
    assert.equal(owner.closed, true);
  }
});
