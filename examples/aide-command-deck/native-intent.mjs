// Host-side bridge from the native product guest's committed `product.report`
// to the read-only FSF IntentReport projection and the Deck view. Display only:
// no task store, no world/Connector access, no chat, no execution authority.
import { createFsfIntentProjection } from './fsf-intent.mjs';

const routerSource = `surface:${'1'.repeat(64)}`, missionSource = `coglet:${'2'.repeat(64)}`;
const LIFETIME = 128; // Matches the projection's bounded mission ledger.
const hex32 = /^[0-9a-f]{32}$/;

/** `sidecar` supplies emit(type, data). One feed serves many helpers, one
 * projection per body, so a helper's mission never displays for another. */
export function createNativeIntentFeed(sidecar, { selected = () => undefined } = {}) {
  const bodies = new Map();
  let visible = false; // A clear is emitted only when a mission view is actually shown.
  const clear = () => { if (visible) { visible = false; sidecar.emit('state.update', { intent: null }); } };
  const fresh = () => ({ projection: createFsfIntentProjection({ routerSource, missionSource }),
    router: 0, mission: 0, used: 0, current: undefined });
  function show(target, state) {
    if (target !== selected()) return;
    visible = true;
    sidecar.emit('state.update', { intent: state.projection.snapshot() });
  }
  return {
    /** Returns true when the report was admitted to the projection. */
    report(target, action) {
      const a = action?.args, correlation = action?.correlation_id;
      if (!a || typeof a.mission !== 'string' || !hex32.test(a.mission) || !hex32.test(correlation) ||
        typeof a.intent_status !== 'string' || !a.progress) return false;
      let state = bodies.get(target);
      if (!state || (state.current !== a.mission && state.used >= LIFETIME)) {
        state?.projection.close(); state = fresh(); bodies.set(target, state);
      }
      const event = (source, kind, payload, seq) => ({ source, kind, payload, seq, logical_time: seq, correlation_id: correlation });
      if (state.current !== a.mission) {
        // The owner's words are never trusted as display prose: use them only
        // when they pass the projection's display validation.
        const accepted = intent => state.projection.accept(event(routerSource, 'face.focus',
          { mission: a.mission, intent, audience: 'user' }, ++state.router));
        if (!accepted(String(a.intent ?? '')) && !accepted('Current request')) return false;
        state.current = a.mission; state.used++;
      }
      const admitted = state.projection.accept(event(missionSource, 'intent.report',
        { mission: a.mission, intent: String(a.intent ?? ''), status: a.intent_status, progress: a.progress }, ++state.mission));
      if (admitted) {
        sidecar.emit('intent.report', { mission: a.mission, status: a.intent_status, progress: a.progress });
        show(target, state);
      }
      return admitted;
    },
    snapshot: target => bodies.get(target)?.projection.snapshot(),
    /** Custody loss: clear the view before anything else can disclose it. */
    close(target) {
      const state = bodies.get(target);
      if (!state) return;
      state.projection.close(); bodies.delete(target);
      if (target === selected()) clear();
    },
    closeAll() { for (const target of [...bodies.keys()]) this.close(target); },
    select(target) { const state = bodies.get(target); if (state) show(target, state); else clear(); },
  };
}
