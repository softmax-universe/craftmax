// Bounded, read-only observation projection. Never grants adapter authority.
import { redactor } from '../../connector/security.mjs';

export class CommandDeck {
  constructor({ connector, bridge, secrets = [], limit = 100 }) {
    this.connector = connector;
    this.bridge = bridge;
    const tokens = secrets.filter(Boolean);
    this.scrub = tokens.length ? redactor(tokens) : structuredClone;
    this.limit = limit;
    this.records = new Map();
    this.clients = new Set();
    this.events = [];
    this.sequence = 0;
    this.busy = false;
    this.listeners = [];
    const listen = (source, event, fn) => {
      source?.on(event, fn);
      this.listeners.push(() => source?.off(event, fn));
    };
    listen(connector, 'notification', ({ server, message: { method, params } }) => {
      if (method === 'body.appeared') this.records.set(params.body, {
        route: connector.routes.get(params.body),
        body: { body: params.body, server, ...structuredClone(params.data) }, state: null,
      });
      const record = this.records.get(params.body);
      if (method === 'mc.state' && record?.route === connector.routes.get(params.body)) record.state = structuredClone(params);
      this.prune();
      // State is already in snapshots; don't retain a second history of it.
      if (method !== 'mc.state') this.publish('adapter.event', { server, method, body: params.body });
      this.broadcast();
    });
    listen(connector, 'status', () => { this.prune(); this.broadcast(); });
    listen(bridge, 'status', () => { if (!bridge.ready) this.busy = false; this.broadcast(); });
    listen(bridge, 'chat-state', state => { this.busy = state.busy; this.broadcast(); });
    listen(bridge, 'chat-message', message => this.publish('chat.message', message));
    listen(bridge, 'chat-result', receipt => this.publish('chat.receipt', receipt));
  }
  prune() {
    for (const [body, record] of this.records) {
      if (!record.route || record.route !== this.connector.routes.get(body)) this.records.delete(body);
    }
  }
  snapshot() {
    this.prune();
    const b = this.bridge;
    return this.scrub({
      sequence: this.sequence,
      paper_version: '1.21.8',
      servers: this.connector.health(),
      relay: { configured: !!b, ready: !!b?.ready, busy: !!b?.ready && this.busy,
        chat_body: b?.chatBody ?? null,
        chat_enabled: !!(b?.ready && b.chatBody && this.connector.routes.has(b.chatBody) && b.owners.get(b.chatBody) === b.chatOwner) },
      bodies: [...this.records.values()].map(({ body, state }) => ({ ...body, state })),
      events: this.events,
    });
  }
  publish(type, data) {
    let safe;
    try { safe = this.scrub(data); } catch { safe = { error: 'Observation withheld' }; }
    const event = { id: ++this.sequence, at: new Date().toISOString(), type, data: safe };
    this.events.push(event);
    if (this.events.length > this.limit) this.events.shift();
    this.broadcast();
    return event;
  }
  broadcast() {
    if (!this.clients.size) return;
    let frame;
    try { frame = `event: snapshot\ndata: ${JSON.stringify(this.snapshot())}\n\n`; }
    catch { return; } // Never replace a failed credential projection with raw data.
    for (const res of this.clients) if (!res.write(frame)) res.destroy();
  }
  stream(res) {
    if (this.clients.size >= 20) { res.writeHead(503); res.end(); return; }
    const frame = `retry: 1500\nevent: snapshot\ndata: ${JSON.stringify(this.snapshot())}\n\n`;
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
    if (!res.write(frame)) { res.destroy(); return; }
    this.clients.add(res);
    const timer = setInterval(() => {
      if (!res.write(': heartbeat\n\n')) res.destroy();
    }, 15_000);
    res.once('close', () => { clearInterval(timer); this.clients.delete(res); });
  }
  close() {
    for (const remove of this.listeners) remove();
    this.listeners = [];
    for (const res of this.clients) res.end();
    this.clients.clear();
  }
}
