async function run(ctx, params) {
  const p = params && typeof params === 'object' ? params : {};
  const failed = r => !r || r.ok === false || (r.status != null && r.status !== 'done');
  const radius = Math.max(1, Math.min(12, Math.trunc(Number(p.radius ?? 6))));
  const flowers = [
    'minecraft:dandelion', 'minecraft:poppy', 'minecraft:blue_orchid', 'minecraft:allium',
    'minecraft:azure_bluet', 'minecraft:red_tulip', 'minecraft:orange_tulip', 'minecraft:white_tulip',
    'minecraft:pink_tulip', 'minecraft:oxeye_daisy', 'minecraft:cornflower', 'minecraft:lily_of_the_valley',
    'minecraft:sunflower', 'minecraft:lilac', 'minecraft:rose_bush', 'minecraft:peony'
  ];
  const grass = ['minecraft:short_grass', 'minecraft:tall_grass', 'minecraft:fern', 'minecraft:large_fern'];
  const targets = p.flowers_only ? flowers : flowers.slice(0, 12).concat(grass);
  const st = ctx.state() || {};
  const pos = st.pos || { x: 0, y: 64, z: 0 };
  const cx = Math.floor(pos.x), cz = Math.floor(pos.z);
  const gq = await ctx.act('mc.query', { what: 'ground' });
  if (failed(gq)) return { ok: false, reason: 'ground_query_failed', receipt: gq };
  const gev = gq.evidence || gq.data || {};
  const floorY = Number.isInteger(gev.ground?.pos?.y) ? gev.ground.pos.y : Math.floor(pos.y) - 1;
  const res = await ctx.act('mc.clear_area', {
    x: cx - radius, y: floorY + 1, z: cz - radius,
    x2: cx + radius, y2: floorY + 3, z2: cz + radius,
    blocks: targets, floor_y: floorY
  });
  if (failed(res)) return { ok: false, reason: res?.code || 'clear_foliage_failed', receipt: res };
  return { ok: true, radius, floorY, flowers_only: Boolean(p.flowers_only) };
}
