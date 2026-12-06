// Adapter-owned real client composites over the clean, pinned body/toolkit.
// The task port still owns admission, monotonic deadlines and refusal fencing.
import { performance } from 'node:perf_hooks';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// GoalFollow's default invalidation uses its END radius too: at radius1 it
// waits for two whole owner cells before replanning. The adapter separates the
// live-target update cadence from the requested stopping radius, retaining the
// pinned goal's heuristic/end predicate and all real pathfinder movement.
export function liveFollowGoal(pf,entity,distance) {
  return new class extends pf.goals.GoalFollow {
    hasChanged() {
      const p=entity.position, x=Math.floor(p.x),y=Math.floor(p.y),z=Math.floor(p.z);
      if(this.x===x && this.y===y && this.z===z) return false;
      this.x=x;this.y=y;this.z=z;return true;
    }
  }(entity,distance);
}

export function withContinuousFollow(body, bot, pf) {
  let active = null;
  const receipts = [];
  const release = () => {
    bot.pathfinder.setGoal(null);
    bot.clearControlStates();
  };
  const api = {
    start(spec) {
      if (spec.kind !== 'follow') return body.start(spec);
      if (active || body.running || !body.unwound) throw new Error('executor still owns input');
      const record = { tag: spec.tag, sessionId: spec.sessionId, kind: spec.kind,
        status: 'running', code: 'running', cleanup: 'pending', completion: 'pending' };
      active = record;
      record.promise = (async () => {
        try {
          const entity = bot.players[spec.player]?.entity;
          if (!entity) throw new Error('owner not loaded');
          const movements = new pf.Movements(bot);
          movements.canDig = false; movements.allow1by1towers = false;
          movements.scafoldingBlocks = []; movements.canOpenDoors = false;
          bot.pathfinder.setMovements(movements);
          // GoalFollow reads the same live entity every physics tick. A snapshot
          // goto followed by a 500ms sleep cannot keep the requested wire bound.
          bot.pathfinder.setGoal(liveFollowGoal(pf,entity,spec.dist), true);
          const until = performance.now() + spec.seconds * 1000;
          while (!record.cancelled && performance.now() < until) {
            if (bot.players[spec.player]?.entity !== entity) throw new Error('owner changed');
            await sleep(20);
          }
          record.status = record.cancelled ? 'cancelled' : 'done';
          record.code = record.cancelled ? 'cancelled' : 'time_up';
          record.completion = 'settled';
        } catch (error) {
          record.status = 'failed'; record.code = 'execution_failed';
          record.note = error.message;
        } finally {
          try { release(); record.cleanup = 'released'; }
          finally {
            receipts.push({ ...record, promise: undefined });
            if(receipts.length>16) receipts.shift();
            active = null;
          }
        }
      })();
      // A failed release remains unconfirmed; the task-port cleanup fence owns it.
      record.promise.catch(() => {});
    },
    cancel(note) {
      if (!active) return body.cancel(note);
      active.cancelled = true;
      release();
    },
    advance(frame) { if (!active) return body.advance(frame); },
    // Each producer keeps its own bounded history. Never let historical follow
    // results truncate the newest base receipt that the task port is awaiting.
    results() { return [...body.results().slice(-16), ...receipts]; },
    status() { return active ? { kind: 'follow', status: 'running' } : body.status(); },
  };
  return new Proxy(body, { get(target, key) {
    if (key === 'running') return !!active || target.running;
    if (key === 'unwound') return !active && target.unwound;
    if (key === 'kind') return active ? 'follow' : target.kind;
    return key in api ? api[key] : Reflect.get(target, key);
  } });
}
