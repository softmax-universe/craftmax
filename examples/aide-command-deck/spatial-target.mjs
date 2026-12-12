// Shared by the browser and admission so a request describes the exact displayed target.
export function spatialTarget(plan, pick) {
  if (!plan || !pick) return null;
  const axes = ['x','y','z'], key = cell => axes.map(k => cell[k]).join(',');
  const voxels = plan.voxels ?? [], parts = new Map((plan.parts ?? []).map(part => [part.id,part]));
  let cells, name, part_id, reach = false;
  if (typeof pick.seed === 'string') {
    const refused = new Map(voxels.filter(cell => cell.state === 'refused').map(cell => [key(cell),cell]));
    const seed = refused.get(pick.seed);
    if (!seed) return null;
    const part = parts.get(seed.part);
    name = part?.name ?? 'Unlabelled cells';
    part_id = part?.id ?? null;
    refused.delete(pick.seed);
    cells = [seed];
    for (const cell of cells) {
      // A six-face connected cluster within the displayed part. Holes and
      // disconnected refusals never enter the request via the bounding box.
      for (const axis of axes) for (const step of [-1,1]) {
        const adjacent = key({...cell,[axis]:cell[axis]+step});
        const next = refused.get(adjacent);
        if (next && (parts.get(next.part)?.name ?? null)===(part?.name ?? null)) {
          refused.delete(adjacent);
          cells.push(next);
          if (cells.length>96) return null; // Keep an exact target within the chat bound.
        }
      }
    }
    reach = cells.every(cell => (cell.code ?? cell.reason ?? cell.receipt?.code) === 'out_of_reach');
  } else {
    const part = parts.get(pick.part_id);
    if (!part) return null;
    name = part.name;
    part_id = part.id;
    cells = voxels.filter(cell => parts.get(cell.part)?.name === name);
  }
  if (!cells.length) return null;
  const min = {}, max = {};
  for (const axis of axes) {
    min[axis] = Math.min(...cells.map(cell => cell[axis]));
    max[axis] = Math.max(...cells.map(cell => cell[axis]));
  }
  const exact = typeof pick.seed === 'string' ? cells.map(key).sort() : [];
  return {part_id,name,bbox:{min,max},reach,cells:exact};
}
