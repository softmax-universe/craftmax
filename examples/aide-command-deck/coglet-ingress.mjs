import { EventEmitter } from 'node:events';

// Product boundary only: this does not implement the Fast/Slow reducers.
// Consume Connector's authenticated, ordered notifications, never raw sockets.
export class CogletIngress extends EventEmitter {
  #connector; #body; #owner; #route; #metadata; #state; #epoch = 0;
  #notification; #closed; #started = false;
  constructor({connector, body, owner}) {
    super();
    if (!connector || typeof body !== 'string' || !body || typeof owner !== 'string' || !owner)
      throw Error('Connector, pinned body and owner required');
    this.#connector = connector; this.#body = body; this.#owner = owner;
    this.#notification = event => this.#accept(event);
    this.#closed = event => {
      if (event.server === this.#route?.server) this.#invalidate('transport-closed');
    };
  }
  start() {
    if (this.#started) return;
    this.#started = true;
    this.#connector.on('notification', this.#notification);
    this.#connector.on('transport-closed', this.#closed);
    // Existing route tables lack owner metadata. Wait for a fresh announcement.
  }
  close() {
    this.#connector.off('notification', this.#notification);
    this.#connector.off('transport-closed', this.#closed);
    this.#started = false;
    this.#invalidate('closed');
  }
  get ready() {
    return this.#started && !!this.#route && this.#connector.routes.get(this.#body) === this.#route
      && this.#metadata?.owner?.player === this.#owner && this.#state?.owner?.online === true;
  }
  // A capability for one observed incarnation. Final send callers must invoke
  // current() inside Connector.act's final admission predicate, not just at enqueue.
  capture() {
    if (!this.ready) return null;
    const epoch = this.#epoch, route = this.#route;
    return Object.freeze({epoch, current: () => this.ready && epoch === this.#epoch && route === this.#route});
  }
  #invalidate(reason) {
    this.#epoch++;
    this.#route = undefined; this.#metadata = undefined; this.#state = undefined;
    this.emit('revoked', {reason, epoch: this.#epoch});
  }
  #accept({server, message}) {
    const {method, params} = message;
    if (params.body !== this.#body) return;
    const route = this.#connector.routes.get(this.#body);
    if (method === 'body.gone') {
      if (server === this.#route?.server) this.#invalidate('body.gone');
      return;
    }
    if (!route || route.server !== server) return;
    if (method === 'body.appeared') {
      this.#invalidate('body.appeared');
      this.#route = route;
      this.#metadata = structuredClone(params.data);
      this.#state = structuredClone(params.data);
      return;
    }
    // Same-generation ABA and cross-server late notifications cannot regain custody.
    if (route !== this.#route) return;
    if (method === 'body.stopped') {
      this.#invalidate('body.stopped');
      return;
    }
    if (method === 'mc.state') {
      const owner = params.data.owner;
      if (owner && (owner.player !== this.#owner || owner.online !== true
          || owner.stop_epoch !== this.#metadata?.owner?.stop_epoch)) {
        this.#invalidate('owner-changed');
        return;
      }
      this.#state = structuredClone(params.data);
      if (this.ready) this.emit('world.observation', {state: structuredClone(params.data), lease: this.capture()});
    } else if (method === 'mc.heard' && this.ready && params.data.player === this.#owner) {
      this.emit('user.request', {intent: params.data.text, lease: this.capture()});
    }
  }
}
