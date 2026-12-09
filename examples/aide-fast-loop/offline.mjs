// Offline-only endpoint: validates the public wire contract. No Minecraft claims.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { validateMessage } from '../../driver/src/schema.mjs';
const { WebSocketServer } = createRequire(new URL('../../connector/package.json', import.meta.url))('ws');
const example = name => structuredClone(JSON.parse(readFileSync(new URL(`../../spec/v0.1/examples/valid/event.${name}.json`, import.meta.url))).message);
export async function offlineEndpoint() {
  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await once(wss, 'listening');
  const announcement = example('body.appeared');
  announcement.params.data.capabilities.ops = ['mc.follow', 'mc.stop', 'mc.dig'];
  const state = example('mc.state'); state.params.data.task = null;
  state.params.body = announcement.params.body;
  state.params.data.pos = { x: 0, y: 79, z: 0 };
  const timers = new Set(); let seq = 0, applications = 0, pings = 0;
  const send = (ws, message) => { if (ws.readyState === 1) ws.send(JSON.stringify(message)); };
  const event = (ws, message) => { message.params.seq = ++seq; message.params.at = Date.now(); send(ws, message); };
  wss.on('connection', ws => {
    ws.on('ping', () => pings++);
    ws.on('message', data => {
      const m = JSON.parse(data);
      assert.ok(validateMessage('to_adapter', m).ok, 'Fixture received an invalid action');
      if (m.method === 'hello') {
        assert.equal(m.params.token, 'offline-fixture-token');
        send(ws, { jsonrpc: '2.0', id: m.id, result: { version: '0.1', server: 'fixture',
          limits: { ...JSON.parse(readFileSync(new URL('../../spec/v0.1/reference-limits.json', import.meta.url))),
            deadline_s_max: 60, scan_radius_max: 16, reply_chars: { minor: 120, adult: 300 } } } });
        event(ws, announcement); event(ws, state); return;
      }
      applications++;
      const reply = result => {
        state.params.data.task = null;
        send(ws, { jsonrpc: '2.0', id: m.id, result: { note: '', ...result } }); event(ws, state);
      };
      if (m.method === 'mc.follow') {
        state.params.data.task = m.id; event(ws, state);
        const timer = setTimeout(() => { timers.delete(timer); reply({ status: 'done', code: 'deadline_reached', evidence: { pos: state.params.data.pos } }); }, m.params.args.seconds * 1000);
        timers.add(timer);
      } else if (m.method === 'mc.stop') reply({ status: 'done', code: 'stopped', evidence: { cancelled: null } });
      else if (m.method === 'mc.dig') reply({ status: 'done', code: 'broken', evidence: {
        changed: [{ pos: { x: m.params.args.x, y: m.params.args.y, z: m.params.args.z }, from: 'minecraft:dirt', to: 'minecraft:air' }],
        held: { item: 'minecraft:dirt', count: 1 },
      } });
      else throw Error('Unexpected offline operation');
    });
  });
  return { config: { id: 'fixture', url: `ws://127.0.0.1:${wss.address().port}`, token: 'offline-fixture-token' },
    get applications() { return applications; }, get pings() { return pings; },
    async close() { for (const t of timers) clearTimeout(t); for (const ws of wss.clients) ws.terminate(); await new Promise(r => wss.close(r)); } };
}
