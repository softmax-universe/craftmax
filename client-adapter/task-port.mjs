// Scheduling seam for the pinned coworld body, NOT a wire endpoint.
// A terminal receipt alone is insufficient: the executor must also release input.
import { performance } from 'node:perf_hooks';
import { randomUUID } from 'node:crypto';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const clone = value => structuredClone(value);
const TASKS = new Set(['goto', 'follow', 'dig', 'place', 'take', 'store', 'view_container', 'pickup']);
const TERMINAL = new Set(['done', 'failed', 'rejected', 'cancelled', 'timed_out']);

export class PortError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

export function createTaskPort({ body, frame, sessionId = randomUUID(), now = () => performance.now(), pollMs = 20, cleanupMs = 2000, validateAct = () => true, subscribeRefusal, cancelPending = () => {}, optionalTasks = [] }) {
  if (!Array.isArray(optionalTasks) || optionalTasks.some(k => !['eat', 'bed', 'attack', 'till_sow', 'craft', 'smelt', 'trade'].includes(k))) throw new Error('unknown optional task');
  const tasks = new Set([...TASKS, ...optionalTasks]);
  if (!(pollMs > 0 && cleanupMs > 0)) throw new Error('positive polling and cleanup budgets required');
  const receipts = new Map();
  const readReceipt = promise => promise.then(clone, error => { throw new PortError(error.code ?? 'execution_failed', error.message); });
  let active = null, closed = false, quarantined = false, serial = 0;
  const cancel = (record, reason, note) => {
    if (record.reason) return;
    record.reason = reason; record.cancelAt = now();
    try { cancelPending(reason); } catch(e) { record.cancelError=e; quarantined=true; }
    try { if (record.submitted) body.cancel(note); } catch (e) { record.cancelError = e; }
  };
  const quarantine = message => {
    quarantined = true;
    throw new PortError('cleanup_failed', message);
  };
  function valid(act, observation) {
    const answer = validateAct(clone(act), clone(observation));
    if (answer && typeof answer.then === 'function') { Promise.resolve(answer).catch(() => {}); return false; }
    return answer === true;
  }
  async function execute(record, act) {
    let protection;
    try {
      // Listen only while this execution owns input. Replays never subscribe.
      // A callback cancels immediately; the existing release/unwind fence and
      // immutable receipt cache still own completion, including cleanup errors.
      protection = subscribeRefusal?.(reason => cancel(record, reason === 'container_locked' ? 'not_in_claim' : reason === 'frozen' ? 'killed' : 'protection_refused', 'server protection refused'), clone(act));
      if (record.reason) throw new PortError(record.reason, 'cancelled before body submission');
      if (now() >= record.endAt) throw new PortError('deadline', 'deadline expired before body submission');
      const observation = frame();
      // Observation is a caller callback: it can consume the budget or re-enter
      // stop/close. Neither may be followed by a fresh submission.
      if (record.reason) throw new PortError(record.reason, 'cancelled during initial observation');
      if (now() >= record.endAt) throw new PortError('deadline', 'deadline expired during initial observation');
      if (observation.sessionId !== sessionId || !observation.connected || observation.own?.dead) {
        throw new PortError('body_gone', 'a live observation in this session is required');
      }
      // Resolve/check identity at the last synchronous submission gate. A policy
      // callback can re-enter stop/close or spend the budget, just like frame().
      if (!valid(act, observation)) throw new PortError('not_here', 'task target is not authenticated and loaded');
      if (record.reason) throw new PortError(record.reason, 'cancelled during target validation');
      if (now() >= record.endAt) throw new PortError('deadline', 'deadline expired during target validation');
      // Caller-controlled session/tag/deadline cannot replace the port's fences.
      record.submitted = true;
      body.start({ ...act, tag: record.tag, sessionId, observationSequence: observation.sequence, timeout: record.deadline_s });
      for (;;) {
        // Deadline wins even if body.start blocked or a client callback settled late.
        let t = now();
        if (!record.reason && t >= record.endAt) cancel(record, 'deadline', 'external monotonic deadline');
        let observation;
        try {
          observation = frame();
          if (observation.sessionId !== sessionId || !observation.connected || observation.own?.dead) cancel(record, 'body_gone', 'body session ended');
          if (!valid(act, observation)) cancel(record, 'target_gone', 'authenticated target disappeared');
          body.advance(observation);
        } catch (e) { cancel(record, 'body_gone', 'observation failed'); }
        t = now();
        if (!record.reason && t >= record.endAt) cancel(record, 'deadline', 'external monotonic deadline');
        const receipt = body.results().find(r => r.tag === record.tag && r.sessionId === sessionId);
        if (receipt && TERMINAL.has(receipt.status) && receipt.cleanup === 'released' && body.unwound && !body.running) {
          // A skill's settled receipt is not a wire-success claim. The endpoint must
          // still validate operation-specific evidence against its fresh observations.
          if (record.reason) return { ...clone(receipt), status: record.reason === 'deadline' ? 'timed_out' : record.reason === 'protection_refused' ? 'failed' : record.reason === 'not_in_claim' ? 'rejected' : 'cancelled', code: record.reason };
          if (receipt.status === 'done' && protection?.confirmed && !protection.confirmed()) {
            if (protection.rejected?.()) return { ...clone(receipt), status: 'failed', code: 'protection_refused' };
            // Executor is released, but local prediction is not a server effect.
            // Retain the slot and callbacks up to the original outer deadline.
            await sleep(pollMs); continue;
          }
          protection?.complete?.(receipt);
          return clone(receipt);
        }
        // A terminal-but-not-unwound executor is still the sole input owner.
        if (receipt && TERMINAL.has(receipt.status) && record.terminalAt === undefined) record.terminalAt = t;
        const cleanupAt = record.cancelAt ?? record.terminalAt;
        if (cleanupAt !== undefined && t - cleanupAt >= cleanupMs) {
          quarantine('body did not release its executor before cleanup budget');
        }
        await sleep(pollMs);
      }
    } catch (e) {
      // Even an exception from start/status/advance must not reopen the task slot
      // while submitted client calls could still be running.
      if (body.running || !body.unwound) {
        cancel(record, 'body_gone', 'task-port failure');
        quarantined = true;
      }
      throw e;
    } finally { protection?.close(); if (active === record) active = null; }
  }
  return {
    sessionId,
    get busy() { return active !== null; },
    get quarantined() { return quarantined; },
    run(id, op, args, { deadline_s = 10, expiresAt = Infinity } = {}) {
      if (typeof id !== 'string' || !id.length || id.length > 128) throw new PortError('invalid_request', 'id must be 1–128 characters');
      // Connection-scoped idempotency: changed args still replay the first result.
      // Clone on EACH read; callers cannot mutate the cached receipt or evidence.
      if (receipts.has(id)) return readReceipt(receipts.get(id));
      if (closed || quarantined) throw new PortError('unavailable', 'port closed or quarantined');
      if (active) throw new PortError('busy', 'previous executor still owns input');
      if (!Number.isFinite(deadline_s) || deadline_s < 1 || deadline_s > 60) throw new PortError('invalid_request', 'deadline_s must be 1–60');
      if (expiresAt !== Infinity && !Number.isFinite(expiresAt)) throw new PortError('invalid_request', 'expiresAt must be monotonic finite time');
      const kind = op?.startsWith('mc.') ? op.slice(3) : '';
      if (!tasks.has(kind)) throw new PortError('unsupported', 'not a task operation');
      const act = { ...clone(args), kind, ...(['goto', 'follow'].includes(kind) ? { gentle: true } : {}) };
      const record = { tag: `${sessionId}:${++serial}`, endAt: Math.min(now() + deadline_s * 1000, expiresAt), deadline_s };
      active = record;
      // Defer start until the immutable promise is cached, including synchronous
      // body callbacks which may re-enter the port.
      const promise = Promise.resolve().then(() => execute(record, act));
      record.promise = promise; receipts.set(id, promise);
      return readReceipt(promise);
    },
    async stop(reason = 'stopped') {
      if (!['stopped', 'disconnected', 'body_gone', 'killed'].includes(reason)) throw new PortError('invalid_request', 'unknown cancellation reason');
      const record = active;
      if (!record) return;
      cancel(record, reason, reason);
      await record.promise;
    },
    async close() {
      closed = true;
      if (quarantined) throw new PortError('cleanup_failed', 'quarantined port cannot release ownership');
      const record = active;
      if (record) { cancel(record, 'disconnected', 'connection closed'); await record.promise; }
    },
  };
}
