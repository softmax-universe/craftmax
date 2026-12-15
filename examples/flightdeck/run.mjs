#!/usr/bin/env node
// Native Coglet product composition. No external harness/workspace/controller.
import { once } from 'node:events';
import { createServer } from 'node:http';
import { readFileSync, mkdirSync, createWriteStream } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Connector } from '../../connector/index.mjs';
import { replyModeForBody } from '../../connector/play-profile.mjs';
import { Sidecar, createSidecarHandler } from './sidecar.mjs';
import { nativeSidecarHTML } from './ui.mjs';
import { configuredVoice } from './voice.mjs';
import { createHudSync } from './hud.mjs';
import { Rcon } from '../../driver/src/rcon.mjs';
import { hudRconSender } from './hud-rcon.mjs';
import { ownerTraceConnector } from './trace.mjs';
import { redactor } from '../../connector/security.mjs';
import { spawnKind, spawnToken, validName } from './helper-spawn.mjs';
import { nativeDeck } from './native-deck.mjs';
import { restoreNativeConversation } from './native-conversation.mjs';

const ownerPattern = /^p_[A-Za-z0-9_-]{1,70}$(?![\s\S])/;
const bodyPattern = /^helper: spawned (h_[A-Za-z0-9_-]{1,70})$(?![\s\S])/;

export function configuredSpawn(env, owner) {
  const host = env.MC_HOST ?? '127.0.0.1', port = Number(env.RCON_PORT), password = env.RCON_PASSWORD;
  if (env.CRAFTMAX_DECK_SPAWN !== '1' || !ownerPattern.test(owner) || !password ||
      !['127.0.0.1', '::1'].includes(host) || !Number.isInteger(port) || port < 1 || port > 65535) return;
  if (env.ADAPTER_URL) {
    const adapter = URL.parse(env.ADAPTER_URL);
    if (!adapter || !['ws:', 'wss:'].includes(adapter.protocol) ||
        !['127.0.0.1', '[::1]'].includes(adapter.hostname)) return;
  }
  return async ({ kind, name }, admit, { anchor, session, presence } = {}) => {
    if (!spawnKind(kind) || !bodyPattern.test('helper: spawned ' + anchor) ||
        !spawnToken(session) || !spawnToken(presence) || (name !== undefined && !validName(name, env))) return;
    // Allow time for native entity creation and persistence.
    const rcon = await Rcon.connect({ host, port, password, timeoutMs: 3000 });
    try {
      // The command resolves the exact wire owner against online players and repeats native capacity checks.
      const args = ['helper', 'spawn-for', owner, anchor, session, presence, kind];
      if (name !== undefined) args.push(name);
      const reply = await rcon.run(args.join(' '), admit);
      return bodyPattern.exec(reply.trim())?.[1];
    } finally { rcon.close(); }
  };
}

export async function launch(env = process.env, dependencies = {}) {
  const body = env.CRAFTMAX_BODY || undefined, owner = required(env, 'CRAFTMAX_OWNER');
  const directory = resolve(env.CRAFTMAX_STATE_ROOT ?? '.craftmax-deck');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const adapterToken = readFileSync(required(env, 'ADAPTER_TOKEN_FILE'), 'utf8').trim();
  const adapter = env.ADAPTER_URL ?? `ws://127.0.0.1:${env.ADAPTER_PORT ?? 25680}`;
  const sidecar = new Sidecar();
  const latencyLog=createWriteStream(join(directory,'turn-latency.jsonl'),{flags:'a',mode:0o600});
  latencyLog.on('error',()=>sidecar.error({message:'Latency log unavailable'}));
  sidecar.persistLatency=row=>{if(!latencyLog.destroyed && latencyLog.writableLength<262144)latencyLog.write(JSON.stringify(row)+'\n');};
  let deck, handler, refreshTimer, healthTimer, closing, voice;
  const trace = ownerTraceConnector(sidecar, target => deck?.ownedRoute(target));
  const connector = new Connector({ log: trace.log,
    servers: [{ id: 'paper', url: adapter, token: adapterToken }],
    textSafety: { root: join(directory, 'owner-text'), context: id => deck?.textContext(id) ?? { available: false } } });
  connector.on('action-outcome', value => trace.outcome(redactor([...connector.credentials])(value)));
  const server = createServer(async (req, res) => {
    if (handler && await handler(req, res)) return;
    res.writeHead(404); res.end();
  });
  const port = Number(env.COMMAND_DECK_PORT ?? 25800);
  if (!Number.isSafeInteger(port) || port < 0 || port > 65535) throw Error('Invalid COMMAND_DECK_PORT');
  const close = () => closing ??= (async () => {
    clearInterval(refreshTimer); clearInterval(healthTimer);
    await voice?.close?.();
    await deck?.close();
    connector.stop(); sidecar.close();latencyLog.end();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  })();
  try {
    restoreNativeConversation(sidecar, directory, { body, owner, adapter });
    deck = await nativeDeck({ env, directory, connector, sidecar, body, owner, ...dependencies,
      sendSpawn: configuredSpawn(env, owner),
      createHud: dependencies.createHud ?? ((target, capture) => {
        if (!env.RCON_PORT || !env.RCON_PASSWORD) return null;
        const rconPort = Number(env.RCON_PORT);
        if (!Number.isSafeInteger(rconPort) || rconPort < 1 || rconPort > 65535) throw Error('Invalid RCON_PORT');
        return createHudSync({ body: target, helper: () => sidecar.view.bodies.find(b => b.body === target)?.name, capture, supportsMood: env.CRAFTMAX_HUD_MOODS === '1',
          onUpdate: update => sidecar.emit('hud.update', update),
          onError: error => sidecar.error({ message: `HUD sync failed: ${error?.message ?? String(error)}` }),
          send: hudRconSender({ host: env.MC_HOST ?? '127.0.0.1', port: rconPort, password: env.RCON_PASSWORD }, options => Rcon.connect(options)) });
      }) });
    await once(server.listen(port, '127.0.0.1'), 'listening');
    const origin = `http://127.0.0.1:${server.address().port}`;
    voice = dependencies.voice ?? configuredVoice(env);
    handler = createSidecarHandler(sidecar, { html: nativeSidecarHTML, origin, ...deck.controls,
      voice, voiceHud: value => deck.voiceHud(value),
      getState: () => sidecar.snapshot().state, getTasks: () => sidecar.snapshot().tasks });
    connector.start();
    const refreshHealth = async () => {
      const health = await deck.controls.getHealth();
      if (!closing) sidecar.emit('state.update', { status: { ...sidecar.view.status, health } });
    };
    refreshTimer = setInterval(() => deck.refresh(), 1000);
    // Idle readiness must not generate completions every UI refresh. Explicit
    // /health requests retain the strict 5s cache; background probes run once/minute.
    healthTimer = setInterval(() => { void refreshHealth().catch(() => {}); }, 60_000);
    void refreshHealth().catch(() => {});
    deck.refresh();
    console.log(JSON.stringify({ url: origin, body, mode: 'coglet' }));
    return { origin, close, connector, sidecar, deck };
  } catch (error) { await close(); throw error; }
}
export function replyModeForClass(dataClass) { return replyModeForBody({ owner: { data_class: dataClass } }); }
function required(env, key) { if (!env[key]) throw Error(`${key} required`); return env[key]; }
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  launch().then(runtime => {
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => runtime.close().then(() => process.exit(0)));
  }).catch(error => { console.error(error.message); process.exitCode = 1; });
}
