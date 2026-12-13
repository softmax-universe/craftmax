// Small read-only projection; no action or goal authority.
export function conciergeContext({ target, ctx, effectiveOwnerSnapshotJson, sidecar, brain, products, roster, isLive, busy, parcels, telemetry, factory }) {
  const plan = ctx.plan ?? {}; let snapshot;
  try { snapshot = effectiveOwnerSnapshotJson ? JSON.parse(effectiveOwnerSnapshotJson) : undefined; } catch { /* no grounding */ }
  const history = (sidecar.snapshot?.().chat ?? []).filter(h => ['user', 'cogent'].includes(h.role))
    .slice(-6).map(h => ({ role:h.role === 'user' ? 'owner' : 'pip', text:h.text }));
  return { factory, requests: products.get(target)?.requestMemory?.snapshot().requests ?? [],
    roster: roster().filter(b => isLive(b.body)).map(b => ({ name:b.name, body:b.body,
      assignment:busy(b.body) ? 'active' : 'idle', goal:parcels.goal(b.body) ?? telemetry.ctx(b.body).goal?.title })),
    addressed_body:target, doing:{ goal:ctx.goal?.title, phase:plan.phase ?? ctx.goal?.status,
      progress:ctx.goal?.progress, active_op:ctx.active_op?.op, mood:sidecar.view?.presence?.mood },
    user:{ position:snapshot?.pos, gaze:snapshot?.looking_at ?? snapshot?.block ?? snapshot?.entity,
      movement:snapshot?.movement ?? brain.timeline.entries?.findLast(e => e.category === 'move')?.text }, history };
}
