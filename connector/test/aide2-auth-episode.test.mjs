import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { WebSocketServer } from 'ws';
import { deriveOtelTraceId } from '@softmax-universe/traces-sdk/otel';
import { Connector } from '../index.mjs';
import { Aide2Bridge, parseHelloEpisode } from '../aide2.mjs';
import { WireLog } from '../wire-log.mjs';
import { WireLogTracesShipper } from '../traces-shipper.mjs';
import { endpoint, until, bodyId } from './endpoint.mjs';

async function createAuthRelay(t, { acceptTokens, episode } = {}) {
  const wss = new WebSocketServer({
    host: '127.0.0.1',
    port: 0,
    handleProtocols: protocols => protocols.has('aide.2') ? 'aide.2' : false,
  });
  await once(wss, 'listening');
  const state = {
    wss,
    platformURL: `http://127.0.0.1:${wss.address().port}`,
    accepted: new Set(acceptTokens),
    receivedTokens: [],
    episode,
    connections: 0,
    helloCount: 0,
    ws: null,
  };
  wss.on('connection', ws => {
    state.ws = ws;
    state.connections += 1;
    ws.once('message', raw => {
      const auth = JSON.parse(raw.toString('utf8'));
      const token = auth?.auth?.token;
      state.receivedTokens.push(token);
      if (!state.accepted.has(token)) {
        ws.close(1008, 'unauthorized');
        return;
      }
      ws.send(JSON.stringify({ binding: { frontend_id: 'front-1', version: '2', max_message_bytes: 1_048_576 } }));
      ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'aide.presence', params: { present: true } }));
      ws.on('message', data => {
        const msg = JSON.parse(data.toString('utf8'));
        if (msg.method === 'hello') {
          state.helloCount += 1;
          ws.send(JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            result: {
              chat: { thread: 'thread-ep-1', busy: false },
              ...(state.episode !== undefined ? { episode: state.episode } : {}),
            },
          }));
        }
      });
    });
  });
  t.after(async () => {
    for (const ws of wss.clients) ws.terminate();
    await new Promise(resolve => wss.close(resolve));
  });
  return state;
}

test('Aide2Bridge dynamic async credential refreshes on 1008 unauthorized close and reconnect', async t => {
  const e = await endpoint(t);
  const relay = await createAuthRelay(t, { acceptTokens: ['fresh-token-v2'] });
  const c = new Connector({ servers: [e.config], minIntervalMs: 1, random: () => 0 });

  const calls = [];
  let activeToken = 'expired-token-v1';
  const bridge = new Aide2Bridge({
    connector: c,
    platformURL: relay.platformURL,
    workspaceId: 'ws-refresh',
    credential: async ({ forceRefresh }) => {
      calls.push({ forceRefresh });
      if (forceRefresh) activeToken = 'fresh-token-v2';
      return activeToken;
    },
    reconnectMs: 20,
    timeoutMs: 1000,
    maxAuthRetries: 3,
  });
  const statuses = [];
  bridge.on('status', s => statuses.push(s));
  t.after(() => bridge.stop());

  bridge.start();
  await until(() => bridge.ready);

  assert.deepEqual(relay.receivedTokens, ['expired-token-v1', 'fresh-token-v2']);
  assert.deepEqual(calls, [{ forceRefresh: false }, { forceRefresh: true }]);
  assert.ok(statuses.some(s => s.state === 'auth-refresh' && s.code === 1008));

  // Subsequent normal disconnect picks up proactively rotated token without forceRefresh.
  activeToken = 'rotated-token-v3';
  relay.accepted.add('rotated-token-v3');
  relay.ws.terminate();
  await until(() => relay.connections === 3 && bridge.ready);
  assert.equal(relay.receivedTokens.at(-1), 'rotated-token-v3');
  assert.equal(calls.at(-1).forceRefresh, false);
});

test('Aide2Bridge recovers when first dynamic credential callback throws or rejects', async t => {
  const e = await endpoint(t);
  const relay = await createAuthRelay(t, { acceptTokens: ['recovered-token'] });
  const c = new Connector({ servers: [e.config], minIntervalMs: 1, random: () => 0 });

  let attempts = 0;
  const bridge = new Aide2Bridge({
    connector: c,
    platformURL: relay.platformURL,
    workspaceId: 'ws-first-fail',
    credential: async ({ forceRefresh }) => {
      attempts += 1;
      if (attempts === 1) throw new Error('temporary oauth refresh outage');
      assert.equal(forceRefresh, true);
      return 'recovered-token';
    },
    reconnectMs: 15,
    timeoutMs: 1000,
    maxAuthRetries: 3,
  });
  t.after(() => bridge.stop());

  bridge.start();
  await until(() => bridge.ready);
  assert.equal(attempts, 2);
  assert.deepEqual(relay.receivedTokens, ['recovered-token']);
});

