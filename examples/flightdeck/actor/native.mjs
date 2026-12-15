import { minecraftPrograms, programParams } from './programs.mjs';
import { actWithApproach } from '../native-approach.mjs';

let runtime;
// Literal package import; build.sh prepares the pinned Coglet source checkout.
const sdk = () => runtime ??= import('#coglet-actor');

// Thin Minecraft binding. The upstream ActorRunner owns workers, generations,
// execution limits and replacement drain. No model port crosses this boundary.
export async function actorFor(product) {
  if (product.actor) return product.actor;
  const { ActorRunner } = await sdk();
  product.actor ??= new ActorRunner({ bodyId: product.body, programs: { ...minecraftPrograms },
    primitives: Object.fromEntries((product.advertisedOps ?? []).map(op => [op, {}])),
    timeoutMs: 3600000, maxActs: 100000, maxActionsPerSecond: 1000,
    state: () => product.observation ? JSON.parse(product.observation) : {},
    onProgress: event => product.onAction('actor.progress', { ...event, body: product.body }),
    onEscalate: event => product.onAction('actor.escalate', { ...event, body: product.body }),
    act: async (op, args, { signal }) => {
      const epoch = product.epoch, goal = product.activeGoal, turn = product.turnCorrelation;
      const current = () => !signal.aborted && product.current(epoch) && goal === product.activeGoal && !product.needsRecovery;
      while (product.steerHold && current()) await product.steerHold.promise;
      if (!current()) throw Error('Actor action not dispatched');
      if (!product.advertisedOps?.includes(op)) throw Error('Actor primitive unavailable');
      product.lease ??= product.bodyBinding.acquire('slow');
      const binding = product.bodyBinding, lease = product.lease;
      let stopping;
      const stop = () => {
        stopping ??= Promise.resolve().then(() => binding.pause(lease)).then(result => {
          if (!result.paused) { product.needsRecovery = true; throw Error('Actor Stop unconfirmed'); }
          if (product.bodyBinding === binding && product.lease === lease) product.lease = undefined;
        });
        stopping.catch(() => {});
      };
      signal.addEventListener('abort', stop, { once: true });
      const action_id = `${product.body}:actor:${product.actor.generation}:${++product.actorSteps}`;
      product.onAction('action.start', { id: action_id, body: product.body, op, args, message_id: product.turnCorrelation });
      try {
        // Final lease admission fences work queued behind pacing or callbacks.
        const act = (operation, input, deadline_s) => binding.act(lease, operation, input, { deadline_s, admit: current });
        const receipt = await actWithApproach({ act, op, args, deadline_s: 10,
          playProfile: product.playProfile, shouldContinue: current });
        // Drain Stop first, but retain physical history even if it was refused.
        // The finally block still propagates failure and preserves recovery.
        await stopping?.catch(() => {});
        if (receipt?.source === 'adapter') product.actorDispatched = (product.actorDispatched ?? 0) + 1;
        // Historical physical facts survive steering; they grant no new authority.
        await product.rememberReceipt(op, args, receipt, current());
        product.observeBuild({ op, args, receipt, turn });
        product.onAction('action.result', { id: action_id, body: product.body, op, args, receipt, superseded: !current(), message_id: turn });
        return receipt;
      } finally {
        signal.removeEventListener('abort', stop);
        await stopping;
      }
    },
  });
  product.actorSteps ??= 0;
  return product.actor;
}

export async function runActor(output, epoch) {
  if (output.guest !== 'product' || typeof output.action?.args?.args_json !== 'string') throw Error('unbound Actor assignment');
  const { program, params } = JSON.parse(output.action.args.args_json);
  const actor = await actorFor(this);
  this.check(epoch);
  if (output.goal !== this.activeGoal) return { status: 'cancelled' };
  // Learned data recipes arrive only after guest validation. Compile their
  // literal primitive sequence to the same sandboxed executable as build_plan.
  // No model or arbitrary JS evaluation in the host.
  if (/^learned_[a-z_]+$/.test(program)) {
    if (!Array.isArray(params?.steps) || !params.steps.length || params.steps.length > 32 ||
        params.steps.some(s => !this.advertisedOps?.includes(s?.op) || !s.op.startsWith('mc.')))
      throw Error('invalid learned Actor recipe');
    actor.programs[program] = minecraftPrograms.build_plan;
  }
  const before = this.actorDispatched ?? 0;
  const terminal = await actor.assignProgram({ program, params: programParams(program, params) }).done;
  return { ...terminal, dispatched: (this.actorDispatched ?? 0) > before };
}
