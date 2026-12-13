import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { CogletHost } from './coglet-host.mjs';
import { EpisodicTimeline, TIMELINE_COGLET, TIMELINE_LIMIT } from './episodic-timeline.mjs';
import { RequestMemory } from './request-memory.mjs';
import { mergeOwnerHistory } from './native-owner-history.mjs';

export async function initializeNativeRoot(stateRoot, bin, approved) {
  if (!approved) throw Error('Native state missing; initialize once with CRAFTMAX_INIT=1');
  mkdirSync(dirname(stateRoot), { recursive: true, mode: 0o700 });
  await promisify(execFile)(bin, ['--init', '--approve-bootstrap', stateRoot], { timeout: 30000, maxBuffer: 32768 });
}

export class NativeOwner {
  constructor({ owner, directory, env, bin, createHost, emit, refresh }) {
    const scope = createHash('sha256').update(JSON.stringify({ world: env.CRAFTMAX_WORLD ?? 'default-local', owner })).digest('hex');
    this.root = join(directory, 'coworld', scope);
    Object.assign(this, { bin, env, createHost, directory, owner });
    this.requestMemory = new RequestMemory(join(this.root, 'owner', 'requests.json'), refresh);
    this.skillGuidance = new Map();
    this.profile = {};
    this.turns = new Set();
    this.seq = Date.now() * 1000;
    this.timeline = new EpisodicTimeline({
      file: join(directory, 'episodic-timeline', scope + '.json'),
      limit: Number(env.CRAFTMAX_TIMELINE_LIMIT ?? TIMELINE_LIMIT),
      onChange: snapshot => {
        emit('memory.timeline', { body: 'owner', ...snapshot });
        emit('coglet.status', { name: TIMELINE_COGLET, health: 'running', class: 'memory',
          calls: snapshot.entries.length, data_revision: snapshot.revision });
      },
    });
    emit('memory.timeline', { body: 'owner', ...this.timeline.snapshot() });
  }
  observeProfile(profile) {
    for (const key of ['preferences', 'rules']) if (Array.isArray(profile?.[key])) {
      this.profile[key] = structuredClone(profile[key].slice(-32));
    }
  }
  // The retained body companion has already opened and checked its local state.
  adoptRetainedState() {
    mergeOwnerHistory(this);
    this.retainedState = true;
  }
  boot() {
    return this.ready ??= (async () => {
      const stateRoot = join(this.root, 'owner-services');
      if (!this.createHost && !existsSync(stateRoot))
        await initializeNativeRoot(stateRoot, this.bin, this.retainedState || this.env.CRAFTMAX_INIT === '1');
      this.host = (this.createHost ?? (options => new CogletHost(options)))({ stateRoot, bin: this.bin,
        maxResponseBytes: 1024 * 1024, onOutput: output => {
          if (!this.output) throw Error('Unexpected owner service output');
          return this.output(output);
        },
      });
      return this.host.boot();
    })();
  }
  processFactory(operation) {
    const pending = (this.factoryTail ?? Promise.resolve()).then(operation);
    this.factoryTail = pending.catch(() => {});
    return pending;
  }
  use(operation) {
    const pending = (this.tail ?? Promise.resolve()).then(async () => {
      if (this.closed) throw Error('Owner services closed');
      await this.boot();
      if (this.closed) throw Error('Owner services closed');
      return operation(this.host);
    });
    this.tail = pending.catch(() => {});
    return pending;
  }
  memoryEvent(guest, source, kind, payload, correlation_id, { check, output } = {}) {
    return this.use(async host => {
      check?.();
      const seq = ++this.seq;
      this.output = output;
      try { return await host.event(guest, { source, kind, payload, correlation_id, seq, logical_time: seq }); }
      finally { this.output = undefined; }
    });
  }
  many(op, fields, check) {
    return this.use(async host => { check?.(); return host.many(op, fields); });
  }
  async close() {
    this.closed = true;
    this.timeline.close();
    await this.ready?.catch(() => {});
    await this.host?.close();
    await this.tail;
  }
}
