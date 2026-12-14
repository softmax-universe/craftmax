import { startWatchdog } from './watchdog.mjs';
import { actionOutcome } from './outcome.mjs';

export function watchNativeTurn(target, product, id, { sidecar, ownedRoute, bodies, watchdogTurns, products, isLive, directWork,
  isClosing, isActive, clearFace, refresh }) {
    for (const stall of sidecar.view.watchdog_stalls ?? []) {
      if (stall.body === target) sidecar.emit('watchdog.clear', stall);
    }
    const thread = sidecar.thread, route = ownedRoute(target);
    // chat() may run its own recovery Stop (epoch+1) before the first action; the
    // turn binds its epoch at that first action, never earlier.
    let epoch = product.epoch;
    const stopEpoch = bodies.get(target)?.owner?.stop_epoch;
    const task = { id, conversation_id: thread, status: 'in_progress', revision: epoch };
    const turn = { id, product, bound: false, bind() {
      if (turn.bound) return;
      turn.bound = true; epoch = product.epoch; task.revision = epoch;
    } };
    const ownsTurn = () => !isClosing() && watchdogTurns.get(target) === turn && products.get(target) === product;
    const ownsRoute = () => ownsTurn() && isLive(target) && ownedRoute(target) === route && !directWork.has(target);
    const canStop = () => ownsRoute() && typeof stopEpoch === 'string' && stopEpoch.length > 0 &&
      bodies.get(target)?.owner?.stop_epoch === stopEpoch &&
      (product.epoch === epoch || product.epoch === epoch + 1);
    const observer = turn.observer = {
      thread, view: { goals: [], tasks: [] },
      emit(type, data) {
        if (type !== 'watchdog.stall' && type !== 'watchdog.clear') return;
        if (!ownsTurn()) return;
        if (isActive(target)) clearFace();
        sidecar.emit(type, data);
        refresh();
      },
      error: data => { if (ownsTurn()) sidecar.error(data); },
    };
    turn.watchdog = startWatchdog({ sidecar: observer, body: target,
      resolveTask: key => key === id ? task : undefined,
      pause: async request => {
        if (request.kind !== 'task' || request.id !== id || !ownsTurn() ||
          product.epoch !== epoch || !product.turnBusy || !product.busy) throw Error('Native watchdog turn retired');
        turn.retiring = true;
        try {
          if (!canStop()) throw Error('Native watchdog Stop custody revoked');
          const result = await product.pause({ route, admit: canStop, stopEpoch });
          if (!result.paused) throw Error('Native watchdog Stop unconfirmed');
          return { paused: true, isCurrent: () => canStop() && product.epoch === epoch + 1 && !product.closed };
        } catch (error) {
          // A refused Stop or failed cancellation must leave this producer
          // fenced even if Paper or the guest never acknowledged retirement.
          await product.close();
          throw error;
        }
      },
    });
    watchdogTurns.set(target, turn);
    return turn;
  }

export function emitNativeWatchdogAction({ watchdogTurns, target, product, sidecar, refresh }, type, value) {
        if (type === 'turn.stage') { sidecar.latency.stage(value.id, value); return; }
        if (type === 'turn.dispatch') { sidecar.latency.milestone(value.id, 'submit_to_first_action_ms'); return; }
        const turn = watchdogTurns.get(target);
        const task_id = turn?.product === product && turn.id === value.message_id ? turn.id : undefined;
        const event = { ...value, ...(task_id ? { task_id } : {}),
          ...(value.receipt ? actionOutcome(value.receipt) : {}) };
        sidecar.emit(type, event);
        if (task_id) {
          turn.bind();
          turn.observer.emit(type, event);
          // Inspect before forwarding this receipt to the guest. Fast loops can
          // exhaust their entire action budget between scheduled inspections.
          if (type === 'action.result') turn.inspection = turn.watchdog.tick();
        }
        refresh();
}

export async function settleNativeTurn({ watchdogTurns, target, watch, sidecar, refresh }) {
  try { await watch.inspection; }
  catch { sidecar.error({ code: 'watchdog.error', message: 'Native watchdog inspection failed' }); }
  finally {
    watch.watchdog.close();
    if (watchdogTurns.get(target) === watch) watchdogTurns.delete(target);
    refresh();
  }
}
export { TERMINAL_REASONS, terminal, failureTerminal } from './native-chat-text.mjs';
import { terminal } from './native-chat-text.mjs';
export function terminalLedger(sidecar) {
  const ended = new Map();
  return (body, id, value) => {
    if (!id || ended.has(id)) return;
    ended.set(id, value);
    if (ended.size > 200) ended.delete(ended.keys().next().value);
    const data = { id, body, terminal: terminal(value.reason, value.provider_route), at: Date.now() };
    sidecar.emit('turn.terminal', data);
    sidecar.emit('state.update', { status: { ...sidecar.view.status, last_terminal: data } });
    if (data.terminal.reason !== 'completed') sidecar.error({ body, message_id: id, terminal: data.terminal,
      message: `Turn ended: ${data.terminal.reason}${data.terminal.provider_route ? ' · ' + data.terminal.provider_route : ''}` });
  };
}