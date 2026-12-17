import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { launch } from '../run.mjs';
import { CogletDaemon } from '../coglet-host.mjs';
import { mountDaemonVoice } from '../duplex-ui.mjs';
import { daemonHandler, daemonHTML, mountDaemonDeck } from '../coglet-router.mjs';

async function fixture(t) {
  const requests = [], streams = new Set();
  let refuseNext = false;
  const daemon = createServer(async (req, res) => {
    let body = ''; for await (const chunk of req) body += chunk;
    requests.push({ path: req.url, headers: req.headers, body });
    if (req.url === '/api/stream') {
      streams.add(res); res.on('close', () => streams.delete(res));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write('event: snapshot\ndata: {"mode":"resident","pid":123}\n\n');
    } else {
      const refused = refuseNext; refuseNext = false;
      res.writeHead(refused ? 400 : 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(refused ? { ok: false, error: 'busy' } : { ok: true, result: { accepted: true } }));
    }
  });
  await once(daemon.listen(0, '127.0.0.1'), 'listening');
  const endpoint = `http://127.0.0.1:${daemon.address().port}`;
  const ui = await launch({ COGLET_DAEMON_URL: endpoint, COMMAND_DECK_PORT: '0' });
  t.after(async () => { await ui.close(); daemon.closeAllConnections(); await new Promise(resolve => daemon.close(resolve)); });
  return { ...ui, endpoint, requests, refuse() { refuseNext = true; }, emit(type, data) {
    for (const stream of streams) stream.write(`event: ${type}\ndata: ${JSON.stringify({ type, data })}\n\n`);
  } };
}
function browser(html, origin, signal) {
  const nodes = new Map(), events = {}, pending = [];
  const node = id => { if (!nodes.has(id)) nodes.set(id, { textContent: '', value: '', handlers: {},
    addEventListener(type, fn) { this.handlers[type] = fn; } }); return nodes.get(id); };
  let source;
  class EventSource {
    constructor(path) { source = this; this.listeners = {}; this.abort = new AbortController();
      pending.push((async () => {
        const response = await fetch(origin + path, { signal: AbortSignal.any([signal, this.abort.signal]) });
        this.listeners.open?.({}); let text = '';
        for await (const chunk of response.body) {
          text += new TextDecoder().decode(chunk); let end;
          while ((end = text.indexOf('\n\n')) >= 0) {
            const frame = text.slice(0, end); text = text.slice(end + 2);
            const type = /^event: (.*)$/m.exec(frame)?.[1], data = /^data: (.*)$/m.exec(frame)?.[1];
            this.listeners[type]?.({ data });
          }
        }
      })().catch(() => {}));
    }
    addEventListener(type, fn) { this.listeners[type] = fn; }
    close() { this.abort.abort(); }
  }
  const posts = [];
  const window = { EventSource, crypto: { randomUUID }, addEventListener(type, fn) { events[type] = fn; } };
  vm.runInNewContext(/<script>([\s\S]*)<\/script>/.exec(html)[1], { window,
    document: { getElementById: node }, fetch: async (path, options) => {
      posts.push(JSON.parse(options.body)); return fetch(origin + path, options);
    } });
  return { node, posts, source, pending, dispose: () => events.pagehide() };
}
async function until(predicate) {
  const deadline = Date.now() + 2000;
  while (!predicate()) { if (Date.now() > deadline) throw Error('condition timed out'); await new Promise(resolve => setImmediate(resolve)); }
}

