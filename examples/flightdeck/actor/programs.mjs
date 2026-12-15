// Minecraft target programs. Scheduling, cancellation and script execution belong
// to Coglet's Actor / Factory runtime; these scripts only describe Minecraft work.
const axes = ['x', 'y', 'z'];
const integer = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;
const resource = s => typeof s === 'string' && s.length <= 128 && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(s);
export function clearParams(input) {
  const box = input?.bounds ?? input;
  const out = { floor_y: input?.floor_y };
  if (!integer(out.floor_y, -2048, 2047)) throw Error('clear_area requires confirmed floor_y');
  let volume = 1;
  for (const axis of axes) {
    const lo = axis === 'y' ? -2048 : -30000000, hi = axis === 'y' ? 2047 : 30000000;
    if (![box?.[axis], box?.[axis + '2']].every(n => integer(n, lo, hi))) throw Error('invalid clearing bounds');
    out[axis] = Math.min(box[axis], box[axis + '2']);
    out[axis + '2'] = Math.max(box[axis], box[axis + '2']);
    volume *= out[axis + '2'] - out[axis] + 1;
  }
  if (volume > 262144) throw Error('clearing program exceeds volume budget');
  out.y = Math.max(out.y, out.floor_y + 1); // Never excavate the confirmed floor.
  if (input.blocks !== undefined) {
    if (!Array.isArray(input.blocks) || !input.blocks.length || input.blocks.length > 16 || !input.blocks.every(resource)) throw Error('invalid clear blocks');
    out.blocks = [...new Set(input.blocks)];
  }
  return out;
}

