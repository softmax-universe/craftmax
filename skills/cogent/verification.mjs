// Host-owned postconditions. A policy's done flag and action receipts are not world proof.
import { intentCells } from './intent.mjs';
import { capability } from './adapter.mjs';
import { validateContract, validateReceipt } from './schema.mjs';
const key = p => `${p.x},${p.y},${p.z}`;
// Recovery records uncertainty only; it never reconciles or replays the intent.
export function recordInterruptedRun(state) {
  state.status = 'outcome_unknown';
  state.evidence = { task: state.task.id, skill: state.task.skill,
    ...(state.binding.skillDigest ? { digest: state.binding.skillDigest } : {}),
    outcome: 'unknown', reason: state.error ?? 'interrupted action' };
}
export async function readDestination(runner) {
  const { config, task } = runner;
  if (!config.container) throw new Error('verification unavailable: mc.view_container sensor mapping required');
  const payload = { body: config.body, deadline_s: 10, args: { ...task.params.destination } };
  validateContract(payload, 'ops/mc.view_container.json');
  capability(await runner.app(), 'pull', config.container, payload);
  const result = validateReceipt(await runner.io.pull(config.container, payload, config.app), 'mc.view_container');
  if (result.status !== 'done') throw new Error('verification failed: destination container could not be observed');
  const seen = new Set();
  let count = 0;
  for (const item of result.evidence.items) {
    if (seen.has(item.slot)) throw new Error('verification failed: duplicate container slot');
    seen.add(item.slot);
    if (item.item === task.params.item) count += item.count;
  }
  return count;
}
export async function prepareVerification(runner, op, payload) {
  if (runner.task.skill === 'build-shelter' && op === 'mc.blueprint') {
    runner.state.expectation = { cells: intentCells(op, payload.args), block: payload.args.block };
  }
  if (runner.task.skill === 'haul' && op === 'mc.store') {
    const count = await readDestination(runner);
    runner.state.haulProof ??= { baseline: count, delivered: 0 };
    if (count !== runner.state.haulProof.baseline + runner.state.haulProof.delivered) throw new Error('verification failed: destination changed between deliveries');
  }
}
export async function verifyCompletion(runner, obs) {
  if (runner.task.skill === 'build-shelter') {
    const expected = runner.state.expectation;
    if (!expected?.cells?.length) throw new Error('verification failed: no dispatched build expectation');
    const seen = new Map();
    for (const block of obs.observedBlocks) {
      const k = key(block.pos);
      if (seen.has(k) && seen.get(k) !== block.name) throw new Error('verification failed: conflicting block observations');
      seen.set(k, block.name);
    }
    const missing = expected.cells.filter(p => seen.get(key(p)) !== expected.block);
    if (missing.length) throw new Error(`verification failed: ${missing.length} build cells missing, occluded or incorrect`);
    return { outcome: 'verified', source: 'mc.state/mc.query', observedAt: obs.observedAt, cells: expected.cells.length };
  }
  if (runner.task.skill === 'haul') {
    const proof = runner.state.haulProof;
    const observed = await readDestination(runner);
    if (!proof || proof.delivered !== runner.task.params.count || observed !== proof.baseline + runner.task.params.count) throw new Error('verification failed: destination item delta does not match requested count');
    return { outcome: 'verified', source: 'mc.view_container', baseline: proof.baseline, observed, count: proof.delivered };
  }
  return { outcome: 'unverified', reason: 'no host-owned world postcondition for this skill' };
}
