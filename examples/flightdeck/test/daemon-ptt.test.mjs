import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { launch } from '../run.mjs';
import { DeckClient } from '../../macos-ptt/client.mjs';

const binary = process.env.COGLET_BIN;
test('native PTT routes use authenticated selection and one upstream WAV transport/admission',
  { skip: !binary && 'COGLET_BIN required; loopback proof only', timeout: 90000 }, async t => {
    const root = await mkdtemp(join(tmpdir(), 'daemon-ptt-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const token = join(root, 'token'); await writeFile(token, 'ptt-fixture-secret');
    const { WebSocketServer } = createRequire(resolve('driver/package.json'))('ws');
    const adapter = new WebSocketServer({ host: '127.0.0.1', port: 0 });
    await once(adapter, 'listening');
    t.after(() => { for (const socket of adapter.clients) socket.terminate(); adapter.close(); });
    const calls = [];
    let accepting = true;
    adapter.on('connection', socket => { if (!accepting) socket.terminate(); });
    const state = body => ({ body, data: { hp: 20, owner: { player: 'p_owner', online: true }, capabilities: { ops: ['mc.hud', 'mc.stop'] } } });
    adapter.on('connection', socket => socket.on('message', raw => {
      const frame = JSON.parse(raw);
      if (frame.method === 'hello') {
        assert.equal(frame.params.token, 'ptt-fixture-secret');
        socket.send(JSON.stringify({ jsonrpc: '2.0', id: frame.id, result: { session: 'ptt-session', bodies: [{ body: 'h_pip' }, { body: 'h_dot' }] } }));
        for (const body of ['h_pip', 'h_dot']) socket.send(JSON.stringify({ jsonrpc: '2.0', method: 'mc.state', params: state(body) }));
      } else {
        calls.push(frame);
        socket.send(JSON.stringify({ jsonrpc: '2.0', id: frame.id, result: { status: 'done', evidence: { fixture: true } } }));
      }
    }));
    let uploads = 0, release;
    const provider = createServer(async (req, res) => {
      const chunks = []; for await (const chunk of req) chunks.push(chunk);
      if (req.url === '/v1/audio/transcriptions') {
        uploads++;
        assert.equal(req.headers.authorization, 'Bearer ptt-model-secret');
        assert.match(req.headers['content-type'], /multipart\/form-data/);
        assert.ok(Buffer.concat(chunks).includes(Buffer.from('RIFF')));
        const send = () => { res.setHeader('content-type', 'application/json'); res.end('{"text":"Hello from WAV"}'); };
        if (uploads >= 2) release = send; else send();
      } else {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ thought: null, reply: 'Hello.', action: null, disposition: 'done' }) } }], usage: { prompt_tokens: 10, completion_tokens: 10 } }));
      }
    });
    await once(provider.listen(0, '127.0.0.1'), 'listening');
    t.after(() => { provider.closeAllConnections(); provider.close(); });
    const init = spawn(binary, ['--init', '--approve-bootstrap', join(root, 'state')], { stdio: 'ignore' });
    assert.equal((await once(init, 'exit'))[0], 0);
    const child = spawn(binary, ['--daemon', join(root, 'state'), '127.0.0.1:0'], { env: { ...process.env,
      CRAFTMAX_FABRIC_URL: `ws://127.0.0.1:${adapter.address().port}`, ADAPTER_TOKEN_FILE: token,
      CRAFTMAX_MODEL_URL: `http://127.0.0.1:${provider.address().port}/v1/chat/completions`,
      CRAFTMAX_MODEL: 'offline-fixture', CRAFTMAX_MODEL_KEY: 'ptt-model-secret' }, stdio: ['ignore', 'pipe', 'pipe'] });
    t.after(() => child.kill());
    let ready = '', errors = ''; child.stderr.on('data', chunk => errors += chunk);
    for await (const chunk of child.stdout) { ready += chunk; if (ready.includes('\n')) break; }
    assert.ok(ready, errors);
    const endpoint = `http://${JSON.parse(ready.split('\n')[0]).listen}`;
    const ui = await launch({ COGLET_DAEMON_URL: endpoint, COMMAND_DECK_PORT: '0' });
    t.after(() => ui.close());
    const client = new DeckClient({ origin: ui.origin });
    const until = async fn => { const end = Date.now() + 15000; while (true) { const value = await fn(); if (value) return value; if (Date.now() > end) throw Error('native PTT deadline'); await new Promise(resolve => setTimeout(resolve, 20)); } };
    assert.equal((await client.roster()).status.connected, true);
    await assert.rejects(client.selectHelper('h_missing'));
    assert.equal((await client.selectHelper('h_pip')).body, 'h_pip');
    assert.equal((await client.roster()).state.body, 'h_pip');
    for (const socket of adapter.clients) socket.send(JSON.stringify({ jsonrpc: '2.0', method: 'mc.state', params: state('h_dot') }));
    assert.equal((await client.roster()).state.body, 'h_pip');
    const hudResponse = await client.request('/api/voice/hud', { method: 'POST',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify({ state: 'partial', text: 'Hello', turn: 'fixture', t_ptt_press: 1765871684123.456 }) });
    assert.equal(hudResponse.status, 200);
    assert.deepEqual(await hudResponse.json(), { ok: true, scope: 'daemon_ui', in_game: false });
    assert.equal(calls.some(frame => frame.method === 'mc.hud'), false, 'no invented adapter operation');
    const chat = await client.chat('Hello from native ASR', undefined, '11111111-1111-1111-1111-111111111111', { t_ptt_press: 1, t_ptt_release: 2 });
    assert.equal(chat.accepted, true);
    await until(async () => !(await client.roster()).status.busy);
    const wav = Buffer.alloc(48); wav.write('RIFF'); wav.writeUInt32LE(40, 4); wav.write('WAVEfmt ', 8);
    wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(24000, 24);
    wav.writeUInt32LE(48000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(4, 40);
    const transcription = await client.transcribe(wav, undefined, '22222222-2222-2222-2222-222222222222');
    assert.equal(transcription.accepted, true); assert.equal(transcription.text, 'Hello from WAV'); assert.equal(uploads, 1);
    await until(async () => !(await client.roster()).status.busy);
    await assert.rejects(client.transcribe(wav, undefined, '22222222-2222-2222-2222-222222222222'));
    assert.equal(uploads, 1, 'an admitted voice turn cannot repeat provider transport');
    const stream = await fetch(ui.origin + '/api/stream');
    const reader = stream.body.getReader();
    const snapshotText = new TextDecoder().decode((await reader.read()).value);
    const snapshot = JSON.parse(snapshotText.split('\n').find(line => line.startsWith('data:')).slice(5));
    assert.deepEqual(snapshot.retention, { per_panel: 128, scope: 'daemon_process' });
    assert.ok(snapshot.sequence > 0);
    for (const panel of ['memory', 'build-plan', 'spend', 'chat']) assert.ok(Array.isArray(snapshot.panels[panel]));
    assert.ok(snapshot.panels.chat.some(frame => frame.data.text === 'Hello from WAV'));
    await reader.cancel();
    const pending = client.transcribe(wav, undefined, '33333333-3333-3333-3333-333333333333');
    const refused = assert.rejects(pending);
    await until(() => release); await client.selectHelper('h_dot'); release(); await refused;
    assert.equal(uploads, 2);
    assert.equal((await client.roster()).chat.filter(row => row.text === 'Hello from WAV').length, 1);
    release = undefined;
    const paused = assert.rejects(client.transcribe(wav, undefined, '44444444-4444-4444-4444-444444444444'));
    await until(() => release);
    const pause = await fetch(ui.origin + '/api/command', { method: 'POST', headers: { origin: ui.origin, 'content-type': 'application/json' },
      body: JSON.stringify({ op: 'pause', turn: '55555555555555555555555555555555', body: 'h_dot' }) });
    assert.equal(pause.status, 200); release(); await paused;
    assert.equal(uploads, 3);
    assert.equal((await client.roster()).chat.filter(row => row.text === 'Hello from WAV').length, 1);
    const invalid = await fetch(ui.origin + '/api/voice/stt', { method: 'POST', headers: { origin: ui.origin, 'content-type': 'text/plain' }, body: 'bad' });
    assert.equal(invalid.status, 415);
    // Refuse reconnects before terminating the current socket. The daemon
    // legitimately reconnects to a still-listening adapter.
    accepting = false;
    for (const socket of adapter.clients) socket.terminate();
    await until(async () => !(await client.roster()).status.connected);
    await assert.rejects(client.selectHelper('h_pip'));
    const hud = await fetch(ui.origin + '/api/voice/hud', { method: 'POST', headers: { origin: ui.origin, 'content-type': 'application/json' }, body: '{"state":"clear"}' });
    assert.equal(hud.status, 503);
    await ui.close(); child.kill(); await once(child, 'exit');
    accepting = true;
    const unconfigured = spawn(binary, ['--daemon', join(root, 'state'), '127.0.0.1:0'], { env: { ...process.env,
      CRAFTMAX_FABRIC_URL: `ws://127.0.0.1:${adapter.address().port}`, ADAPTER_TOKEN_FILE: token,
      CRAFTMAX_MODEL_KEY: '', OPENAI_API_KEY: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
    t.after(() => unconfigured.kill());
    let unconfiguredReady = ''; unconfigured.stderr.resume();
    for await (const chunk of unconfigured.stdout) { unconfiguredReady += chunk; if (unconfiguredReady.includes('\n')) break; }
    const unconfiguredUI = await launch({ COGLET_DAEMON_URL: `http://${JSON.parse(unconfiguredReady.split('\n')[0]).listen}`, COMMAND_DECK_PORT: '0' });
    t.after(() => unconfiguredUI.close());
    const unconfiguredClient = new DeckClient({ origin: unconfiguredUI.origin });
    await unconfiguredClient.selectHelper('h_pip');
    await until(async () => (await unconfiguredClient.roster()).state?.body === 'h_pip');
    const unavailable = await fetch(unconfiguredUI.origin + '/api/voice/stt', { method: 'POST',
      headers: { origin: unconfiguredUI.origin, 'content-type': 'audio/wav' }, body: wav });
    assert.equal(unavailable.status, 503);
    assert.equal((await unavailable.json()).accepted, false);
    assert.equal(uploads, 3, 'missing provider never sends audio');
  });
