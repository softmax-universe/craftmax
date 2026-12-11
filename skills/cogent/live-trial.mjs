import { randomUUID } from 'node:crypto';
import { MinecraftRunner } from './runner.mjs';
import { checkConfig } from './adapter.mjs';

export class LiveTrialError extends Error {
  constructor(message, { fatal = false, cause } = {}) {
    super(message, { cause });
    this.name = 'LiveTrialError';
    this.fatal = fatal;
  }
}

/**
 * Trusted host wiring only; no simulator, generated callback or default world.
 *
 * io: MinecraftRunner registry/pull/act interface. act must await a terminal
 * adapter receipt; transport loss must throw (never retry an uncertain send).
 * config: explicit app/body/owner, state/query sensors and mc.* operation map.
 * port.snapshot({phase,trialId}): fresh authoritative world/objective snapshot.
 * port.verifyExpectedDelta({before,after,receipts,observation,trialId}): true only
 * when receipts AND fresh world state prove the host's request-specific goal.
 * port.cleanup({before,receipts,trialId,reason}): scoped rollback, then readback;
 * return exactly true only when restoration is verified. Must not affect others.
 * Port methods and IO must have host-enforced deadlines; racing a timeout here
 * could leave an action/rollback running while a retry mutates the same world.
 *
 * Use one verifier per synthesis request; success consumes it. Failed known
 * outcomes are rolled back before rejection; uncertainty retires it WITHOUT new
 * mutations (including rollback), leaving reconciliation to the trusted host.
 * The skill argument is the sandboxSkill definition supplied by synthesizeSkill;
 * neither the port nor any other host function enters its observation/memory.
 */
export function createLiveTrialVerifier({ io, config, port, maxTrials = 3 }) {
  for (const method of ['registry', 'pull', 'act']) {
    if (typeof io?.[method] !== 'function') throw new Error(`live trial IO requires ${method}`);
  }
  for (const method of ['snapshot', 'verifyExpectedDelta', 'cleanup']) {
    if (typeof port?.[method] !== 'function') throw new Error(`live trial port requires ${method}`);
  }
  if (!Number.isInteger(maxTrials) || maxTrials < 1 || maxTrials > 3) throw new Error('maxTrials must be 1..3');
  const pinnedConfig = structuredClone(checkConfig(config));
  let trials = 0, busy = false, retired = false;
  return async function verifyCandidate({ skill, advertisedOps, maxTicks = 200 }) {
    if (retired || busy || trials >= maxTrials) {
      throw new LiveTrialError('live trial retired, busy or trial budget exhausted', { fatal: true });
    }
    if (!skill?.synthesized || typeof skill.policy !== 'function' || !skill.digest) throw new LiveTrialError('sandboxed synthesized skill required', { fatal: true });
    if (!Number.isInteger(maxTicks) || maxTicks < 1 || maxTicks > 200) throw new LiveTrialError('maxTicks must be 1..200', { fatal: true });
    if (!Array.isArray(advertisedOps) || skill.requiredOps.some(op => !advertisedOps.includes(op))) throw new LiveTrialError('unadvertised required operation', { fatal: true });
    busy = true;
    trials++;
    const trialId = `live-${randomUUID()}`, receipts = [];
    let before, captured = false, runner, ticks = 0, invalidReceipt = false;
    const context = () => ({ trialId, before: structuredClone(before), receipts: structuredClone(receipts) });
    try {
      before = structuredClone(await port.snapshot({ phase: 'before', trialId }));
      if (before === undefined || before === null) throw new LiveTrialError('live baseline unavailable', { fatal: true });
      captured = true;
      const bounded = { ...pinnedConfig, maxTicks, operations: Object.fromEntries(Object.entries(pinnedConfig.operations).filter(([op]) => advertisedOps.includes(op) && skill.requiredOps.includes(op))) };
      const guarded = { registry: io.registry.bind(io), pull: io.pull.bind(io) };
      guarded.act = async (name, payload, app) => {
        const op = Object.keys(bounded.operations).find(key => bounded.operations[key] === name);
        const entry = { op, name, payload: structuredClone(payload) };
        receipts.push(entry); // Preserve uncertain intent for host reconciliation.
        const raw = await io.act(name, payload, app);
        entry.receipt = structuredClone(raw);
        if (raw?.code === 'outcome_unknown' || raw?.unknown === true) throw new Error('uncertain adapter receipt');
        runner.validateActReceipt(raw, op, payload);
        if (raw.status !== 'done') invalidReceipt = true;
        return raw;
      };
      runner = new MinecraftRunner({ io: guarded, config: bounded, task: { id: trialId, skill: skill.id, params: {} }, skillLibrary: { [skill.id]: skill } });
      for (ticks = 1; ticks <= maxTicks; ticks++) {
        const result = await runner.tick();
        if (result.unknown || result.status === 'outcome_unknown') throw new LiveTrialError(result.error ?? 'outcome unknown', { fatal: true });
        if (invalidReceipt) throw new LiveTrialError('live action did not return a done receipt');
        if (result.status === 'running') continue;
        if (!result.done) throw new LiveTrialError(`live trial failed: ${result.failed ?? result.status}`);
        if (!receipts.length) throw new LiveTrialError('live trial has no successful action receipt');
        // Pull again after the final candidate tick, and independently snapshot
        // the host objective; generated `done` is never an objective witness.
        const observation = await runner.observe();
        if (observation.bodyTask !== null) throw new LiveTrialError('body busy after trial', { fatal: true });
        const after = structuredClone(await port.snapshot({ phase: 'after', trialId }));
        if (after === undefined || after === null || await port.verifyExpectedDelta({ ...context(), after, observation }) !== true) throw new LiveTrialError('live ExpectedDelta objective not satisfied');
        retired = true; // A completed request must never dispatch its trial again.
        return { status: 'done', mode: 'live', ticks, successfulActs: receipts.length, receipts: structuredClone(receipts) };
      }
      throw new LiveTrialError('live trial tick budget exhausted');
    } catch (error) {
      if (error?.fatal === true || runner?.state.status === 'outcome_unknown') {
        retired = true;
        throw new LiveTrialError(String(error?.message ?? error), { fatal: true, cause: error });
      }
      if (!captured) {
        retired = true;
        throw new LiveTrialError(`live baseline failed: ${error?.message ?? error}`, { fatal: true, cause: error });
      }
      try {
        if (await port.cleanup({ ...context(), reason: String(error?.message ?? error) }) !== true) throw new Error('restoration not verified');
      } catch (cleanupError) {
        retired = true;
        throw new LiveTrialError(`live cleanup failed: ${cleanupError?.message ?? cleanupError}; trial: ${error?.message ?? error}`, { fatal: true, cause: cleanupError });
      }
      throw new LiveTrialError(String(error?.message ?? error), { cause: error });
    } finally { busy = false; }
  };
}
