#!/usr/bin/env node
// HTTP/UI I/O only. The separately managed resident Rust daemon owns work.
import { once } from 'node:events';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CogletDaemon } from './coglet-host.mjs';
import { daemonHandler, daemonHTML } from './coglet-router.mjs';
import { mountDaemonVoice } from './duplex-ui.mjs';

export async function launch(env = process.env) {
  if (!env.COGLET_DAEMON_URL) throw Error('COGLET_DAEMON_URL required (start the resident Coglet daemon separately)');
  const client = new CogletDaemon(env.COGLET_DAEMON_URL);
  const port = Number(env.COMMAND_DECK_PORT ?? 25800);
  if (!Number.isSafeInteger(port) || port < 0 || port > 65535) throw Error('Invalid COMMAND_DECK_PORT');
  let handler;
  const server = createServer((req, res) => { void handler(req, res); });
  await once(server.listen(port, '127.0.0.1'), 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  handler = daemonHandler(client, { origin, html: daemonHTML(mountDaemonVoice) });
  let closing;
  const close = () => closing ??= (async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  })();
  console.log(JSON.stringify({ url: origin, mode: 'daemon-client' }));
  return { origin, close };
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  launch().then(runtime => {
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => runtime.close().then(() => process.exit(0)));
  }).catch(error => { console.error(error.message); process.exitCode = 1; });
}
