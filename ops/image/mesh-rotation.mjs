// Disposable authenticated synthetic endpoint, NOT Paper or runtime enrollment.
// Mounted into the runtime image only for this proof; never copied into it.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { Connector } from '../../connector/index.mjs';
import { MeshDiscovery } from '../../connector/mesh.mjs';
import { WireLog } from '../../connector/wire-log.mjs';
import { endpoint, until, bodyId } from '../../connector/test/endpoint.mjs';

const dir = process.argv[2];
const cleanups = [];
let c, d, wire;
try {
  const old = (await readFile(`${dir}/old`, 'utf8')).trim();
  const fresh = (await readFile(`${dir}/new`, 'utf8')).trim();
  assert.notEqual(old, fresh);
  const a = await endpoint({ after: f => cleanups.push(f) }, { token: old, hold: true });
  await writeFile(`${dir}/active`, old, { mode: 0o600 });
  await writeFile(`${dir}/servers.json`, JSON.stringify({ version: 1,
    servers: [{ id: a.id, url: a.config.url, tokenFile: 'active' }] }));
  const logs = [];
  wire = new WireLog(`${dir}/wire.jsonl`);
  c = new Connector({ servers: [], wireLog: wire, minIntervalMs: 1, log: e => logs.push(e) });
  d = new MeshDiscovery(c, { source: `${dir}/servers.json`, secretRoot: dir });
  c.start(); await d.poll(); await until(() => c.routes.size === 1);
  const held = c.act('mc.stop', bodyId(1));
  await until(() => a.applications.length === 1);
  const ws = a.latest;
  a.tokens.add(fresh);
  await writeFile(`${dir}/active`, fresh);
  await d.poll(); assert.equal(c.health()[0].rotating, true);
  a.respond(ws, a.applications[0]);
  assert.equal((await held).source, 'adapter');
  await until(() => a.connections === 2 && c.health()[0].ready && c.routes.size === 1);
  a.tokens.delete(old);
  const next = c.act('mc.stop', bodyId(1));
  await until(() => a.applications.length === 2);
  // Exercise historical as well as current credential redaction in actual logs.
  a.latest.send(JSON.stringify({ jsonrpc: '2.0', id: a.applications[1].id,
    result: { status: 'done', code: 'stopped', note: `${old} ${fresh}`, evidence: { cancelled: null } } }));
  assert.equal((await next).source, 'adapter');
  assert.equal(a.messages.filter(m => m.method === 'hello' && m.params.token === old).length, 1);
  assert.equal(a.messages.filter(m => m.method === 'hello' && m.params.token === fresh).length, 1);
  await writeFile(`${dir}/events.jsonl`, logs.map(e => JSON.stringify(e)).join('\n') + '\n');
  console.log(JSON.stringify({ authenticatedOld: 1, authenticatedNew: 1, adapterResults: 2, cancelled: 0 }));
} catch {
  // Never print assertion operands, exception stacks or credential-bearing messages.
  console.error('mesh rotation fixture failed (details suppressed)'); process.exitCode = 1;
} finally {
  d?.stop(); c?.stop(); wire?.close();
  for (const cleanup of cleanups.reverse()) await cleanup();
}
