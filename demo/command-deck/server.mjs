// Local operator host. All world effects go through the existing Connector.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Connector } from '../../connector/index.mjs';
import { Aide2Bridge } from '../../connector/aide2.mjs';
import { IngressBudget, parseFrame } from '../../connector/security.mjs';
import { CommandDeck } from './sidecar.mjs';
import { html, script } from './ui.mjs';

const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const fail = (status, code) => Object.assign(new Error(code), { status, code });
const actions = new Set(['mc.query', 'mc.goto', 'mc.follow', 'mc.stop', 'mc.dig', 'mc.place']);

export function configFromEnv(env = process.env) {
  const token = file => {
    if (!file) throw Error('A credential file is required; see README.md');
    const value = readFileSync(file, 'utf8').trim();
    if (!value || /\s/.test(value)) throw Error('Invalid credential file');
    return value;
  };
  const port = Number(env.COMMAND_DECK_PORT ?? 25800);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid COMMAND_DECK_PORT');
  const adapterToken = token(env.ADAPTER_TOKEN_FILE);
  const relayFields = [env.AIDE_PLATFORM_URL, env.AIDE_WORKSPACE_ID, env.AIDE_APP_TOKEN_FILE];
  if (relayFields.some(Boolean) && !relayFields.every(Boolean)) throw Error('Supply all three AIDE relay settings');
  const chatBody = env.COMMAND_DECK_BODY, chatOwner = env.COMMAND_DECK_OWNER;
  if (!!chatBody !== !!chatOwner || (chatBody && !relayFields.every(Boolean))) throw Error('Chat requires relay settings and both host pins');
  return {
    port,
    servers: [{ id: 'paper', url: env.ADAPTER_URL ?? `ws://127.0.0.1:${env.ADAPTER_PORT ?? 25680}`, token: adapterToken }],
    textRoot: env.COMMAND_DECK_TEXT_ROOT ?? join(homedir(), '.craftmax-text-safety'),
    ...(relayFields.every(Boolean) ? { relay: {
      platformURL: env.AIDE_PLATFORM_URL, workspaceId: env.AIDE_WORKSPACE_ID,
      token: token(env.AIDE_APP_TOKEN_FILE), chatBody, chatOwner,
    } } : {}),
  };
}

