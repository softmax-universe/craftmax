// Body-local evidence only. Other dimensions/unloaded cells are unknown, never
// counted from cached coordinates in the actor's current world.
export function createPlacementEvidence(bot, limit = 4096) {
  const cells = new Map();
  let blocks_placed = 0, last_placement = null;
  const dimension = () => bot.game?.dimension;
  return {
    record(act, expectedDimension) {
      if (typeof expectedDimension !== 'string' || dimension() !== expectedDimension) return;
      const placement = { dimension: expectedDimension, pos: { x: act.x, y: act.y, z: act.z }, block: `minecraft:${act.block}` };
      const key = JSON.stringify([expectedDimension, act.x, act.y, act.z]);
      cells.delete(key); cells.set(key, placement);
      if (cells.size > limit) cells.delete(cells.keys().next().value);
      blocks_placed++; last_placement = placement;
    },
    snapshot() {
      let placed_blocks_present = 0;
      const current = dimension(), Position = bot.entity?.position?.constructor;
      if (typeof current === 'string' && Position && typeof bot.blockAt === 'function') {
        for (const placement of cells.values()) {
          if (placement.dimension !== current) continue;
          const { x, y, z } = placement.pos;
          const block = bot.blockAt(new Position(x, y, z));
          if (block && `minecraft:${block.name}` === placement.block) placed_blocks_present++;
        }
      }
      return { blocks_placed, placed_blocks_present, last_placement: structuredClone(last_placement) };
    },
  };
}
