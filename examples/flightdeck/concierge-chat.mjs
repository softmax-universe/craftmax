import { randomBytes } from 'node:crypto';
import { validNativeChat } from './native-chat-text.mjs';
import { runConcierge } from './fast-concierge.mjs';
import { latencyDispatch } from './turn-latency.mjs';
import { conciergeFace } from './concierge-face.mjs';
import { routingContext, ownerSnapshot } from './native-concierge-context.mjs';
import { steeringAck } from './steering-ack.mjs';
import { failureTerminal, terminal } from './native-chat-text.mjs';
  // Pin route/custody/Stop generation across inference and the deferred handoff.
export async function conciergeChatTo(deps, target, text, turn, ownerSnapshotJson, { stillCurrent = () => true, receipt, scoped = true, preempt = scoped } = {}) {
    const { latestInputs, nextInput, isLive, pinHelper, getAdmission, products, telemetry, states, primitives, sidecar, port, productFor, output, faceReplyTimeoutMs, slowChatTo, stop, fail, hud, queueWhileBusy, primitiveTarget, isOpen, parcelAssigned = () => false } = deps;
    if (!validNativeChat(text)) throw Error('Invalid native owner chat');
    if (!isLive(target)) throw Error('Pinned helper/owner is not live');
    const input = nextInput();
    const pin = pinHelper(target), admission = getAdmission(), currentInput = () => (latestInputs.get(target) ?? 0) <= input;
    const live = () => isOpen() && currentInput() && pin() && admission === getAdmission() && stillCurrent();
    const correlation = receipt?.id ?? randomBytes(16).toString('hex');
    const wasBusy = products.get(target)?.turnBusy === true;
    // Mid-build: no further unstarted op of the running batch starts while Fast triages this message.
    const releaseHold = wasBusy ? products.get(target).holdForSteer() : () => {};
    let shown, faceDelivery, faceSequence = 0;
    const forwarded = { echoed: false, correlation, stillCurrent: () => currentInput() && stillCurrent(), scoped, preempt, shownReply: () => shown };
    const speakAck = text => conciergeFace({
      ensureProduct: () => products.has(target) ? undefined : productFor(target), live,
      speak: signal => output(target)({ concierge: true, type: 'speech.speak_chunk', action: { id: correlation + '-face-' + ++faceSequence, correlation_id: correlation, args: { text } } }, signal),
      warn: warning => sidecar.error(warning), timeoutMs: faceReplyTimeoutMs });
    // Keep quick Fast answers single-shot; a slow provider must not leave the
    // owner waiting in silence. This timer races inference, never gates Slow.
    const initialAck = () => {
      if (wasBusy || !live() || forwarded.concierge_reply) return;
      forwarded.concierge_reply = 'Let me check that.';
      void speakAck(forwarded.concierge_reply).then(value => { shown = value; }, fail);
    };
    const ackTimer = !wasBusy ? setTimeout(initialAck, 250) : undefined;
    try {
    const ctx = telemetry.ctx(target);
    const effectiveOwnerSnapshotJson = ownerSnapshotJson ?? (states.get(target)?.data?.owner?.snapshot ? JSON.stringify(states.get(target).data.owner.snapshot) : undefined);
    telemetry.hop('deck', 'fast', wasBusy ? 'user.steer' : 'user.request', 'owner concierge request', { correlation_id: correlation });
    let result;
    try {
      result = await runConcierge({ primitives, dispatch: latencyDispatch(sidecar.latency, correlation, port.dispatch), text, correlation_id: correlation,
        context: { ...routingContext({ target, busy: wasBusy, telemetry, product: products.get(target), snapshot: ownerSnapshot(effectiveOwnerSnapshotJson), sidecar }), timeline: sidecar.memoryContext?.timeline?.context?.(), primitive_target: primitiveTarget() } });
    } catch (error) {
      if (!currentInput()) { releaseHold(); deps.endTurn?.(target, correlation, terminal('no_progress')); return { accepted: true, superseded: true, id: correlation }; }
      if(error.message === 'concierge already pending')throw error;
      // Provider outage is visible, never a fabricated model answer. Preserve the original request.
      telemetry.hop('fast', 'slow', 'concierge.fallback', 'concierge unavailable', { ok: false, error: error.message, correlation_id: correlation });
      if (!live()) throw Error('Helper custody changed during concierge');
      // Keep the pending timer through Slow admission too. A synchronous Fast
      // failure with a quick native result needs no extra fallback preamble.
      releaseHold();
      const admitted = await slowChatTo(target, text, turn, effectiveOwnerSnapshotJson, forwarded);
      if (wasBusy && admitted?.accepted && live()) void speakAck(steeringAck()).then(value => { shown = value; }, fail);
      return admitted;
    } finally { clearTimeout(ackTimer); }
    if (!currentInput()) { releaseHold(); deps.endTurn?.(target, correlation, terminal('no_progress')); return { accepted: true, superseded: true, id: correlation }; }
    if (!live()) throw Error('Helper custody changed during concierge');
    ctx.concierge = { prompt_bytes: result.prompt_bytes, size_est: result.size_est, ms: result.ms, turns: result.turns };
    telemetry.hop('fast', 'fast', 'concierge.decision', 'bounded routing decision', { ms: result.ms, correlation_id: correlation });
    const decision = result.decision;
    if (!wasBusy && result.turns === 1) forwarded.reflex = deps.conciergeReflex?.(text, decision);
    if (decision.route_slow?.mode === 'start') latestInputs.set(target, input);
    sidecar.emit('chat.message', { id: correlation, thread: sidecar.thread, role: 'user', text, body: target, at: Date.now(), ...(wasBusy && { steering: true }) });
    forwarded.echoed = true;
    // A steering message always gets a crisp Fast acknowledgement, even when the model said nothing.
    if (wasBusy && !decision.face_reply && decision.route_slow && decision.route_slow.mode !== 'cancel')
      decision.face_reply = steeringAck();
    // Commit a steer before waiting on Face I/O. Current op settles normally;
    // the guest drops its obsolete remainder and receives the adjustment now.
    let steered = false;
    if (wasBusy && decision.route_slow && decision.route_slow.mode !== 'cancel' && !(preempt && parcelAssigned(target))) {
      const route = decision.route_slow;
      steered = !!queueWhileBusy(target, text, effectiveOwnerSnapshotJson, { ...forwarded, concierge_route: route, supersede: route.mode === 'start' });
      if (steered) releaseHold();
    }
    if (decision.face_reply) {
      telemetry.hop('fast', 'face', 'face_reply', 'immediate owner reply', { correlation_id: correlation });
      if (wasBusy) {
        shown = forwarded.concierge_reply = await (faceDelivery = speakAck(decision.face_reply));
        if (!live()) throw Error('Helper custody changed during concierge');
      } else {
        // Preserve main's nonblocking reflex handoff; reserve its preamble now.
        forwarded.concierge_reply = decision.face_reply;
        faceDelivery = speakAck(decision.face_reply);
        void faceDelivery.then(value => { shown = value; }, fail);
      }
    }
    if (decision.route_slow && !steered) {
      const endHandoff = deps.thinking?.begin?.(target) ?? (() => {});
      setImmediate(() => {
        if (!live()) { releaseHold(); endHandoff(); deps.endTurn?.(target, correlation, terminal('no_progress')); return; }
        telemetry.hop('fast', 'slow', 'route_slow', decision.route_slow.mode, { correlation_id: correlation });
        const route = decision.route_slow;
        const pending = route.mode === 'cancel' ? stop(target, { scoped })
          : slowChatTo(target, text, turn, effectiveOwnerSnapshotJson, { ...forwarded, concierge_route: route, supersede: route.mode === 'start' });
        Promise.resolve(pending).then(result => { if (route.mode === 'cancel') deps.endTurn?.(target, correlation, terminal(result?.paused ? 'stopped_by_user' : 'no_progress')); })
          .catch(error => { deps.endTurn?.(target, correlation, failureTerminal(error)); fail(error); }).finally(() => { releaseHold(); endHandoff(); });
      });
    } else { releaseHold(); if (!steered) void Promise.resolve(faceDelivery).then(value => deps.endTurn?.(target, correlation, terminal(value ? 'completed' : 'no_progress'))); }
    if (turn) hud?.admitTurn(turn, text);
    telemetry.publish();
    return { accepted: true, id: correlation, thread: sidecar.thread, concierge: true, ...(wasBusy && decision.route_slow && { steering: true }) };
    } catch (error) { releaseHold(); deps.endTurn?.(target, correlation, failureTerminal(error)); throw error; } finally { clearTimeout(ackTimer); }
  }