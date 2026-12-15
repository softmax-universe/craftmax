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
function complete(receipt) {
  if (receipt?.source !== 'adapter' || receipt.result?.status !== 'done') return false;
  const evidence = receipt.result.evidence;
  if (receipt.truncated || evidence?.truncated) return false;
  return !evidence?.skipped || (Array.isArray(evidence.skipped) &&
    evidence.skipped.every(cell => ['already_air', 'filtered'].includes(cell.code)));
}
const artifact = fn => ({ kind: 'script', target: 'js-sandbox-v1', code: fn.toString().replace(/^async function \w+/, 'async function run').replace('{', '{' + complete.toString()) });
export const minecraftPrograms = Object.freeze({ clear_area: artifact(clear), build_plan: artifact(build), follow_owner: artifact(follow) });
export function programParams(name, params) {
  if (name === 'clear_area') return clearParams(params);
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
