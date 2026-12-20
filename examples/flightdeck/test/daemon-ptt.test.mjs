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
    const envBase = { ...process.env };
    delete envBase.RCON_PORT; delete envBase.RCON_PASSWORD; delete envBase.MC_HOST;
    delete envBase.VOICE_STT_WS_URL;
    const child = spawn(binary, ['--daemon', join(root, 'state'), '127.0.0.1:0'], { env: { ...envBase,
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
    const client = new DeckClient({ origin: endpoint });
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
    async function hudSnapshot() {
      const stream = await fetch(ui.origin + '/api/stream');
      const reader = stream.body.getReader();
      const text = new TextDecoder().decode((await reader.read()).value);
      await reader.cancel();
      return JSON.parse(text.split('\n').find(line => line.startsWith('data:')).slice(5));
    }
    const hudFrame = (await hudSnapshot()).panels['voice.hud'];
    assert.equal(hudFrame.length, 1);
    assert.deepEqual(hudFrame[0].data, { body: 'h_pip', state: 'partial', text: 'Hello', turn: 'fixture', scope: 'daemon_ui' });
    const cleared = await client.request('/api/voice/hud', { method: 'POST',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify({ state: 'clear', text: '', turn: 'fixture' }) });
    assert.equal(cleared.status, 200);
    const clearFrame = (await hudSnapshot()).panels['voice.hud'];
    assert.equal(clearFrame.length, 1);
    assert.equal(clearFrame[0].data.state, 'clear');
    assert.equal(clearFrame[0].data.text, '');
    assert.equal(clearFrame[0].data.scope, 'daemon_ui');
    assert.ok(clearFrame[0].sequence > hudFrame[0].sequence);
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
    const invalid = await fetch(endpoint + '/api/voice/stt', { method: 'POST', headers: { origin: endpoint, 'content-type': 'text/plain' }, body: 'bad' });
    assert.equal(invalid.status, 415);
    // Refuse reconnects before terminating the current socket. The daemon
    // legitimately reconnects to a still-listening adapter.
    accepting = false;
    for (const socket of adapter.clients) socket.terminate();
    await until(async () => !(await client.roster()).status.connected);
    await assert.rejects(client.selectHelper('h_pip'));
    const hud = await fetch(endpoint + '/api/voice/hud', { method: 'POST', headers: { origin: endpoint, 'content-type': 'application/json' }, body: '{"state":"clear"}' });
    assert.equal(hud.status, 503);
    await ui.close(); child.kill(); await once(child, 'exit');
    accepting = true;
    const unconfigured = spawn(binary, ['--daemon', join(root, 'state'), '127.0.0.1:0'], { env: { ...envBase,
      CRAFTMAX_FABRIC_URL: `ws://127.0.0.1:${adapter.address().port}`, ADAPTER_TOKEN_FILE: token,
      CRAFTMAX_MODEL_KEY: '', OPENAI_API_KEY: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
    t.after(() => unconfigured.kill());
    let unconfiguredReady = ''; unconfigured.stderr.resume();
    for await (const chunk of unconfigured.stdout) { unconfiguredReady += chunk; if (unconfiguredReady.includes('\n')) break; }
    const unconfiguredEndpoint = `http://${JSON.parse(unconfiguredReady.split('\n')[0]).listen}`;
    const unconfiguredUI = await launch({ COGLET_DAEMON_URL: unconfiguredEndpoint, COMMAND_DECK_PORT: '0' });
    t.after(() => unconfiguredUI.close());
    const unconfiguredClient = new DeckClient({ origin: unconfiguredEndpoint });
    await unconfiguredClient.selectHelper('h_pip');
    await until(async () => (await unconfiguredClient.roster()).state?.body === 'h_pip');
    const unavailable = await fetch(unconfiguredEndpoint + '/api/voice/stt', { method: 'POST',
      headers: { origin: unconfiguredEndpoint, 'content-type': 'audio/wav' }, body: wav });
    assert.equal(unavailable.status, 503);
    assert.equal((await unavailable.json()).accepted, false);
    assert.equal(uploads, 3, 'missing provider never sends audio');
  });

test('streaming /api/voice/pcm emits live partials directly, steers active work, and delivers RCON HUD',
  { skip: !binary && 'COGLET_BIN required; loopback proof only', timeout: 60000 }, async t => {
    const root = await mkdtemp(join(tmpdir(), 'daemon-pcm-rcon-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const token = join(root, 'token'); await writeFile(token, 'pcm-secret');
    const { WebSocketServer } = createRequire(resolve('driver/package.json'))('ws');
    const adapter = new WebSocketServer({ host: '127.0.0.1', port: 0 });
    await once(adapter, 'listening');
    t.after(() => { for (const s of adapter.clients) s.terminate(); adapter.close(); });
    adapter.on('connection', socket => socket.on('message', raw => {
      const f = JSON.parse(raw);
      if (f.method === 'hello') {
        socket.send(JSON.stringify({ jsonrpc: '2.0', id: f.id, result: { session: 's1', bodies: [{ body: 'h_pip' }] } }));
        socket.send(JSON.stringify({ jsonrpc: '2.0', method: 'mc.state', params: { body: 'h_pip', data: { hp: 20, owner: { player: 'p1', online: true }, capabilities: { ops: ['mc.goto'] } } } }));
      } else {
        socket.send(JSON.stringify({ jsonrpc: '2.0', id: f.id, result: { status: 'done', evidence: {} } }));
      }
    }));
    const rtWs = new WebSocketServer({ host: '127.0.0.1', port: 0 });
    await once(rtWs, 'listening');
    t.after(() => { for (const s of rtWs.clients) s.terminate(); rtWs.close(); });
    rtWs.on('connection', ws => ws.on('message', raw => {
      const m = JSON.parse(raw);
      if (m.type === 'session.update') ws.send(JSON.stringify({ type: 'session.updated' }));
      else if (m.type === 'input_audio_buffer.append') {
        ws.send(JSON.stringify({ type: 'conversation.item.input_audio_transcription.delta', item_id: 'seg1', delta: 'Steer now' }));
      } else if (m.type === 'input_audio_buffer.commit') {
        ws.send(JSON.stringify({ type: 'input_audio_buffer.committed', item_id: 'seg1' }));
        ws.send(JSON.stringify({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'seg1', transcript: 'Steer now' }));
      }
    }));
    const rconCmds = [];
    const { createServer: netServer } = await import('node:net');
    const rconSrv = netServer(sock => {
      let buf = Buffer.alloc(0);
      sock.on('data', chunk => {
        buf = Buffer.concat([buf, chunk]);
        while (buf.length >= 4) {
          const len = buf.readInt32LE(0);
          if (buf.length < 4 + len) break;
          const id = buf.readInt32LE(4), kind = buf.readInt32LE(8);
          const body = buf.subarray(12, 4 + len - 2).toString('utf8');
          buf = buf.subarray(4 + len);
          const reply = (rid, rkind, payload) => {
            const p = Buffer.from(payload, 'utf8');
            const out = Buffer.alloc(14 + p.length);
            out.writeInt32LE(10 + p.length, 0); out.writeInt32LE(rid, 4); out.writeInt32LE(rkind, 8); p.copy(out, 12);
            sock.write(out);
          };
          if (kind === 3) reply(id, 2, '');
          else { rconCmds.push(body); reply(id, 0, 'helper: HUD updated'); }
        }
      });
    });
    await once(rconSrv.listen(0, '127.0.0.1'), 'listening');
    t.after(() => rconSrv.close());
    let releaseFirstPlan;
    const modelSrv = createServer((req, res) => {
      req.resume();
      const respond = () => {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ thought: null, reply: 'Ok.', action: null, disposition: 'done' }) } }], usage: { prompt_tokens: 5, completion_tokens: 5 } }));
      };
      if (!releaseFirstPlan) releaseFirstPlan = respond; else respond();
    });
    await once(modelSrv.listen(0, '127.0.0.1'), 'listening');
    t.after(() => { modelSrv.closeAllConnections(); modelSrv.close(); });
    const init = spawn(binary, ['--init', '--approve-bootstrap', join(root, 'state')], { stdio: 'ignore' });
    assert.equal((await once(init, 'exit'))[0], 0);
    const child = spawn(binary, ['--daemon', join(root, 'state'), '127.0.0.1:0'], { env: { ...process.env,
      CRAFTMAX_FABRIC_URL: `ws://127.0.0.1:${adapter.address().port}`, ADAPTER_TOKEN_FILE: token,
      CRAFTMAX_MODEL_URL: `http://127.0.0.1:${modelSrv.address().port}/v1/chat/completions`,
      CRAFTMAX_MODEL: 'offline-fixture', CRAFTMAX_MODEL_KEY: 'sk-test',
      VOICE_STT_WS_URL: `ws://127.0.0.1:${rtWs.address().port}`,
      RCON_PORT: String(rconSrv.address().port), RCON_PASSWORD: 'pw', MC_HOST: '127.0.0.1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    t.after(() => child.kill());
    let ready = ''; for await (const c of child.stdout) { ready += c; if (ready.includes('\n')) break; }
    const endpoint = `http://${JSON.parse(ready.split('\n')[0]).listen}`;
    const ui = await launch({ COGLET_DAEMON_URL: endpoint, COMMAND_DECK_PORT: '0' });
    t.after(() => ui.close());
    const client = new DeckClient({ origin: endpoint });
    await client.selectHelper('h_pip');
    await client.chat('Start working', undefined, '11111111-1111-1111-1111-111111111111');
    const partials = [];
    const cap = client.capture({ signal: new AbortController().signal, turn: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', onPartial: t => partials.push(t) });
    cap.append(Buffer.alloc(4800, 1).toString('base64'));
    for (let i = 0; i < 40 && !partials.length; i++) await new Promise(r => setTimeout(r, 25));
    assert.deepEqual(partials, ['Steer now']);
    const result = await cap.finish({ t_ptt_press: 1, t_ptt_release: 2 });
    assert.equal(result.accepted, true);
    assert.equal(result.steering, true);
    assert.equal(result.text, 'Steer now');
    releaseFirstPlan?.();
    await new Promise(r => setTimeout(r, 80));
    const listeningIndex = rconCmds.findIndex(c => c.includes('helper hud h_pip --mood listening') && c.includes('Steer now'));
    assert.ok(listeningIndex >= 0, `missing partial HUD: ${rconCmds}`);
    // Selection may clear the idle HUD before capture. Only commands from this
    // capture onward can prove premature clearing or the eventual TTL clear.
    const captureCmds = () => rconCmds.slice(listeningIndex);
    assert.ok(captureCmds().some(c => c === 'helper hud h_pip --mood working 🎙 Steer now'), `missing final HUD: ${rconCmds}`);
    assert.ok(!captureCmds().some(c => c === 'helper hud h_pip --mood idle clear'), `cleared prematurely: ${rconCmds}`);
    for (let i = 0; i < 45 && !captureCmds().some(c => c === 'helper hud h_pip --mood idle clear'); i++) {
      await new Promise(r => setTimeout(r, 100));
    }
    assert.ok(captureCmds().some(c => c === 'helper hud h_pip --mood idle clear'));
  });
