// @ts-check
// Place-input contract for the later instruction-grounding eval (#54/#67).
// This extracts observations only; it does not infer a job or choose a model.
export function pointingInput(event) {
  if (!['mc.heard', 'mc.clicked'].includes(event.method)) throw new Error('not an owner instruction event');
  const {owner_pos, looking_at, region} = event.params.data;
  if (!owner_pos || looking_at === undefined) throw new Error('missing pointing fields');
  if (region) {
    const sizes = ['x','y','z'].map(k => region.max[k]-region.min[k]+1);
    if (sizes.some(n => !Number.isInteger(n) || n < 1) || sizes.reduce((a,b)=>a*b,1)>96) throw new Error('invalid region');
  }
  // Null means unresolved, never a fallback to the owner or (0,0,0).
  return structuredClone({owner_pos, looking_at, region:region ?? null});
}