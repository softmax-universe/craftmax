// Live-only host glue. Runs in the public v4 image, never in offline CI.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { until } from './session.mjs';

export async function liveBackend({ server, url, workspace, token, reading, session }) {
  const [{ Controller }, { localRelay }] = await Promise.all([
    import(pathToFileURL('/opt/aide/controller/controller.ts')), import(pathToFileURL('/opt/aide/demo/relay.mjs')),
  ]);
  const directory = mkdtempSync('/workspace/fast-loop-');
  const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=Demo', '-c', 'user.email=demo@localhost', ...args], { cwd, encoding: 'utf8' }).trim();
  cpSync('/opt/aide/seed/coglets.git', join(directory, 'coglets.git'), { recursive: true });
  symlinkSync('/opt/aide/controller/node_modules', join(directory, 'node_modules'));
  const registry = JSON.parse(readFileSync('/opt/aide/seed/registry.json'));
  delete registry.craftmax; // The production AIDE 2 Connector owns the only adapter connection.
  const source = join(directory, 'event-source'); mkdirSync(source);
  cpSync('/opt/aide/demo/events.mjs', join(source, 'events.mjs'));
  git(source, 'init', '-q', '-b', 'main'); git(source, 'add', '.'); git(source, 'commit', '-qm', 'Local fast-loop event port');
  git(join(directory, 'coglets.git'), 'fetch', source, 'HEAD:refs/heads/fast-loop');
  registry['fast-loop'] = { commit: git(source, 'rev-parse', 'HEAD'), entrypoint: 'events.mjs', mode: 'daemon', tools: [],
    publishes: ['subscribe', 'pull', 'act', 'task.list'], subscribes: ['demo.publish', 'demo.events', 'hello', 'answered', 'sense'] };
  writeFileSync(join(directory, 'registry.json'), JSON.stringify(registry));
  const bootstrap = join(directory, 'bootstrap.json');
  writeFileSync(bootstrap, JSON.stringify({ workspace_id: workspace, credential: token, platform_url: url }), { mode: 0o600 });
  process.env.AIDE_BOOTSTRAP = bootstrap;
  delete process.env.CRAFTMAX_ADAPTER_URL; delete process.env.CRAFTMAX_ADAPTER_TOKEN; delete process.env.CRAFTMAX_TOKEN_FILE;
  let registration, address, controller;
  const pending = new Map(), seen = new Set();
  const relay = localRelay(server, workspace, token);
  const observe = o => {
    if (o.kind === 'coglet.status' && o.health === 'running' && /^factory\/builder\//.test(o.name)) session.metrics.builder_wakes++;
    const e = o.event;
    if (!e || !['event', 'call.start'].includes(o.kind) || seen.has(e.id)) return;
    seen.add(e.id); if (seen.size > 4096) seen.delete(seen.values().next().value);
    if (e.type === 'registration.changed') session.metrics.registration_changed++;
    if (e.type === 'hello' && e.params.app?.id === 'craftmax') { registration = e.params; address = { address: e.from.address }; }
    if (e.type === 'sense') reading(e.params);
    if (e.type === 'answered') {
      const p = pending.get(e.params.request_id);
      if (p) { clearTimeout(p.timer); pending.delete(e.params.request_id); e.params.error ? p.reject(Error(e.params.error.message)) : p.resolve(e.params.result); }
    }
  };
  controller = new Controller(directory, observe);
  try {
    await until(() => relay.ready);
    return {
      inference(req, res) {
        if (req.method !== 'PUT' || req.url !== `/v2/workspaces/${workspace}/inference`) return false;
        if (req.headers.authorization !== `Bearer ${token}` || !process.env.DEMO_INFERENCE_KEY) { res.writeHead(403); res.end(); return true; }
        res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ key: process.env.DEMO_INFERENCE_KEY })); return true;
      },
      address: () => address, registration: () => registration,
      call: async (type, params) => {
        const id = randomUUID();
        let resolve, reject;
        const answer = new Promise((a, b) => { resolve = a; reject = b; });
        // Subscribe is a Controller-held wish; it does not publish answered.
        if (type !== 'subscribe') {
          const timer = setTimeout(() => { pending.delete(id); reject(Error('v4 action outcome unknown')); }, 15000);
          pending.set(id, { resolve, reject, timer });
        }
        const result = await controller.request({ id: randomUUID(), type: 'demo.publish', params: { id, type, params, to: address } });
        if (result.error) {
          const p = pending.get(id); if (p) { clearTimeout(p.timer); pending.delete(id); }
          throw Error(result.error.message);
        }
        return type === 'subscribe' ? {} : answer;
      },
      chat: async text => {
        if (!process.env.DEMO_INFERENCE_KEY) throw Error('Set OPENROUTER_API_KEY before starting Speaker chat');
        await relay.request('hello', { app: { id: 'fast-loop-operator', name: 'Local operator', version: '1', kind: 'demo' },
          guide: 'Discover the live mc_bodies and exact schemas via aide_capabilities. Use direct aide_act and aide_pull for known commands, never Factory. Inspect authoritative receipts. Text actions are disabled.', sensors: [], actuators: [] });
        const first = relay.notices.length;
        await relay.request('chat.send', { text, context: { body: session.selected.body, owner: session.selected.owner } });
        await until(() => relay.notices.slice(first).some(n => n.method === 'chat.state' && n.params.busy), 30000);
        await until(() => relay.notices.slice(first).some(n => n.method === 'chat.state' && n.params.busy === false), 180000);
        return relay.request('chat.history');
      },
      async settleStartup() {
        // Registration learning is startup work, not a response to a known command.
        // Do not disable Factory or hide later wakes: wait for its startup batch
        // to stop changing before taking the benchmark baseline.
        let quiet = 0, previous = '';
        await until(async () => {
          const reply = await controller.request({ id: randomUUID(), type: 'demo.publish',
            params: { id: randomUUID(), type: 'task.list', params: { include_finished: true } } });
          if (reply.error) throw Error(reply.error.message);
          const tasks = reply.result?.['factory/orchestrator']?.tasks;
          if (!Array.isArray(tasks)) throw Error('Cannot establish Factory startup quiescence');
          const current = JSON.stringify([tasks, session.metrics.builder_wakes, session.metrics.registration_changed]);
          quiet = current === previous ? quiet + 1 : 0; previous = current;
          await delay(500);
          // No-model registration study ends blocked after bounded failures.
          // Blocked is non-workable in Factory, unlike pending/in_progress.
          return tasks.every(t => ['done', 'blocked', 'cancelled'].includes(t.status)) && quiet >= 4;
        }, 90000);
      },
      async close() {
        for (const p of pending.values()) { clearTimeout(p.timer); p.reject(Error('v4 stopped')); }
        pending.clear(); controller.stop(); relay.close();
      },
    };
  } catch (e) { controller.stop(); relay.close(); throw e; }
}
