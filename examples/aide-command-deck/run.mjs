#!/usr/bin/env node
// Native Coglet product composition. No external harness/workspace/controller.
import { once } from 'node:events';
import { createServer } from 'node:http';
import { readFileSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Connector } from '../../connector/index.mjs';
import { replyModeForBody } from '../../connector/play-profile.mjs';
import { Sidecar, createSidecarHandler } from './sidecar.mjs';
import { nativeSidecarHTML } from './ui.mjs';
import { configuredVoice } from './voice.mjs';
import { createHudSync } from './hud.mjs';
import { Rcon } from '../../driver/src/rcon.mjs';
import { observeTraceConnector } from './trace.mjs';
import { redactor } from '../../connector/security.mjs';
import { nativeDeck } from './native-deck.mjs';
import { restoreNativeConversation } from './native-conversation.mjs';

export async function launch(env = process.env, dependencies = {}) {
  const body = required(env, 'CRAFTMAX_BODY'), owner = required(env, 'CRAFTMAX_OWNER');
  const directory = resolve(env.CRAFTMAX_STATE_ROOT ?? '.craftmax-deck');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const adapterToken = readFileSync(required(env, 'ADAPTER_TOKEN_FILE'), 'utf8').trim();
  const adapter = env.ADAPTER_URL ?? `ws://127.0.0.1:${env.ADAPTER_PORT ?? 25680}`;
  const sidecar = new Sidecar();
  const trace = observeTraceConnector(sidecar, () => sidecar.view.status?.body ?? body);
  let deck, handler, refreshTimer, closing;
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
    clearInterval(refreshTimer);
    await deck?.close();
    connector.stop(); sidecar.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  })();
  try {
    restoreNativeConversation(sidecar, directory, { body, owner, adapter });
    deck = await nativeDeck({ env, directory, connector, sidecar, body, owner, ...dependencies,
      createHud: dependencies.createHud ?? ((target, capture) => {
        if (!env.RCON_PORT || !env.RCON_PASSWORD) return null;
        const rconPort = Number(env.RCON_PORT);
        if (!Number.isSafeInteger(rconPort) || rconPort < 1 || rconPort > 65535) throw Error('Invalid RCON_PORT');
        return createHudSync({ body: target, capture, supportsMood: env.CRAFTMAX_HUD_MOODS === '1',
          onUpdate: update => sidecar.emit('hud.update', update),
          onError: () => sidecar.error({ message: 'HUD sync failed; check RCON and helper ownership' }),
          send: async (command, admit) => {
            if (!admit()) throw Error('HUD helper not live');
            const rcon = await Rcon.connect({ host: env.MC_HOST ?? '127.0.0.1', port: rconPort, password: env.RCON_PASSWORD, timeoutMs: 1000 });
            try {
              const response = (await rcon.run(command, admit)).trim();
              if (response && response !== 'helper: HUD updated') throw Error('HUD command rejected');
            } finally { rcon.close(); }
          } });
      }) });
    await once(server.listen(port, '127.0.0.1'), 'listening');
    const origin = `http://127.0.0.1:${server.address().port}`;
    handler = createSidecarHandler(sidecar, { html: nativeSidecarHTML, origin, ...deck.controls,
      voice: dependencies.voice ?? configuredVoice(env), voiceHud: value => deck.voiceHud(value),
      getState: () => sidecar.snapshot().state, getTasks: () => sidecar.snapshot().tasks });
    connector.start();
    refreshTimer = setInterval(() => deck.refresh(), 1000);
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
