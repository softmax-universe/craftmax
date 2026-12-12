// Text-only Flightdeck projection of an advisory native plan, never owner speech.
export function buildPlanSummary({ text, build_plan: plan } = {}) {
  if (!plan || typeof plan !== 'object') return text;
  const rows = ['Build Plan · advisory, not completed work'];
  if (plan.kind === 'finishing_pass') {
    rows.push('Finishing depth pass', ...(plan.checklist ?? []).map(s => `• ${s}`), plan.completion_rule);
  } else {
    rows.push(String(plan.style ?? ''), String(plan.silhouette ?? ''),
      `Palette: ${(plan.palette ?? []).join(', ')}`,
      `Dimensions: ${plan.dimensions?.width} × ${plan.dimensions?.depth} × ${plan.dimensions?.height}`,
      `Facing: ${plan.facing}. ${plan.anchor ? `Anchor: ${plan.anchor.x}, floor ${plan.anchor.floor_y}, ${plan.anchor.z}` : 'Anchor pending confirmed ground'}`,
      `Roof: ${plan.roof}. Doorway: framed ${plan.doorway?.width} × ${plan.doorway?.height}`,
      `Exterior: ${(plan.exterior ?? []).join('; ')}`, `Interior: ${(plan.interior ?? []).join('; ')}`);
    if (plan.zones) rows.push(`Site: ${plan.coordinate_frame}`, ...plan.zones.map(z =>
      `• ${z.name}: (${z.bounds.min.x}, ${z.bounds.min.z}) → (${z.bounds.max.x}, ${z.bounds.max.z})`),
      `Paths: ${plan.paths?.width} blocks wide; ${plan.paths?.routing}`, `Lighting: ${plan.lighting}`,
      `Landscape: ${plan.landscaping}`, `Order: ${(plan.order ?? []).join(' → ')}`);
    if (plan.world_palette?.length) rows.push(`Remembered build materials: ${plan.world_palette.join(', ')}`);
  }
  return rows.filter(Boolean).join('\n').slice(0, 6000);
}
