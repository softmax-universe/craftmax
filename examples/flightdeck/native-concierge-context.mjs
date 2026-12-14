// Small read-only projection; no action or goal authority.
import { summarizeRequests } from './fast-concierge.mjs';
export function ownerSnapshot(raw) { try { return raw ? JSON.parse(raw) : undefined; } catch { return undefined; } }
export function routingContext({ target, generation, busy, telemetry, product, snapshot, sidecar }) {
  const ctx = telemetry.ctx(target), plan = ctx.plan ?? {};
  return { primitive_target:`${target}:${generation}`, busy,
    factory_summary:JSON.stringify({factory:summarizeRequests([...telemetry.factory.values()]), requests:summarizeRequests(product?.requestMemory?.snapshot().requests ?? [])}),
    addressed_body:target, doing:{goal:ctx.goal?.title, phase:plan.phase ?? ctx.goal?.status,
      progress:ctx.goal?.progress, active_op:ctx.active_op?.op, mood:sidecar.view?.presence?.mood},
    user:{position:snapshot?.pos, gaze:snapshot?.looking_at ?? snapshot?.block ?? snapshot?.entity} };
}