test('Aide2Bridge dynamic credential fails closed after maxAuthRetries without leaking token', async t => {
  const e = await endpoint(t);
  const relay = await createAuthRelay(t, { acceptTokens: ['never-issued'] });
  const c = new Connector({ servers: [e.config], minIntervalMs: 1, random: () => 0 });

  const secret = 'super-secret-oauth-token-xyz';
  const statuses = [];
  const bridge = new Aide2Bridge({
    connector: c,
    platformURL: relay.platformURL,
    workspaceId: 'ws-refused',
    credential: async () => secret,
    reconnectMs: 15,
    timeoutMs: 1000,
    maxAuthRetries: 2,
  });
  bridge.on('status', s => statuses.push(s));
  t.after(() => bridge.stop());

  bridge.start();
  await until(() => statuses.some(s => s.state === 'refused'));

  assert.equal(bridge.running, false);
  assert.equal(relay.connections, 3);
  assert.equal(JSON.stringify(statuses).includes(secret), false);
});

test('Aide2Bridge rejects both token and credential, and validates parseHelloEpisode', () => {
  const dummy = { routes: new Map(), act: () => {}, on: () => {}, off: () => {}, start: () => {}, stop: () => {} };
  assert.throws(() => new Aide2Bridge({
    connector: dummy,
    platformURL: 'http://127.0.0.1:1234',
    workspaceId: 'ws-1',
    token: 'a',
    credential: async () => 'b',
  }), /not both/);

  const derived = parseHelloEpisode({ appId: 'aide-app', traceId: 'tr_12345' });
  assert.equal(derived.appId, 'aide-app');
  assert.equal(derived.traceId, 'tr_12345');
  assert.equal(derived.otelTraceId, deriveOtelTraceId('tr_12345'));

  const nullOtel = parseHelloEpisode({ appId: 'aide-app', traceId: 'tr_12345', otelTraceId: null });
  assert.deepEqual(nullOtel, derived);

  const explicit = parseHelloEpisode({
    appId: 'aide-app',
    traceId: 'tr_12345',
    otelTraceId: '0123456789abcdef0123456789abcdef',
  });
  assert.equal(explicit.otelTraceId, '0123456789abcdef0123456789abcdef');

  for (const bad of [
    undefined,
    null,
    'not-an-object',
    [],
    { appId: '', traceId: 'tr_1' },
    { appId: 'app', traceId: 'tr 1' },
    { appId: 'app', traceId: 'tr_1', otelTraceId: '0'.repeat(32) },
    { appId: 'app', traceId: 'tr_1', otelTraceId: 'NOTHEX' },
    { appId: 'app', traceId: 'tr_1', otelTraceId: '' },
    { appId: 'app', traceId: 'tr_1', otelTraceId: 12345 },
  ]) {
    assert.equal(parseHelloEpisode(bad), null);
  }
});

