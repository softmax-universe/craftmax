// Thin JSONL transport for the pinned Rust test owner, not a Mineflayer emulation.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export class AzaleaScriptedOwner {
  constructor({ binary = process.env.AZALEA_OWNER_BIN ?? fileURLToPath(new URL('../test-clients/azalea-owner/target/debug/craftmax-azalea-owner', import.meta.url)), signal } = {}) {
    signal?.throwIfAborted();
    this.pending = new Map(); this.sequence = 0; this.buffer = ''; this.closed = false;
    this.child = spawn(binary, [], { stdio: ['pipe', 'pipe', 'pipe'] });
    // Never retain unbounded upstream diagnostics or mix them with observations.
    this.child.stderr.resume();
    this.exited = new Promise(resolve => this.child.once('close', () => {
      this.closed = true; this.fail(new Error('azalea owner exited')); resolve();
    }));
    this.child.on('error', e => { this.lastError = e; this.fail(e); });
    this.child.stdin.on('error', e => this.fail(e));
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', chunk => {
      this.buffer += chunk;
      if (this.buffer.length > 65536) return this.stop(new Error('azalea output overflow'));
      let end;
      while ((end = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, end); this.buffer = this.buffer.slice(end + 1);
        let row;
        try { row = JSON.parse(line); } catch { this.stop(new Error('invalid azalea JSONL')); return; }
        if (row.id === null && row.kind === 'rejected') { this.stop(new Error(`azalea ${row.detail?.code ?? 'invalid_reply'}`)); return; }
        if (row.kind === 'closed') { this.fail(new Error(`azalea closed: ${row.detail?.reason}`)); continue; }
        const p = this.pending.get(row.id);
        if (!p || row.kind === 'accepted') continue;
        clearTimeout(p.timer); this.pending.delete(row.id);
        if (row.kind === 'observation' || row.kind === 'shutdown') p.resolve(row.detail);
        else p.reject(new Error(`azalea ${row.detail?.code ?? 'invalid_reply'}: ${row.detail?.message ?? ''}`));
      }
    });
    this.abort = () => this.stop(signal.reason ?? new Error('aborted'));
    signal?.addEventListener('abort', this.abort, { once: true });
    this.exited.then(() => signal?.removeEventListener('abort', this.abort));
    if (signal?.aborted) this.abort();
  }
  fail(error) {
    for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(error); }
    this.pending.clear();
  }
  stop(error) { this.fail(error); this.child.kill('SIGTERM'); }
  request(op, args = {}, deadlineMs = 5000) {
    if (this.closed || this.child.killed) return Promise.reject(new Error('azalea owner closed'));
    if (!Number.isInteger(deadlineMs) || deadlineMs < 1 || deadlineMs > 60000) return Promise.reject(new Error('invalid deadline'));
    if (this.pending.size >= 8) return Promise.reject(new Error('azalea command queue full'));
    const id = String(++this.sequence);
    const line = JSON.stringify({ ...args, id, op, deadline_ms: deadlineMs }) + '\n';
    if (Buffer.byteLength(line) > 4096) return Promise.reject(new Error('azalea command too large'));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.stop(new Error(`azalea ${op} deadline`)), deadlineMs + 1500);
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin.write(line);
    });
  }
  chat(text) { return this.request('chat', { text }); }
  walk(direction, durationMs) { return this.request('walk', { direction, duration_ms: durationMs }, durationMs + 3000); }
  look(yaw, pitch) { return this.request('look', { yaw, pitch }); }
  point(x, y, z) { return this.request('point', { x, y, z }); }
  async quit() {
    try { if (!this.closed && !this.child.killed) await this.request('shutdown', {}, 1000); }
    finally {
      this.child.stdin.end();
      const timer = setTimeout(() => this.child.kill('SIGKILL'), 2500);
      await this.exited; clearTimeout(timer);
    }
  }
}
export async function joinAzaleaOwner({ host = '127.0.0.1', port, username = 'Owner', spawnTimeoutMs = 60000, ...options }) {
  const owner = new AzaleaScriptedOwner(options);
  try {
    await owner.request('join', { address: `${host.includes(':') ? `[${host}]` : host}:${port}`, username }, spawnTimeoutMs);
    return owner;
  } catch (error) { await owner.quit().catch(() => {}); throw error; }
}
