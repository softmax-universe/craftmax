// @ts-check
// Minimal Source RCON client (the protocol Minecraft servers speak on rcon.port). No dependencies.
// One TCP connection, one command at a time; a response is read until an empty marker packet comes back,
// so multi-packet answers are joined.
import net from 'node:net';

const AUTH = 3, EXEC = 2;

function packet(id, type, body) {
  const b = Buffer.from(body, 'utf8');
  const p = Buffer.alloc(14 + b.length);
  p.writeInt32LE(10 + b.length, 0);
  p.writeInt32LE(id, 4);
  p.writeInt32LE(type, 8);
  b.copy(p, 12);
  return p;
}

export class Rcon {
  /** @type {import('node:net').Socket | undefined} */
  sock;
  /** @param {{host?: string, port: number, password: string, timeoutMs?: number, signal?: AbortSignal}} o */
  static async connect({ host = '127.0.0.1', port, password, timeoutMs = 10_000, signal }) {
    signal?.throwIfAborted();
    const r = new Rcon(timeoutMs);
    const abort = () => { r.#failAll(signal.reason); r.close(); };
    signal?.addEventListener('abort', abort, {once:true});
    try {
      await new Promise(/** @param {(value?: void) => void} resolve */ (resolve, reject) => {
        const timer = setTimeout(() => { r.close(); reject(new Error('rcon connect timeout')); }, timeoutMs);
        /** @param {Error} [error] */
        const done = error => { clearTimeout(timer); error ? reject(error) : resolve(); };
        try {
          r.sock = net.createConnection({ host, port }, () => done());
          r.sock.once('error', done);
          r.sock.once('close', () => done(signal?.aborted ? signal.reason : new Error('rcon connection closed')));
        } catch (error) { done(error); }
      });
      signal?.throwIfAborted();
      r.sock.on('data', (d) => r.#onData(d));
      r.sock.on('error', (e) => r.#failAll(e));
      r.sock.on('close', () => r.#failAll(new Error('rcon connection closed')));
      const res = await r.#send(AUTH, password);
      signal?.throwIfAborted();
      if (res.id === -1) throw new Error('rcon: wrong password');
      return r;
    } catch (error) {
      r.close(); throw error;
    } finally {
      signal?.removeEventListener('abort', abort);
    }
  }

  constructor(timeoutMs) { this.timeoutMs = timeoutMs; this.buf = Buffer.alloc(0); this.nextId = 1; this.waiting = new Map(); this.queue = Promise.resolve(); }

  /** Run one command with an optional custody check at dispatch. */
  run(command, admit = () => true) {
    const p = this.queue.then(() => {
      if (!admit()) throw new Error('RCON command custody revoked');
      return this.#exec(command);
    }).catch(e => { throw new Error(`RCON ${command}: ${e.message}`, { cause: e }); });
    this.queue = p.catch(() => {});
    return p;
  }

  close() { this.sock?.destroy(); }

  async #exec(command) {
    const id = this.nextId++;
    const marker = this.nextId++;
    const parts = [];
    let markerSent = false;
    const done = new Promise((resolve, reject) => {
      const cleanup = () => { clearTimeout(timer); this.waiting.delete(id); this.waiting.delete(marker); };
      const fail = error => { cleanup(); reject(error); };
      const timer = setTimeout(() => fail(new Error(`rcon timeout: ${command}`)), this.timeoutMs);
      this.waiting.set(id, { push: (body) => {
        parts.push(body);
        // Paper's RCON parser closes when EXEC and marker arrive in one read.
        // Wait for the first response (even empty) before sending the marker.
        // The server finishes all command packets before handling that marker.
        if (!markerSent) {
          markerSent = true;
          this.sock.write(packet(marker, 200, ''));
        }
      }, reject: fail });
      this.waiting.set(marker, { push: () => { cleanup(); resolve(parts.join('')); }, reject: fail });
    });
    this.sock.write(packet(id, EXEC, command));
    return done;
  }

  #send(type, body) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const cleanup = () => { clearTimeout(timer); this.waiting.delete(id); this.waiting.delete(-1); };
      const timer = setTimeout(() => { cleanup(); reject(new Error('rcon auth timeout')); }, this.timeoutMs);
      // The server answers with our id, or with -1 for a wrong password.
      const h = { push: (b, gotId) => { cleanup(); resolve({ id: gotId, body: b }); }, reject: e => { cleanup(); reject(e); } };
      this.waiting.set(id, h);
      this.waiting.set(-1, h);
      this.sock.write(packet(id, type, body));
    });
  }

  #onData(d) {
    this.buf = Buffer.concat([this.buf, d]);
    while (this.buf.length >= 4) {
      const len = this.buf.readInt32LE(0);
      if (this.buf.length < 4 + len) break;
      const id = this.buf.readInt32LE(4);
      const body = this.buf.toString('utf8', 12, 4 + len - 2);
      this.buf = this.buf.subarray(4 + len);
      this.waiting.get(id)?.push(body, id);
    }
  }

  #failAll(e) {
    for (const w of this.waiting.values()) w.reject(e);
    this.waiting.clear();
  }
}