test('served Flightdeck renders live daemon SSE only, forwards inputs once, and owns no work', { timeout: 8000 }, async t => {
  const f = await fixture(t);
  const html = await (await fetch(f.origin)).text();
  assert.doesNotMatch(html, /api\.openai|llm\.complete|setInterval|setTimeout|\/api\/voice|prewarm|watchdog/i);
  const h = browser(html, f.origin, t.signal); t.after(() => h.dispose());
  await until(() => h.node('daemon').textContent.includes('resident'));
  for (const key of ['chat', 'memory', 'build-plan', 'spend']) assert.match(h.node(key).textContent, /Unknown/);
  const action = { capability: 'face.say', args: { text: '<img src=x>daemon reply' } };
  f.emit('action', action); f.emit('memory', { capability: 'memory.command', args: { fact: 'Remember oak' } });
  f.emit('build-plan', { capability: 'product.report', args: { phase: 'foundation' } });
  f.emit('spend', { usage: { input_tokens: 12 }, cost_usd: null });
  await until(() => h.node('spend').textContent.includes('input_tokens'));
  assert.equal(h.node('chat').textContent, action.args.text);
  assert.match(h.node('memory').textContent, /Remember oak/);
  assert.match(h.node('build-plan').textContent, /foundation/);
  assert.match(h.node('spend').textContent, /"cost_usd": null/);
  assert.equal(h.posts.length, 0, 'events never initiate model, receipt, poll or orchestration requests');
  h.node('input').value = 'build something'; h.node('input-kind').value = 'chat';
  h.node('chat-form').handlers.submit({ preventDefault() {} });
  await until(() => h.node('admission').textContent.includes('accepted'));
  assert.equal(h.posts.length, 1); assert.equal(h.posts[0].op, 'chat');
  assert.match(h.posts[0].turn, /^[a-f0-9]{32}$/);
  assert.equal(h.node('chat').textContent, action.args.text, 'no optimistic chat/history synthesis');
  h.node('body').value = 'h_pip'; await h.node('stop').handlers.click();
  assert.equal(h.posts[1].op, 'stop'); assert.equal(h.posts[1].body, 'h_pip');
  f.emit('stream.gap', { resync: true });
  await until(() => /gap/.test(h.node('connection').textContent));
  assert.match(h.node('connection').textContent, /incomplete/);
  const commands = f.requests.filter(r => r.path === '/api/command');
  assert.equal(commands.length, 2); assert.deepEqual(JSON.parse(commands[0].body), h.posts[0]);
  assert.equal(commands[0].headers.origin, undefined);
  assert.equal(commands[0].headers.host, new URL(f.endpoint).host);
});

test('refused replacement preserves admitted steering turn and PTT captures release', async t => {
  const f = await fixture(t);
  const h = browser(await (await fetch(f.origin)).text(), f.origin, t.signal);
  t.after(() => h.dispose());
  h.node('input-kind').value = 'chat'; h.node('input').value = 'A';
  h.node('chat-form').handlers.submit({ preventDefault() {} });
  await until(() => h.node('admission').textContent.includes('accepted'));
  const admitted = h.posts[0].turn;
  f.refuse(); h.node('input').value = 'B';
  h.node('chat-form').handlers.submit({ preventDefault() {} });
  await until(() => h.node('admission').textContent.includes('busy'));
  h.node('input-kind').value = 'steer'; h.node('input').value = 'adjust A';
  h.node('chat-form').handlers.submit({ preventDefault() {} });
  await until(() => h.posts.length === 3);
  assert.notEqual(h.posts[1].turn, admitted);
  assert.equal(h.posts[2].turn, admitted);
  let captured;
  h.node('ptt').setPointerCapture = id => { captured = id; };
  h.node('ptt').handlers.pointerdown({ pointerId: 7 });
  assert.equal(captured, 7);
  assert.equal(typeof h.node('ptt').handlers.lostpointercapture, 'function');
  h.node('ptt').handlers.lostpointercapture();
});

test('transport rejects foreign origins, oversized commands and unsupported legacy routes', async t => {
  const f = await fixture(t);
  assert.equal((await fetch(f.origin + '/api/command', { method: 'POST', headers: { origin: 'https://foreign.test' } })).status, 403);
  assert.equal((await fetch(f.origin + '/api/chat', { method: 'POST' })).status, 415);
  assert.equal((await fetch(f.origin + '/api/command', { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'x'.repeat(32769) })).status, 413);
  assert.equal(f.requests.length, 0);
  for (const endpoint of ['https://127.0.0.1:1', 'http://example.com', 'http://localhost:1', 'http://127.0.0.1:1/path', 'http://x:y@127.0.0.1:1'])
    assert.throws(() => new CogletDaemon(endpoint));
  await assert.rejects(launch({}), /COGLET_DAEMON_URL required/);
});

