// Real upstream native QUIC/pipe helper <-> craftmax-coglet-companion --daemon (FacePresenceHost); no Flightdeck server.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pairSoftmax } from '../../../scripts/softmax-pip.mjs';

const helper = process.env.SOFTMAX_HELPER_BIN;
const coglet = process.env.COGLET_BIN;
const PCM = Buffer.from([1, 0, 2, 0, 3, 0, 4, 0]);
const until = async (probe, what) => {
  for (let i = 0; i < 100; i++) { const v = await probe(); if (v) return v; await new Promise(r => setTimeout(r, 100)); }
  throw Error(`timeout: ${what}`);
};
test('native Softmax helper pairs with the coglet runtime and receives proactive probe speech', { skip: (!helper || !coglet) && 'SOFTMAX_HELPER_BIN and COGLET_BIN required', timeout: 60000 }, async t => {
  const tts = createServer((req, res) => {
    req.resume();
    req.on('end', () => { res.writeHead(200, { 'content-type': 'audio/pcm', 'content-length': PCM.length }); res.end(PCM); });
  });
  await once(tts.listen(0, '127.0.0.1'), 'listening');
  t.after(() => { tts.closeAllConnections(); tts.close(); });

  const child = spawn(helper, [], { stdio: ['pipe', 'pipe', 'inherit'] });
  t.after(() => child.kill());
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const read = async () => JSON.parse((await lines.next()).value);
  const send = value => child.stdin.write(JSON.stringify(value) + '\n');
  send({ key: randomBytes(32).toString('hex') });
  const ready = await read(); assert.equal(ready.state, 'ready');

  const root = join(mkdtempSync(join(tmpdir(), 'softmax-native-')), 'state');
  assert.equal(spawnSync(coglet, ['--init', '--approve-bootstrap', root]).status, 0);
  const env = { ...process.env, SOFTMAX_DEVICE_ID: ready.device, SOFTMAX_FACE_BIND: '127.0.0.1:0',
    VOICE_TTS_ENDPOINT: `http://127.0.0.1:${tts.address().port}/v1/audio/speech`, CRAFTMAX_MODEL_KEY: 'native-fixture-key' };
  const daemon = spawn(coglet, ['--daemon', root, '127.0.0.1:0'], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => daemon.kill());
  const listen = JSON.parse((await createInterface({ input: daemon.stdout })[Symbol.asyncIterator]().next()).value);
  assert.equal(listen.state, 'ready');
  const origin = `http://${listen.listen}`;

  const pairing = await pairSoftmax({ ...env, COGLET_DAEMON_URL: origin });
  const hex64 = /^[0-9a-f]{64}$/;
  for (const p of [pairing.pairing, (await fetch(`${origin}/api/overview`).then(r => r.json())).face_pairing, listen.face_pairing]) {
    assert.equal(p.name, 'CraftMax Companion');
    assert.match(p.hub, hex64); assert.match(p.device, hex64);
    assert.ok(Array.isArray(p.addresses) && p.addresses.length > 0);
  }
  send({ hub: pairing.pairing.hub, addresses: pairing.pairing.addresses });
  const connected = await read(); assert.equal(connected.state, 'connected'); assert.equal(connected.conversation_version, 2);
  const presence = () => fetch(`${origin}/api/presence`).then(r => r.json());
  await until(async () => (await presence()).face_present, 'face present');

  const probe = await fetch(`${origin}/api/presence/probe`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'Hello, owner.' }) });
  assert.equal(probe.status, 200);
  const audio = await read();
  assert.equal(audio.type, 'speech_audio');
  assert.equal(Buffer.from(audio.pcm, 'base64').equals(PCM), true);
  let last = audio;
  while (!last.final_chunk) last = await read();
  assert.equal(last.turn_id, audio.turn_id);
  assert.equal(last.final_audio, true);

  child.stdin.end();
  await until(async () => !(await presence()).face_present, 'face absent after disconnect');
});