async function clear(ctx, p) {
  let completed = 0;
  // Small top-down parcels stay below the adapter's 96-cell receipt bound and
  // keep every cell near the approach point. No model wake between parcels.
  for (let y = p.y2; y >= p.y; y--) {
    for (let x = p.x; x <= p.x2; x += 2) {
      for (let z = p.z; z <= p.z2; z += 2) {
        const args = { x, y, z, x2: Math.min(x + 1, p.x2), y2: y, z2: Math.min(z + 1, p.z2), floor_y: p.floor_y };
        if (p.blocks) args.blocks = p.blocks;
        const receipt = await ctx.act('mc.clear_area', args);
        if (!complete(receipt)) return { needs_help: true, status: 'needs_help', receipt, completed };
        completed++;
      }
    }
  }
  return { status: 'done', completed };
}
// Fill only after clearing terrain above the pad. Below it, remove water only;
// existing solids remain untouched. Adapter receipts remain the authority.
async function level(ctx, p) {
  let completed = 0;
  for (let y = p.y2; y > p.floor_y; y--) {
    for (let x = p.x; x <= p.x2; x += 2) for (let z = p.z; z <= p.z2; z += 2) {
      const receipt = await ctx.act('mc.clear_area', {x,y,z,x2:Math.min(x+1,p.x2),y2:y,z2:Math.min(z+1,p.z2),floor_y:p.floor_y});
      if (!complete(receipt)) return {status:'needs_help',needs_help:true,receipt,completed};
      completed++;
    }
  }
  for (let y = p.y; y <= p.floor_y; y++) {
    for (let x = p.x; x <= p.x2; x += 2) for (let z = p.z; z <= p.z2; z += 2) {
      const box = {x,y,z,x2:Math.min(x+1,p.x2),y2:y,z2:Math.min(z+1,p.z2)};
      const drained = await ctx.act('mc.clear_area', {...box,floor_y:p.y-1,blocks:['minecraft:water']});
      if (!complete(drained)) return {status:'needs_help',needs_help:true,receipt:drained,completed};
      const receipt = await ctx.act('mc.fill_area', {...box,block:p.fill_block});
      // Only cells observed as non-water solids by the filtered clear may be
      // skipped as occupied. Refilled water or a new obstruction is not a pad.
      const solids = drained.result?.evidence?.skipped?.filter(c => c.code === 'filtered') ?? [];
      const unexpected = receipt.result?.evidence?.skipped?.some(c => c.code === 'occupied' &&
        !solids.some(s => s.pos?.x === c.pos?.x && s.pos?.y === c.pos?.y && s.pos?.z === c.pos?.z));
      if (unexpected || !complete(receipt, ['occupied'])) return {status:'needs_help',needs_help:true,receipt,completed};
      completed++;
    }
  }
  return {status:'done',completed};
}
export function levelParams(input) {
  const p = clearParams(input), box = input?.bounds ?? input;
  p.y = Math.min(box.y, box.y2);
  if (p.y <= -2048 || p.floor_y < p.y || p.floor_y > p.y2) throw Error('level_area floor_y must be inside bounds');
  p.fill_block = input.fill_block ?? 'minecraft:dirt';
  if (!resource(p.fill_block) || ['minecraft:air','minecraft:cave_air','minecraft:void_air','minecraft:water','minecraft:lava'].includes(p.fill_block)) throw Error('invalid level fill_block');
  if (p.blocks) throw Error('level_area cannot filter terrain above floor');
  // Drain and fill are separate acts below the floor; bound the whole program
  // before any world effect, using the existing ActorRunner action ceiling.
  const parcels = Math.ceil((p.x2-p.x+1)/2) * Math.ceil((p.z2-p.z+1)/2);
  const acts = parcels * ((p.y2-p.floor_y) + 2*(p.floor_y-p.y+1));
  if (acts > 100000) throw Error('level_area exceeds Actor action budget');
  return p;
}
async function build(ctx, p) {
  let completed = 0;
  for (const step of p.steps) {
    const receipt = await ctx.act(step.op, step.args);
    if (!complete(receipt)) return { needs_help: true, status: 'needs_help', receipt, completed };
    completed++;
  }
  return { status: 'done', completed };
}
async function follow(ctx, p) {
  while (true) {
    // Paper follow is bounded. Renew from real receipts until Brain interrupts;
    // the runtime's cancellation signal retires a pending renewal immediately.
    const receipt = await ctx.act('mc.follow', { dist: p.dist, seconds: 5 });
    if (!complete(receipt)) return { needs_help: true, status: 'needs_help', receipt };
    await ctx.sleep(50);
  }
}
// Match the product's composite completion rule, including lossy projections.
function complete(receipt, allowed = []) {
  if (receipt?.source !== 'adapter' || receipt.result?.status !== 'done') return false;
  const evidence = receipt.result.evidence;
  if (receipt.truncated || evidence?.truncated) return false;
  return !evidence?.skipped || (Array.isArray(evidence.skipped) &&
    evidence.skipped.every(cell => ['already_air', 'filtered', ...allowed].includes(cell.code)));
}
const artifact = fn => ({ kind: 'script', target: 'js-sandbox-v1', code: fn.toString().replace(/^async function \w+/, 'async function run').replace('{', '{' + complete.toString()) });
export const minecraftPrograms = Object.freeze({ clear_area: artifact(clear), level_area: artifact(level), build_plan: artifact(build), follow_owner: artifact(follow) });
export function programParams(name, params) {
  if (name === 'clear_area') return clearParams(params);
  if (name === 'level_area') return levelParams(params);
  if (name === 'follow_owner') {
    const dist = params?.dist ?? 2;
    if (!Number.isInteger(dist) || dist < 2 || dist > 8) throw Error('invalid follow distance');
    return { dist };
  }
  if (name === 'build_plan') {
    const steps = params?.steps ?? params?.spec?.steps;
    if (!Array.isArray(steps) || !steps.length || steps.length > 256) throw Error('invalid build plan');
    const allowed = new Set(['mc.place', 'mc.fill_area', 'mc.blueprint', 'mc.goto']);
    if (steps.some(s => !allowed.has(s?.op) || !s.args || typeof s.args !== 'object' || Array.isArray(s.args))) throw Error('invalid build step');
    return { steps: structuredClone(steps) };
  }
  if (!/^learned_[a-z0-9_]+$/.test(name)) throw Error('unknown Actor program');
  return structuredClone(params ?? {});
}