test('PTT/continuous voice forwards only final transcripts; cancel and late events do not dispatch', async () => {
  const sent = [], utterances = []; let recognition;
  class Recognition { constructor() { recognition = this; } start() {} stop() {} abort() {} }
  const voice = mountDaemonVoice({ window: { SpeechRecognition: Recognition,
    speechSynthesis: { cancel() {}, speak: value => utterances.push(value) },
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } } },
    display() {}, onTranscript: text => sent.push(text) });
  voice.start();
  recognition.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: 'partial' }], { isFinal: false })] });
  assert.deepEqual(sent, []);
  recognition.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: 'final' }], { isFinal: true })] });
  assert.deepEqual(sent, ['final']); voice.stop(); voice.cancel();
  recognition.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: 'late' }], { isFinal: true })] });
  assert.deepEqual(sent, ['final']); voice.start(true); assert.equal(recognition.continuous, true);
  voice.reply({ text: 'Daemon speech' }); assert.equal(utterances[0].text, 'Daemon speech');
});

test('malformed request targets return 400 without escaping the handler', async () => {
  let status, ended = false;
  const handler = daemonHandler({}, { origin: 'http://127.0.0.1:1234', html: '' });
  await handler({ url: '//[', headers: {} }, {
    writeHead(value) { status = value; }, end() { ended = true; }
  });
  assert.equal(status, 400); assert.equal(ended, true);
});

test('reordered admissions cannot replace the latest accepted steering turn', async () => {
  const nodes = new Map(), pending = [], posts = [];
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, { value: '', textContent: '', handlers: {},
      addEventListener(type, fn) { this.handlers[type] = fn; } });
    return nodes.get(id);
  };
  const { stream } = mountDaemonDeck({
    window: { crypto: { randomUUID }, addEventListener() {},
      EventSource: class { addEventListener() {} close() {} } },
    document: { getElementById: node },
    fetch: async (_, options) => { posts.push(JSON.parse(options.body));
      return new Promise(resolve => pending.push(() => resolve({ ok: true, json: async () => ({ ok: true }) }))); },
    mountVoice: () => ({ cancel() {} })
  });
  const submit = text => {
    node('input').value = text;
    node('chat-form').handlers.submit({ preventDefault() {} });
  };
  node('input-kind').value = 'chat'; submit('A'); submit('B');
  pending[1](); await new Promise(resolve => setImmediate(resolve));
  pending[0](); await new Promise(resolve => setImmediate(resolve));
  node('input-kind').value = 'steer'; submit('adjust B');
  assert.equal(posts[2].turn, posts[1].turn);
  pending[2](); stream.close();
});

test('every literal DOM ID referenced across router and UI modules exists in daemonHTML', () => {
  const html = daemonHTML(mountDaemonVoice);
  const declared = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
  for (const rel of ['../coglet-router.mjs', '../ui/telemetry.mjs', '../ui/views.mjs', '../ui/coglets.mjs']) {
    const src = readFileSync(new URL(rel, import.meta.url), 'utf8');
    for (const m of src.matchAll(/(?:\$|node)\('([a-z0-9-]+)'\)/g)) {
      assert.ok(declared.has(m[1]), `missing id="${m[1]}" in daemonHTML (referenced in ${rel})`);
    }
  }
});

test('live daemon busy correlation auto-routes default chat composer submissions to steer and clears on completion', async t => {
  const f = await fixture(t);
  const h = browser(await (await fetch(f.origin)).text(), f.origin, t.signal);
  t.after(() => h.dispose());
  await until(() => h.node('daemon').textContent.includes('resident'));
  const liveTurn = 'abcdef0123456789abcdef0123456789';
  f.emit('coglet.state', {
    coglets: [{ name: 'product', health: 'healthy', available: true, errors: 0 }],
    deck: { paused: false, pip_state: { busy: true, active_correlation: liveTurn, goal: 'Fly around me' }, intentions: [], errors: [] },
  });
  await until(() => h.node('hud-goal').textContent.includes('Fly around me'));
  h.node('input-kind').value = 'chat';
  h.node('input').value = 'make the circle wider';
  h.node('chat-form').handlers.submit({ preventDefault() {} });
  await until(() => h.posts.length === 1);
  assert.equal(h.posts[0].op, 'steer');
  assert.equal(h.posts[0].turn, liveTurn);
  f.emit('build-plan', { capability: 'product.report', args: { mission: liveTurn, status: 'done', progress: { done: 4, total: 4, phase: 'done' } } });
  await until(() => h.node('hud-phase').textContent === 'done');
  h.node('input').value = 'now build a bench';
  h.node('chat-form').handlers.submit({ preventDefault() {} });
  await until(() => h.posts.length === 2);
  assert.equal(h.posts[1].op, 'chat');
  assert.notEqual(h.posts[1].turn, liveTurn);
});
