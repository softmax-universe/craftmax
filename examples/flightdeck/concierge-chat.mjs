import { randomBytes } from 'node:crypto';
import { validNativeChat } from './native-chat-text.mjs';
import { runConcierge, summarizeRequests } from './fast-concierge.mjs';
import { latencyDispatch } from './turn-latency.mjs';
import { conciergeFace } from './concierge-face.mjs';
import { steeringAck } from './steering-ack.mjs';
  // Pin route/custody/Stop generation across inference and the deferred handoff.
export async function conciergeChatTo(deps, target, text, turn, ownerSnapshotJson, { stillCurrent = () => true, receipt, scoped = true, preempt = scoped } = {}) {
    const { isLive, pinHelper, getAdmission, products, telemetry, states, primitives, sidecar, port, productFor, output, faceReplyTimeoutMs, slowChatTo, stop, fail, hud, queueWhileBusy, primitiveTarget, isOpen, parcelAssigned = () => false } = deps;
    if (!validNativeChat(text)) throw Error('Invalid native owner chat');
    if (!isLive(target)) throw Error('Pinned helper/owner is not live');
    const pin = pinHelper(target), admission = getAdmission();
    const live = () => isOpen() && pin() && admission === getAdmission() && stillCurrent();
    const correlation = receipt?.id ?? randomBytes(16).toString('hex');
    const wasBusy = products.get(target)?.turnBusy === true;
    // Mid-build: no further unstarted op of the running batch starts while Fast triages this message.
    const releaseHold = wasBusy ? products.get(target).holdForSteer() : () => {};
    let shown;
    const forwarded = { echoed: false, correlation, stillCurrent, scoped, preempt, shownReply: () => shown };
    const speakAck = text => conciergeFace({
      ensureProduct: () => products.has(target) ? undefined : productFor(target), live,
      speak: signal => output(target)({ concierge: true, type: 'speech.speak_chunk', action: { id: correlation + '-face', correlation_id: correlation, args: { text } } }, signal),
      warn: warning => sidecar.error(warning), timeoutMs: faceReplyTimeoutMs });
    try {
    const ctx = telemetry.ctx(target), plan = ctx.plan ?? {}; let snapshot;
    const effectiveOwnerSnapshotJson = ownerSnapshotJson ?? (states.get(target)?.data?.owner?.snapshot ? JSON.stringify(states.get(target).data.owner.snapshot) : undefined);
    try { snapshot = effectiveOwnerSnapshotJson ? JSON.parse(effectiveOwnerSnapshotJson) : undefined; } catch { /* no owner grounding */ }
    telemetry.hop('deck', 'fast', wasBusy ? 'user.steer' : 'user.request', 'owner concierge request', { correlation_id: correlation });
    let result;
    try {
      result = await runConcierge({ primitives, dispatch: latencyDispatch(sidecar.latency, correlation, port.dispatch), text, correlation_id: correlation,
        context: { primitive_target:primitiveTarget(), busy:wasBusy, factory_summary: JSON.stringify({ factory: summarizeRequests([...telemetry.factory.values()]), requests: summarizeRequests(products.get(target)?.requestMemory?.snapshot().requests ?? []) }), addressed_body: target, doing: { goal: ctx.goal?.title, phase: plan.phase ?? ctx.goal?.status, progress: ctx.goal?.progress, active_op: ctx.active_op?.op,
          mood: sidecar.view?.presence?.mood }, user: { position: snapshot?.pos, gaze: snapshot?.looking_at ?? snapshot?.block ?? snapshot?.entity,
          }, } });
    } catch (error) {
      if(error.message === 'concierge already pending')throw error;
      // Provider outage is visible, never a fabricated model answer. Preserve the original request.
      telemetry.hop('fast', 'slow', 'concierge.fallback', 'concierge unavailable', { ok: false, error: error.message, correlation_id: correlation });
      if (!live()) throw Error('Helper custody changed during concierge');
      releaseHold();
      const admitted = await slowChatTo(target, text, turn, effectiveOwnerSnapshotJson, forwarded);
      if (wasBusy && admitted?.accepted && live()) void speakAck(steeringAck()).then(value => { shown = value; }, fail);
      return admitted;
    }
    if (!live()) throw Error('Helper custody changed during concierge');
    ctx.concierge = { prompt_bytes: result.prompt_bytes, size_est: result.size_est, ms: result.ms, turns: result.turns };
    telemetry.hop('fast', 'fast', 'concierge.decision', 'bounded routing decision', { ms: result.ms, correlation_id: correlation });
    const decision = result.decision;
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
      const handoff = `${text}\n[Fast concierge steer] ${route.intent}${route.context_hint ? `\nContext hint: ${route.context_hint}` : ''}`;
      steered = !!queueWhileBusy(target, handoff, effectiveOwnerSnapshotJson, forwarded);
      if (steered) releaseHold();
    }
    if (decision.face_reply) {
      telemetry.hop('fast', 'face', 'face_reply', 'immediate owner reply', { correlation_id: correlation });
      shown = forwarded.concierge_reply = await speakAck(decision.face_reply);
      if (!live()) throw Error('Helper custody changed during concierge');
    }
    if (decision.route_slow && !steered) {
      setImmediate(() => {
        if (!live()) { releaseHold(); return; }
        telemetry.hop('fast', 'slow', 'route_slow', decision.route_slow.mode, { correlation_id: correlation });
        const route = decision.route_slow;
        const handoff = `${text}\n[Fast concierge ${route.mode}] ${route.intent}${route.context_hint ? `\nContext hint: ${route.context_hint}` : ''}`;
        const pending = route.mode === 'cancel' ? stop(target, { scoped })
          : slowChatTo(target, handoff, turn, effectiveOwnerSnapshotJson, forwarded);
        Promise.resolve(pending).catch(fail).finally(releaseHold);
      });
    } else releaseHold();
    if (turn) hud?.admitTurn(turn, text);
    telemetry.publish();
    return { accepted: true, id: correlation, thread: sidecar.thread, concierge: true, ...(wasBusy && decision.route_slow && { steering: true }) };
    } catch (error) { releaseHold(); throw error; }
  }
