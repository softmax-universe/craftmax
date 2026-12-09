import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';

import { setTimeout as delay } from 'node:timers/promises';
import { Connector } from '../../connector/index.mjs';
import { Aide2Bridge, registrationDigest } from '../../connector/aide2.mjs';
const { WebSocketServer } = createRequire(new URL('../../connector/package.json', import.meta.url))('ws');
export async function until(predicate, timeout = 20000) {
  const end = performance.now() + timeout;
  while (performance.now() < end) { const result = await predicate(); if (result) return result; await delay(5); }
  throw Error('Timed out waiting for live discovery/receipt');
}

// Standard frontend attachment only. Policy, Speaker and telemetry belong to
// the separately provisioned harness; no private implementation loads here.
export function attachEndpoint({ serverConfig, platformURL, workspaceId, token, body, player }) {
  const connector = new Connector({ servers: [serverConfig] });
  const bridge = new Aide2Bridge({ connector, platformURL, workspaceId, token, chatBody: body, chatOwner: player });
  bridge.start();
  return { bridge, connector, close() { bridge.stop(); connector.stop(); } };
}

// Public protocol-only reference stub. Both adapter modes use the production
// Connector + Aide2Bridge over WS; this does not emulate a model or builder.
export async function createSession({ offline = false, serverConfig, body, player, port = 0, handler, discoveryTimeout = 20000, onWire = () => {} } = {}) {
  const s = new EventEmitter();
  Object.assign(s, { latest: new Map(), receipts: [], registration: null,
    metrics: { registration_changed: 0, builder_wakes: 0, disconnects: 0, senses: 0 }, pending: new Map() });
  const server = createServer((req, res) => {

    if (handler) handler(req, res);
    else { res.writeHead(404); res.end(); }
  });
  await once(server.listen(port, '127.0.0.1'), 'listening');
  const url = `http://127.0.0.1:${server.address().port}`;
  s.url = url;
  const token = randomUUID(), workspace = randomUUID();
  let bridge, connector, backend, fixture, closed = false;
  const finish = m => {
    const p = s.pending.get(m.id); if (!p) return;
    clearTimeout(p.timer); s.pending.delete(m.id);
    m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result);
  };
  const reading = params => {
    if (params.sensor !== 'mc_state' || !params.value?.bodies) return;
    s.latest.clear();
    for (const state of params.value.bodies) s.latest.set(state.body, state);
    s.metrics.senses++; s.emit('sense', params);
  };
  s.close = async () => {
    if (closed) return; closed = true;
    bridge?.stop(); connector?.stop();
    for (const p of s.pending.values()) { clearTimeout(p.timer); p.reject(Error('Session closed')); }
    s.pending.clear();
    await backend?.close();
    if (fixture) { for (const ws of fixture.clients) ws.terminate(); await new Promise(r => fixture.close(r)); }
    server.closeAllConnections(); await new Promise(r => server.close(r));
  };
  try {
    {
      fixture = new WebSocketServer({ server, handleProtocols: protocols => protocols.has('aide.2') ? 'aide.2' : false });
      fixture.on('connection', (ws, req) => {
        if (s.socket || req.url !== `/v2/workspaces/${workspace}/aide/2/frontend`) return ws.close(1008);
        ws.once('message', data => {
          if (JSON.parse(data).auth?.token !== token) return ws.close(1008);
          s.socket = ws;
          ws.send(JSON.stringify({ binding: { version: '2', max_message_bytes: 1048576 } }));
          ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'aide.presence', params: { present: true } }));
          ws.on('message', data => {
            const m = JSON.parse(data);
            if (m.method === 'hello') {
              const digest = registrationDigest(m.params);
              if (s.registration && digest !== registrationDigest(s.registration)) s.metrics.registration_changed++;
              s.registration = m.params;
              ws.send(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { chat: { thread: 'offline' } } }));
            } else if (m.method === 'sense') reading(m.params);
            else if (!m.method) finish(m);
          });
        });
      });
      s.call = (method, params) => new Promise((resolve, reject) => {
        const id = randomUUID(), timer = setTimeout(() => { s.pending.delete(id); reject(Error('AIDE request timed out')); }, 15000);
        s.pending.set(id, { resolve, reject, timer });
        s.socket.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
      });
    }
    connector = s.connector = new Connector({ servers: [serverConfig], log: record => onWire(record) });
    connector.on('status', status => {
      if (['backoff', 'refused', 'protocol-failure'].includes(status.state)) {
        s.metrics.disconnects++; s.latest.clear();
      }
    });
    // Retain deduplication for the full session; never evict IDs to make room.
    // Budget covers 1,000 triplets plus bounded post-receipt polling.
    bridge = s.bridge = new Aide2Bridge({ connector, platformURL: url, workspaceId: workspace, token, maxRequests: 100000 });
    bridge.on('status', status => { if (status.state !== 'ready') s.latest.clear(); });
    bridge.start();
    let transportLost = false;
    bridge.ws.once('close', () => {
      if (closed) return;
      transportLost = true; s.metrics.disconnects++; s.latest.clear();
    });
    const request = s.call;
    let requests = 0;
    s.call = (method, params) => {
      assert.ok(!transportLost, 'Relay lost: restart and reconcile; subscriptions are no longer live');
      assert.ok(++requests <= 90000, 'Demo session request budget exhausted: restart and reconcile');
      return request(method, params);
    };
    await until(() => bridge.ready && connector.routes.size > 0 && s.registration?.actuators.length, discoveryTimeout);
    await until(() => !bridge.registering);
    await s.call('subscribe', { sensor: 'mc_state', interval_ms: 50 });
    const catalog = (await s.call('pull', { sensor: 'mc_bodies', args: {} })).value.bodies;
    const candidates = catalog.filter(b => (!body || b.body === body) && (!player || b.owner.player === player));
    assert.equal(candidates.length, 1, 'Select an unambiguous live body with --body or --player');
    s.selected = candidates[0];
    await until(() => s.latest.has(s.selected.body));
    const pulled = (await s.call('pull', { sensor: 'mc_state', args: { body: s.selected.body } })).value.bodies;
    assert.ok(pulled.some(b => b.body === s.selected.body && b.server === s.selected.server));
    s.healthy = () => !closed && !transportLost && bridge.ready && connector.routes.get(s.selected.body)?.server === s.selected.server;
    s.backend = backend;
    return s;
  } catch (e) { await s.close(); throw e; }
}
