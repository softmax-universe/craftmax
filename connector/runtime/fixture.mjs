// Test fixture only; actions still traverse runtime -> SDK -> actual Connector -> WS.
import { endpoint } from '../test/endpoint.mjs';
import { createInterface } from 'node:readline';
const cleanups = [];
const e = await endpoint({ after: fn => cleanups.push(fn) }, {token: '729087310456'});
console.log(JSON.stringify(e.config));
const input = createInterface({input: process.stdin});
input.on('line', line => {
  const m = JSON.parse(line);
  if (m.type === 'hold') e.hold = m.value;
  if (m.type === 'gone') e.gone(e.latest, e.bodies[0]);
  if (m.type === 'announce') e.announce(e.latest, e.bodies[0]);
  if (m.type === 'wire') e.latest.send(JSON.stringify(m.message));
  if (m.type === 'drop') e.latest.terminate();
  if (m.type === 'release') for (const req of e.applications) e.respond(e.latest, req);
  console.log(JSON.stringify({applications: e.applications, connections: e.connections,
    connected: [...e.wss.clients].filter(ws => ws.readyState === 1).length}));
});
input.on('close', async () => {for (const fn of cleanups) await fn();});
