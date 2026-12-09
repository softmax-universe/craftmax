// The demo host supplies only owner-bound AIDE IO, never raw adapter access.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { until } from './session.mjs';

export async function fastPolicy(session, cogletDir) {
  const load = file => import(pathToFileURL(join(cogletDir, 'skills/minecraft', file)));
  const [{ MinecraftRunner }, { skills }, { T }] = await Promise.all([
    load('runner.mjs'), load('library.mjs'), load('_toolbox.js'),
  ]);
  // A single-block demo command uses the same receipt-aware primitive as the
  // reusable skills. It is deliberately not a new prose/intent router.
  const library = { ...skills, 'dig-block': {
    params: { type: 'object', additionalProperties: false, required: ['x', 'y', 'z'], properties: {
      x: { type: 'integer' }, y: { type: 'integer' }, z: { type: 'integer' }, expectedBlock: { type: 'string' },
    } },
    policy(obs, mem) {
      const r = T.run(mem, obs, { kind: 'dig', ...obs.task.params, timeout: 10 });
      return r.running ? r.c : r.ok ? { done: true } : { failed: `${r.code}: ${r.note}` };
    },
  } };
  let busy = false, uncertain = false;
  return {
    async command(command, args = {}) {
      assert.ok(!busy && !uncertain, 'Policy busy or outcome unknown; reconcile before sending another command');
      assert.ok(['follow', 'stop', 'dig'].includes(command), 'Unknown demo command; use Speaker for other requests');
      busy = true;
      try {
        const bodies = (await session.call('pull', { sensor: 'mc_bodies', args: {} })).value.bodies;
        const selected = session.selected;
        const live = bodies.find(b => b.body === selected.body && b.owner.player === selected.owner.player && b.server === selected.server);
        assert.ok(live, 'Selected owner/body is no longer live');
        const task = { id: randomUUID(), skill: command === 'dig' ? 'dig-block' : 'follow-friend',
          params: command === 'follow' ? { player: live.owner.player, seconds: 1, ...args }
            : command === 'stop' ? { stop: true } : args };
        if (command === 'follow') assert.equal(task.params.player, live.owner.player, 'Cannot follow a foreign player');
        const config = { app: 'craftmax', body: live.body, owner: live.owner.player, state: 'mc_state',
          operations: Object.fromEntries(live.capabilities.ops.filter(op => ['mc.follow', 'mc.stop', 'mc.dig'].includes(op)).map(op => [op, op.replaceAll('.', '_')])) };
        const io = {
          registry: async () => ({ apps: [{ ...session.registration, connected: session.healthy() }] }),
          pull: async (sensor, args) => {
            const value = (await session.call('pull', { sensor, args })).value;
            const state = value.bodies.find(b => b.body === config.body && b.server === live.server);
            assert.ok(state && session.latest.has(config.body), 'No subscribed live state');
            const { server, ...wire } = state; return wire;
          },
          act: async (actuator, args) => {
            const receipt = (await session.call('act', { actuator, args })).result;
            assert.equal(receipt.source, 'adapter', 'Local/protocol disposition is not completion');
            session.receipts.push(receipt);
            // Paper's terminal receipt can precede its next state broadcast.
            // Wait for fresh idle state before the runner's post-act decision;
            // never treat its own just-finished task as foreign work or replay it.
            await until(async () => {
              const value = (await session.call('pull', { sensor: 'mc_state', args: { body: config.body } })).value;
              return value.bodies.some(s => s.body === config.body && s.server === live.server && s.data.task === null);
            }, 2000);
            return receipt.result;
          },
        };
        const runner = new MinecraftRunner({ io, config, task, skillLibrary: library });
        // tick() fresh-pulls state before each decision, and refuses busy bodies.
        // No await of a model, Factory task or file polling on the known path.
        for (let tick = 0; tick < 8; tick++) {
          const result = await runner.tick();
          if (result.unknown) uncertain = true;
          if (result.failed || result.unknown) throw Error(result.failed ?? result.error);
          if (result.done) return result;
        }
        throw Error('Demo command exhausted its decision budget');
      } finally { busy = false; }
    },
  };
}
