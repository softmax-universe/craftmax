import { spawn } from 'node:child_process';

export const COGLET_REVISION = 'ec14f14f32c92c58e2412e94c305baea4963e6d8';

// Trusted-local JSONL only. Never retry a command whose commit is uncertain.
export class CogletProcess {
  constructor({ bin, args = [], maxBytes = 32768, timeoutMs = 5000, maxPending = 16 }) {
    this.maxBytes = maxBytes;
    this.timeoutMs = timeoutMs;
    this.maxPending = maxPending;
    this.pending = new Map();
    this.nextId = 0;
    this.buffer = Buffer.alloc(0);
    this.closed = false;
    this.child = spawn(bin, args, { stdio: ['pipe', 'pipe', 'pipe'], shell: false });
    this.child.stderr.resume();
    this.child.on('error', error => this.fail(error));
    this.child.on('exit', () => this.fail(new Error('coglet process exited; outstanding effects uncertain')));
    this.child.stdin.on('error', error => this.fail(error));
    this.child.stdout.on('data', chunk => this.receive(chunk));
  }

  fail(error) {
    if (this.closed) return;
    this.closed = true;
    for (const { reject, timer } of this.pending.values()) {
      clearTimeout(timer);
      reject(error);
    }
    this.pending.clear();
    this.child.kill();
  }

  receive(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    let end;
    while ((end = this.buffer.indexOf(10)) >= 0) {
      if (end + 1 > this.maxBytes) return this.fail(new Error('oversized coglet response'));
      const line = this.buffer.subarray(0, end);
      this.buffer = this.buffer.subarray(end + 1);
      let reply;
      try { reply = JSON.parse(line.toString('utf8')); }
      catch { return this.fail(new Error('invalid coglet JSONL')); }
      if (!reply || typeof reply.ok !== 'boolean' || !this.pending.has(reply.id)) {
        return this.fail(new Error('unmatched coglet response'));
      }
      const { resolve, reject, timer } = this.pending.get(reply.id);
      clearTimeout(timer);
      this.pending.delete(reply.id);
      if (reply.ok) resolve(reply.result);
      else reject(new Error(typeof reply.error === 'string' ? reply.error : 'coglet command refused'));
    }
    if (this.buffer.length >= this.maxBytes) this.fail(new Error('oversized coglet response'));
  }

  request(command) {
    if (this.closed) return Promise.reject(new Error('coglet process closed'));
    if (this.pending.size >= this.maxPending) return Promise.reject(new Error('coglet queue full'));
    const id = ++this.nextId;
    const line = JSON.stringify({ ...command, id }) + '\n';
    if (Buffer.byteLength(line) > this.maxBytes) return Promise.reject(new Error('oversized coglet request'));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.fail(new Error('coglet deadline; effects uncertain')), this.timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin.write(line);
    });
  }

  close() { this.fail(new Error('coglet process closed; effects uncertain')); }
}
