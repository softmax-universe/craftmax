// Host-side bridge from the native product guest's committed `product.report`
// to the read-only FSF IntentReport projection and the Deck view. Display only:
// no task store, no world/Connector access, no chat, no execution authority.
import { createFsfIntentProjection } from './fsf-intent.mjs';

const routerSource = `surface:${'1'.repeat(64)}`, missionSource = `coglet:${'2'.repeat(64)}`;
const hex32 = /^[0-9a-f]{32}$/;
// Reject before any focus change: a malformed report must never retire a valid mission.
const statuses = new Set(['working', 'needs_help', 'done', 'failed']);
const uint = v => Number.isSafeInteger(v) && v >= 0;
const small = v => typeof v === 'string' && Buffer.byteLength(v, 'utf8') <= 128;
const validProgress = a => statuses.has(a.intent_status) && a.progress !== null && typeof a.progress === 'object' &&
  uint(a.progress.done) && uint(a.progress.total) && a.progress.done <= a.progress.total &&
  Object.keys(a.progress).length === 4 && Object.hasOwn(a.progress, 'unit') && Object.hasOwn(a.progress, 'phase') &&
  small(a.progress.unit) && small(a.progress.phase) && (a.intent == null || (typeof a.intent === 'string' &&
  Buffer.byteLength(a.intent, 'utf8') <= 4096));

/** `sidecar` supplies emit(type, data). One feed serves many helpers, one
 * projection per body, so a helper's mission never displays for another. */
export function createNativeIntentFeed(sidecar, { selected, pinCustody }) {
  const bodies = new Map(), admissions = new Map();
  let visible = false; // A clear is emitted only when a mission view is actually shown.
  const clear = () => { if (visible) { visible = false; sidecar.emit('state.update', { intent: null }); } };
  const fresh = target => ({ projection: createFsfIntentProjection({ routerSource, missionSource }),
    live: pinCustody(target), router: 0, mission: 0, current: undefined });
  function show(target, state) {
    if (target !== selected()) return;
    visible = true;
    sidecar.emit('state.update', { intent: state.projection.snapshot() });
  }
  return {
    // Rotate only at fresh owner admission, never in response to a guest report.
    // Old missions cannot refocus a new display lifetime after ledger exhaustion.
    admit(target, mission) {
      let admitted = admissions.get(target);
      if (!admitted || admitted.size >= 128) {
        if (admitted) this.close(target);
        admitted = new Set();
        admissions.set(target, admitted);
      }
      admitted.add(mission);
    },
    /** Returns true when the report was admitted to the projection. */
    report(target, action) {
      const a = action?.args, correlation = action?.correlation_id;
      if (!a || typeof a.mission !== 'string' || !hex32.test(a.mission) || a.mission !== correlation ||
        !validProgress(a) || (admissions.has(target) && !admissions.get(target).has(a.mission))) return false;
      this.reconcile();
      let state = bodies.get(target);
      if (!state) {
        state = fresh(target);
        if (!state.live()) return false;
        bodies.set(target, state);
      }
      const event = (source, kind, payload, seq) => ({ source, kind, payload, seq, logical_time: seq, correlation_id: correlation });
      if (state.current !== a.mission) {
        // The owner's words are never trusted as display prose: use them only
        // when they pass the projection's display validation.
        const accepted = intent => state.projection.accept(event(routerSource, 'face.focus',
          { mission: a.mission, intent, audience: 'user' }, ++state.router));
        if (!accepted(String(a.intent ?? '')) && !accepted('Current request')) {
          if (!state.projection.focused) {
            state.current = undefined;
            if (target === selected()) clear();
          }
          return false;
        }
        state.current = a.mission;
      }
      const admitted = state.projection.accept(event(missionSource, 'intent.report',
        { mission: a.mission, intent: String(a.intent ?? ''), status: a.intent_status, progress: a.progress }, ++state.mission));
      if (admitted && target === selected()) {
        const slow = state.projection.snapshot().inspectors.find(i => i.id === 'slow');
        sidecar.emit('intent.report', { mission: a.mission, status: slow.status, progress: slow.progress });
        show(target, state);
      }
      return admitted;
    },
    snapshot(target) {
      const state = bodies.get(target);
      return state?.projection.focused ? state.projection.snapshot() : undefined;
    },
    /** Custody loss: clear the view before anything else can disclose it. */
    close(target) {
      const state = bodies.get(target);
      admissions.delete(target);
      if (state) { state.projection.close(); bodies.delete(target); }
      // Even with no ledger entry (a full display ledger) the selected helper's runtime
      // is gone: always emit the clear so presence cannot keep stale in-flight action text.
      if (target === selected()) { visible = false; sidecar.emit('state.update', { intent: null }); }
    },
    reconcile() { for (const [target, state] of bodies) if (!state.live()) this.close(target); },
    closeAll() { for (const target of [...bodies.keys()]) this.close(target); },
    select(target) {
      const intent = this.snapshot(target) ?? null;
      visible = intent !== null;
      return intent;
    },
  };
}