/** Import-safe assembly. Tests inject actual library instances, not raw send hooks. */
export function createCommandDeck({ connector, bridge, secrets = [] }) {
  const deck = new CommandDeck({ connector, bridge, secrets });
  const budget = new IngressBudget(30, 60);
  let origin, inFlight = 0, closing = false;
  const server = createServer(async (req, res) => {
    const json = (status, data) => {
      let text;
      try { text = JSON.stringify(deck.scrub(data)); }
      catch { status = 500; text = '{"error":"Response withheld"}'; }
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
      res.end(text);
    };
    res.setHeader('cache-control', 'no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader('content-security-policy', "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    let admitted = false;
    try {
      // Exact loopback authority defeats browser DNS rebinding and foreign-origin writes.
      if (req.headers.host !== new URL(origin).host || (req.headers.origin && req.headers.origin !== origin) ||
          (req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(req.headers['sec-fetch-site']))) throw fail(403, 'Foreign origin or host');
      if (closing) throw fail(503, 'Shutting down');
      if (!budget.accept()) throw fail(429, 'Rate limited');
      if (req.method === 'GET') {
        if (req.url === '/') {
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(html);
        } else if (req.url === '/ui.js') {
          res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }); res.end(script);
        } else if (req.url === '/api/overview') json(200, deck.snapshot());
        else if (req.url === '/api/stream') deck.stream(res);
        else throw fail(404, 'Not found');
        return;
      }
      if (req.method !== 'POST') throw fail(405, 'Method not allowed');
      if (!['/api/action', '/api/chat', '/api/cancel'].includes(req.url)) throw fail(404, 'Not found');
      if ((req.headers['content-type'] ?? '').split(';')[0].trim() !== 'application/json') throw fail(415, 'Expected application/json');
      if (inFlight >= 16) throw fail(503, 'Busy');
      inFlight++; admitted = true;
      const chunks = []; let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 16_384) throw fail(413, 'Request too large');
        chunks.push(chunk);
      }
      let p;
      try { p = parseFrame(Buffer.concat(chunks)); } catch { throw fail(400, 'Invalid JSON body'); }
      if (!object(p)) throw fail(400, 'Expected object');
      if (req.url === '/api/action') {
        if (Object.keys(p).some(k => !['op', 'body', 'args', 'deadline_s'].includes(k)) ||
            !actions.has(p.op) || typeof p.body !== 'string' || !object(p.args) ||
            !Number.isInteger(p.deadline_s) || p.deadline_s < 1 || p.deadline_s > 60) throw fail(400, 'Invalid action envelope');
        // Connector still enforces schemas, live capabilities, pacing and custody.
        if (!connector.routes.has(p.body)) throw fail(409, 'Helper is not live');
        const receipt = await connector.act(p.op, p.body, p.args, { deadline_s: p.deadline_s, safetyStop: p.op === 'mc.stop' });
        deck.publish('action.receipt', { op: p.op, body: p.body, receipt });
        json(200, receipt);
      } else {
        if (!bridge?.ready) throw fail(409, 'Relay is not ready');
        if (req.url === '/api/chat') {
          if (Object.keys(p).some(k => !['body', 'text'].includes(k)) || typeof p.text !== 'string' ||
              !p.text.trim() || p.text.length > 4096) throw fail(400, 'Invalid chat');
          if (!bridge.chatBody || p.body !== bridge.chatBody) throw fail(409, 'Chat helper must match the host pin');
          const acknowledgement = await bridge.sendChat(p.text);
          // No optimistic history or world-success claim from a chat acknowledgement.
          json(200, { accepted: true, acknowledgement });
        } else {
          if (Object.keys(p).length) throw fail(400, 'Expected empty object');
          json(200, { acknowledgement: await bridge.cancelChat() });
        }
      }
    } catch (error) {
      // Avoid reflecting exceptions containing configuration or private frame contents.
      if (!res.headersSent) json(error.status ?? 503, { error: error.status ? error.code : 'Request unavailable; inspect live state before retrying' });
      else res.end();
    } finally { if (admitted) inFlight--; }
  });
  server.requestTimeout = 10_000;
  server.headersTimeout = 10_000;
  server.maxConnections = 64;
  // Bridge readiness can change without a Connector status event on relay reset.
  const timer = setInterval(() => deck.broadcast(), 1000);
  timer.unref();
  return {
    server, deck,
    async listen(port = 25800) {
      await new Promise((ok, no) => {
        server.once('error', no);
        server.listen(port, '127.0.0.1', () => { server.off('error', no); ok(); });
      });
      origin = `http://127.0.0.1:${server.address().port}`;
      if (bridge) bridge.start(); else connector.start();
      return origin;
    },
    async close() {
      closing = true;
      clearInterval(timer);
      bridge?.stop(); connector.stop(); deck.close();
      // No grace queue or replay; terminating HTTP does not imply world rollback.
      const closed = new Promise(resolve => server.close(resolve));
      server.closeAllConnections();
      await closed;
    },
  };
}

export function assemble(config) {
  let host;
  const connector = new Connector({ servers: config.servers, maxRoutes: 64,
    textSafety: { root: config.textRoot, context: body => {
      const record = host?.deck.records.get(body);
      const live = !!record && record.route === connector.routes.get(body);
      return { owner: record?.body.owner?.player, available: live,
        policy: { data_class: record?.body.owner?.data_class,
          owner_online: record?.state?.data.owner?.online === true,
          reply_allowed: live, mode: 'strict-allowlist' } };
    } },
  });
  const bridge = config.relay ? new Aide2Bridge({ connector, ...config.relay }) : undefined;
  host = createCommandDeck({ connector, bridge,
    secrets: [...config.servers.map(s => s.token), config.relay?.token] });
  return host;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  let host;
  try {
    const config = configFromEnv();
    host = assemble(config);
    const url = await host.listen(config.port);
    console.log(`CraftMax Command Deck: ${url}`);
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
      host.close().then(() => process.exit(0), () => process.exit(1));
    });
  } catch {
    await host?.close();
    console.error('Command Deck could not start. Check credential files, relay settings and port; see demo/command-deck/README.md.');
    process.exitCode = 1;
  }
}
