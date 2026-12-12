import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { preflight, schemaParity } from './demo-coglet-preflight.mjs';
import { demoOwner } from './demo-coglet-owner.mjs';
import { createHmac } from 'node:crypto';
test('offline owner derivation matches Java offline UUID and adapter lengths', () => {
  const key = Buffer.alloc(32, 7);
  // Java UUID.nameUUIDFromBytes for OfflinePlayer:Notch.
  const hash = createHmac('sha256', key).update('b50ad385-829d-3141-a216-7e7d7539ba7f').digest('hex');
  assert.equal(demoOwner('Notch', key, 'paper'), 'p_' + hash);
  assert.equal(demoOwner('Notch', key, 'fabric'), 'p_' + hash.slice(0, 32));
  assert.throws(() => demoOwner('bad name', key, 'fabric'), /Invalid/);
});
test('missing inference/voice credentials fail before SDK or native initialization', async () => {
  await assert.rejects(preflight({}), /OPENAI_API_KEY/);
  const result = spawnSync('bash', ['scripts/demo-coglet.sh', '--preflight'], { env: { ...process.env, OPENAI_API_KEY: '' }, encoding: 'utf8' });
  assert.equal(result.status, 1); assert.match(result.stderr, /OPENAI_API_KEY/);
});
test('schema preflight rejects changed, extra and missing installed files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'demo-parity-'));
  try {
    const spec = join(dir, 'source'), installed = join(dir, 'installed');
    mkdirSync(spec); mkdirSync(installed);
    writeFileSync(join(spec, 'a.json'), '{"v":1}');
    assert.throws(() => schemaParity(spec, installed), /schema parity/);
    writeFileSync(join(installed, 'a.json'), '{ "v": 1 }');
    schemaParity(spec, installed);
    writeFileSync(join(installed, 'a.json'), '{"v":2}');
    assert.throws(() => schemaParity(spec, installed), /schema parity/);
    writeFileSync(join(installed, 'a.json'), '{"v":1}');
    writeFileSync(join(installed, 'extra.json'), '{}');
    assert.throws(() => schemaParity(spec, installed), /schema parity/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