test('Aide2Bridge honors hello.result.episode and correlates WireLogTracesShipper events', async t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'aide2-episode-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const wireLogPath = path.join(dir, 'wire.jsonl');
  const wireLog = new WireLog(wireLogPath);
  t.after(() => wireLog.close());

  const e = await endpoint(t);
  const episode = {
    appId: 'cogent-mc-app',
    traceId: 'ep_aide_987654',
    otelTraceId: 'abcdef0123456789abcdef0123456789',
  };
  const relay = await createAuthRelay(t, { acceptTokens: ['tok-ep'], episode });
  const c = new Connector({ servers: [e.config], wireLog, minIntervalMs: 1, random: () => 0 });

  const shippedBatches = [];
  const shipper = new WireLogTracesShipper({
    wireLogPath,
    sink: {
      pending: [],
      record(ev) { this.pending.push(ev); return true; },
      async flush() {
        shippedBatches.push(...this.pending);
        this.pending = [];
        return { accepted: shippedBatches.length, deduplicated: 0, traceIds: [episode.traceId], objectKeys: [], batches: [] };
      },
    },
  });

  const observedEpisodes = [];
  const bridge = new Aide2Bridge({
    connector: c,
    platformURL: relay.platformURL,
    workspaceId: 'ws-ep',
    credential: async () => 'tok-ep',
    reconnectMs: 20,
    timeoutMs: 1000,
    onEpisode: ep => observedEpisodes.push(ep),
  });
  const unbind = shipper.bindBridge(bridge);
  t.after(() => { unbind(); bridge.stop(); });

  bridge.start();
  await until(() => bridge.ready && c.routes.has(bodyId(1)));
  assert.deepEqual(bridge.episode, episode);
  assert.deepEqual(observedEpisodes, [episode]);
  assert.deepEqual(shipper.episode, episode);

  const out = await c.act('mc.stop', bodyId(1));
  assert.equal(out.source, 'adapter');

  const res = await shipper.shipOnce();
  assert.ok(res.shipped >= 4);
  assert.ok(shippedBatches.every(ev =>
    ev.appId === episode.appId
    && ev.traceId === episode.traceId
    && ev.otelTraceId === episode.otelTraceId,
  ));

  // Disconnect / episode-less reconnect clears active episode on both bridge and shipper.
  relay.episode = undefined;
  relay.ws.terminate();
  await until(() => relay.connections === 2 && bridge.ready);
  assert.equal(bridge.episode, null);
  assert.equal(shipper.episode, null);
});

test('Aide2Bridge treats otelTraceId: null as absent and ignores malformed hello.result.episode without failing hello', async t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'aide2-episode-malformed-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const wireLogPath = path.join(dir, 'wire.jsonl');

  const e = await endpoint(t, { bodies: [] });
  const relay = await createAuthRelay(t, {
    acceptTokens: ['tok-ep'],
    episode: { appId: 'cogent-mc-app', traceId: 'ep_null_otel', otelTraceId: null },
  });
  const c = new Connector({ servers: [e.config], minIntervalMs: 1, random: () => 0 });
  const shipper = new WireLogTracesShipper({
    wireLogPath,
    sink: { record: () => true, flush: async () => ({ accepted: 0, deduplicated: 0, traceIds: [], objectKeys: [], batches: [] }) },
  });

  const observedEpisodes = [];
  const statuses = [];
  const bridge = new Aide2Bridge({
    connector: c,
    platformURL: relay.platformURL,
    workspaceId: 'ws-ep-tolerant',
    credential: async () => 'tok-ep',
    reconnectMs: 20,
    timeoutMs: 1000,
    onEpisode: ep => observedEpisodes.push(ep),
  });
  bridge.on('status', s => statuses.push(s));
  const unbind = shipper.bindBridge(bridge);
  t.after(() => { unbind(); bridge.stop(); });

  bridge.start();
  await until(() => bridge.ready && e.latest !== null && relay.helloCount === 1);

  const expectedEpisode = {
    appId: 'cogent-mc-app',
    traceId: 'ep_null_otel',
    otelTraceId: deriveOtelTraceId('ep_null_otel'),
  };
  assert.deepEqual(bridge.episode, expectedEpisode);
  assert.deepEqual(shipper.episode, expectedEpisode);
  assert.equal(relay.connections, 1);

  // Trigger a same-connection re-hello returning malformed episode metadata (all-zero otelTraceId).
  // Handshake must still succeed and clear the previous episode binding.
  relay.episode = { appId: 'cogent-mc-app', traceId: 'ep_bad', otelTraceId: '0'.repeat(32) };
  e.announce(e.latest, bodyId(1));
  await until(() => relay.helloCount === 2 && bridge.ready && c.routes.has(bodyId(1)));

  assert.equal(relay.connections, 1);
  assert.equal(bridge.episode, null);
  assert.equal(shipper.episode, null);
  assert.deepEqual(observedEpisodes, [expectedEpisode, null]);
  assert.equal(statuses.some(s => s.state === 'registration-failed'), false);

  // Fresh connection whose initial hello returns a non-object episode also succeeds without episode.
  relay.episode = 'malformed-episode';
  relay.ws.terminate();
  await until(() => relay.connections === 2 && relay.helloCount === 3 && bridge.ready);
  assert.equal(bridge.episode, null);
  assert.equal(shipper.episode, null);
  assert.equal(statuses.some(s => s.state === 'registration-failed'), false);
});
