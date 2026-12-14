// Installed policies only. Memory metadata is discovery, never executable authority.
import { skills, checkTask } from '../../skills/cogent/library.mjs';
import { skillRequirements } from '../../skills/cogent/capabilities.mjs';
import { ALL_OPERATIONS, normalize, translate } from '../../skills/cogent/adapter.mjs';
import { validateReceipt } from '../../skills/cogent/schema.mjs';
import { OPTIONAL_OPERATIONS, validateOptionalReceipt } from '../../skills/cogent/survival-contract.mjs';

export const cogentOps = new Set([...ALL_OPERATIONS, 'mc.query']);
const supported = (id, params, advertised, aside, library) => {
  const required = skillRequirements(id, params, library);
  return required && !aside.some(a => a.skill_id === id) &&
    // Worksite policies require a world-bound persistent route store, not just a body.
    !['mark-worksite', 'return-route'].includes(id) &&
    required.every(op => cogentOps.has(op) && advertised.includes(op) && !aside.some(a => a.skill_id === op.slice(3)));
};
export function executableSkills(advertised = [], aside = [], library = skills) {
  if (!advertised.includes('mc.query')) return [];
  return Object.entries(library).filter(([id]) => supported(id, {}, advertised, aside, library))
    .map(([id, def]) => ({ id, parameters: def.params, requires: skillRequirements(id, {}, library) }));
}

// One native guest flight, many receipt-bound primitives, no LLM turn per block.
// The parent flight remains journaled until the whole macro settles; crash recovery
// uses the normal product Stop/reconciliation path, never resumes/replays this loop.
export async function runCogentSkill({ skill, params = {}, taskId, act, state, check,
  advertised, aside = () => [], onReceipt = async () => {}, library = skills, maxTicks = 1024 }) {
  const task = checkTask({ id: taskId, skill, params }, library);
  const definition = library[skill]; // pin code across reloads
  const guard = () => {
    check();
    if (!advertised().includes('mc.query') || !supported(skill, params, advertised(), aside(), library))
      throw Error('unknown or disallowed executable skill: ' + skill);
  };
  guard();
  const mem = {};
  let last = null;
  for (let sequence = 1; sequence <= maxTicks; sequence++) {
    guard();
    const queries = {};
    for (const what of ['inventory', 'nearest_blocks', 'entities']) {
      guard();
      const outcome = await act('mc.query', { what }, 10);
      guard();
      if (outcome?.source !== 'adapter' || outcome.result?.status !== 'done') return outcome;
      if (outcome.result.evidence?.what !== what) throw Error('mismatched skill query receipt');
      queries[what] = outcome.result.evidence;
    }
    const current = state();
    const obs = normalize(current, queries, { body: current.body, task, last, sequence });
    if (obs.bodyTask !== null) throw Error('body busy during skill');
    const output = definition.policy(obs, mem) ?? {};
    if (output.failed) return { source: 'local', result: { status: 'failed', code: 'skill_failed', summary: output.failed } };
    if (output.done) return { source: 'local', result: { status: 'done', code: 'skill_done', evidence: { skill, primitives: sequence - 1 } } };
    if (!output.act) continue;
    const { op, payload } = translate(output.act, { body: state().body });
    guard();
    if (!cogentOps.has(op) || !advertised().includes(op) || aside().some(a => a.skill_id === op.slice(3)))
      throw Error('disallowed skill primitive: ' + op);
    const outcome = await act(op, payload.args, payload.deadline_s);
    // Never reinterpret a local refusal, timeout or lost receipt as successful work.
    if (outcome?.source !== 'adapter' || outcome.result?.status === 'timed_out') return outcome;
    last = { ...(OPTIONAL_OPERATIONS.includes(op)
      ? validateOptionalReceipt(outcome.result, op, payload) : validateReceipt(outcome.result, op, payload)), tag: output.act.tag };
    await onReceipt(op, payload.args, outcome);
    guard();
    if (last.status !== 'done') return outcome;
  }
  return { source: 'local', result: { status: 'failed', code: 'skill_budget_exhausted' } };
}
// Keep full schemas next to the action selector, not lossy Skill-Memory hints.
export function skillPrompt(product, prompt) {
  let document;
  try { document = JSON.parse(prompt); } catch { return prompt; }
  const available = executableSkills(product.advertisedOps, product.coworldMemory.setAside);
  if (available.length) document.executable_skills = available;
  return JSON.stringify(document);
}

export async function runNativeSkill(product, args, taskId, epoch, goal, act) {
  if (Object.keys(args).some(k => !['skill', 'params'].includes(k))) throw Error('invalid run_skill arguments');
  const check = () => {
    product.check(epoch);
    if (goal !== product.activeGoal) {
      const error = Error('skill preempted by steering'); error.steeringNotDispatched = true; throw error;
    }
  };
  try {
    const outcome = await runCogentSkill({ ...args, taskId, act, check,
      state: () => {
        const wire = { params: product.skillState };
        if (wire.params?.body !== product.body) throw Error('skill state belongs to another body');
        return wire.params;
      },
      advertised: () => product.route?.capabilities?.ops ?? [],
      aside: () => product.coworldMemory.setAside,
      onReceipt: (op, params, outcome) => product.rememberReceipt(op, params, outcome),
    });
    return outcome?.source === 'local' ? { ...outcome, source: 'skill' } : outcome;
  } catch (error) {
    // Custody/steering must retire the flight, not masquerade as a skill failure.
    check();
    if (!/unknown skill|unknown or disallowed|disallowed skill primitive|invalid run_skill|^\$:/.test(error.message)) {
      product.needsRecovery = true;
      return { source: 'skill', result: { status: 'uncertain', code: 'skill_outcome_unknown', summary: error.message } };
    }
    return { source: 'skill', result: { status: 'failed', code: 'skill_refused', summary: error.message } };
  }
}
