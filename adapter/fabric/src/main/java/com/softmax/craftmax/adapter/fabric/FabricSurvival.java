package com.softmax.craftmax.adapter.fabric;

import com.softmax.craftmax.adapter.core.*;
import java.util.*;
import java.util.function.BooleanSupplier;
import java.util.function.Predicate;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.resources.Identifier;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.CropBlock;
import net.minecraft.world.level.block.DoorBlock;
import net.minecraft.world.level.block.FenceGateBlock;
import net.minecraft.world.level.block.TrapDoorBlock;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.BlockStateProperties;
import net.minecraft.world.level.block.state.properties.DoubleBlockHalf;

/**
 * Optional survival and utility acts on the Fabric body: exact door state, ripe-only harvest with
 * replant, and the bounded liquid hazard port. Every effect goes through the body's claim, reach,
 * protection-callback and cargo rails; nothing here widens what a helper may touch.
 */
final class FabricSurvival implements SurvivalWork.Port {
    static final int HARVEST_RADIUS = 4, VEIN_RADIUS = 8, VEIN_MAX = 64;
    private final FabricBody body;
    private final Map<String,Progress> progress = new HashMap<>();
    private final Hazards hazards = new Hazards();
    private FabricVeinWork veinWork;
    FabricSurvival(FabricBody body) { this.body = body; }
    /** Survival acts are optional and off unless the runtime advertises them. */
    boolean enabled() { return body.runtime.operations.contains("mc.interact"); }

    private static final class Progress { int harvested, replanted; final List<Object> changed = new ArrayList<>(); }

    // ---- shared block-state helpers -------------------------------------------------------------
    /** Doors, trapdoors and fence gates that a hand can open (never iron). */
    static boolean openable(BlockState s) {
        Block b = s.getBlock();
        boolean hand = b instanceof DoorBlock || b instanceof TrapDoorBlock || b instanceof FenceGateBlock;
        if (b == Blocks.IRON_DOOR || b == Blocks.IRON_TRAPDOOR) hand = false;
        return hand && s.hasProperty(BlockStateProperties.OPEN);
    }

    /** Bounded 3D flood fill of one block kind: 26-neighbourhood, Chebyshev radius and count capped. */
    static List<BlockPos> vein(BlockPos origin, Predicate<BlockPos> same, int radius, int max) {
        List<BlockPos> found = new ArrayList<>();
        if (max < 1 || !same.test(origin)) return found;
        Set<BlockPos> seen = new HashSet<>(Set.of(origin));
        ArrayDeque<BlockPos> queue = new ArrayDeque<>(List.of(origin));
        while (!queue.isEmpty() && found.size() < max) {
            BlockPos at = queue.remove(); found.add(at);
            for (int dx = -1; dx <= 1; dx++) for (int dy = -1; dy <= 1; dy++) for (int dz = -1; dz <= 1; dz++) {
                BlockPos n = at.offset(dx, dy, dz);
                if (Math.max(Math.abs(n.getX()-origin.getX()), Math.max(Math.abs(n.getY()-origin.getY()), Math.abs(n.getZ()-origin.getZ()))) > radius) continue;
                if (seen.add(n) && same.test(n)) queue.add(n);
            }
        }
        return found;
    }

    /** Exact, idempotent open/close of one hand-openable block (both door halves). Null when unchanged. */
    List<Object> setOpen(BlockPos p, boolean open, BooleanSupplier active) {
        var level = body.level();
        BlockState before = level.getBlockState(p);
        if (!openable(before) || before.getValue(BlockStateProperties.OPEN) == open) return null;
        List<BlockPos> cells = new ArrayList<>(List.of(p));
        if (before.getBlock() instanceof DoorBlock && before.hasProperty(DoorBlock.HALF)) {
            BlockPos other = before.getValue(DoorBlock.HALF) == DoubleBlockHalf.LOWER ? p.above() : p.below();
            BlockState o = level.getBlockState(other);
            if (o.is(before.getBlock()) && o.getValue(BlockStateProperties.OPEN) != open) cells.add(other);
        }
        for(BlockPos c:cells) if(body.access(c)!=null || !active.getAsBoolean())return null;
        for(BlockPos c:cells) if(body.runtime.subzones.blockFence(body,c)!=null)return null;
        if (!active.getAsBoolean()) return null;
        List<Object> changed = new ArrayList<>();
        for (BlockPos c : cells) {
            BlockState s = level.getBlockState(c);
            if (level.setBlock(c, s.setValue(BlockStateProperties.OPEN, open), Block.UPDATE_ALL)) changed.add(FabricBody.pos(c));
        }
        return changed.isEmpty() ? null : changed;
    }

    /** Auto-open for navigation: same claim, reach, native protection and custody as an explicit act. */
    boolean autoOpen(BlockPos p) {
        if (!enabled()) return false;
        long generation = body.generation(); Object session = body.runtime.connection;
        BooleanSupplier active = () -> body.custody(generation, session);
        if (body.access(p) != null || !body.useAllowed(p, Direction.UP) || !active.getAsBoolean()) return false;
        if (body.access(p) != null || !active.getAsBoolean()) return false;
        return setOpen(p, true, active) != null;
    }

    // ---- SurvivalWork.Port -----------------------------------------------------------------------
    @Override public boolean found(Action action, BooleanSupplier active) { return false; }
    @Override public HazardWork.Port hazards() { return hazards; }
    @Override public Map<String,Object> evidence(Action action) {
        if (veinWork != null && veinWork.matches(action)) return veinWork.evidence();
        Progress p = progress.get(action.id());
        return p == null ? Map.of() : Map.of("harvested", p.harvested, "replanted", p.replanted, "changed", List.copyOf(p.changed));
    }
    @Override public Result commit(Action action, BooleanSupplier active) {
        body.runtime.assertThread();
        String refusal = body.workRefusal();
        if (refusal != null) return Result.rejected(refusal, "host policy refused");
        return switch (action.op()) {
            case "mc.interact" -> interact(action, active);
            case "mc.harvest" -> harvest(action, active);
            default -> Result.rejected("unsupported", "operation not available");
        };
    }

    @Override public Result commit(Action action, long now, BooleanSupplier active) {
        if (!action.op().equals("mc.vein_mine")) return commit(action, active);
        if (!active.getAsBoolean()) return null;
        if (veinWork == null || !veinWork.matches(action)) veinWork = new FabricVeinWork(body, action);
        return veinWork.tick(now, active);
    }
    @Override public void cancel(Action action) {
        if (veinWork != null && veinWork.matches(action)) veinWork.cancel();
    }

    private Result interact(Action a, BooleanSupplier active) {
        Map<String,Object> args = a.args();
        if (args.containsKey("open") && args.containsKey("action")) return Result.rejected("bad_args", "open and action are exclusive");
        String act = (String)args.getOrDefault("action", "toggle");
        if (!args.containsKey("open") && !act.equals("toggle")) return Result.rejected("unsupported", "action not available");
        BlockPos p = FabricBody.at(a);
        String gate = body.access(p);
        if (gate != null) return Result.rejected(gate, "target not reachable or authorized");
        BlockState state = body.level().getBlockState(p);
        if (!openable(state)) return Result.rejected("not_interactable", "target is not a hand-openable door, trapdoor or gate");
        boolean target = args.containsKey("open") ? Boolean.TRUE.equals(args.get("open")) : !state.getValue(BlockStateProperties.OPEN);
        Map<String,Object> evidence = new LinkedHashMap<>();
        evidence.put("action", args.containsKey("open") ? "open" : "toggle"); evidence.put("open", target);
        if (state.getValue(BlockStateProperties.OPEN) == target) { evidence.put("changed", List.of()); return new Result("done", "interacted", "", evidence); }
        if (!body.useAllowed(p, Direction.UP)) return Result.rejected("protected", "native protection refused");
        if (!active.getAsBoolean() || body.access(p) != null || !body.level().getBlockState(p).equals(state) || !active.getAsBoolean())
            return FabricBody.interrupted("world changed during callback");
        List<Object> changed = setOpen(p, target, active);
        if (changed == null) return FabricBody.interrupted("world refused change");
        evidence.put("changed", changed);
        return new Result("done", "interacted", "", evidence);
    }

    private record Crop(String id, Item yield, Item seed) {}
    private static final Map<String,Crop> CROPS = Map.of(
        "wheat", new Crop("minecraft:wheat", Items.WHEAT, Items.WHEAT_SEEDS),
        "carrots", new Crop("minecraft:carrots", Items.CARROT, Items.CARROT),
        "potatoes", new Crop("minecraft:potatoes", Items.POTATO, Items.POTATO),
        "beetroots", new Crop("minecraft:beetroots", Items.BEETROOT, Items.BEETROOT_SEEDS));

    /** Ripe only: an immature crop is never broken. Replant needs a real seed unless creative. */
    private Result harvest(Action a, BooleanSupplier active) {
        Crop crop = CROPS.get((String)a.args().get("crop"));
        if (crop == null) return Result.rejected("bad_args", "unknown crop");
        int wanted = ((Number)a.args().get("count")).intValue();
        boolean replant = Boolean.TRUE.equals(a.args().get("replant"));
        Progress prog = progress.computeIfAbsent(a.id(), k -> new Progress());
        if (prog.harvested >= wanted) return done(prog);
        BlockPos feet = body.entity.blockPosition();
        BlockPos next = null; double best = Double.MAX_VALUE;
        for (int x = -HARVEST_RADIUS; x <= HARVEST_RADIUS; x++) for (int y = -2; y <= 2; y++) for (int z = -HARVEST_RADIUS; z <= HARVEST_RADIUS; z++) {
            if (!active.getAsBoolean()) return null;
            BlockPos p = feet.offset(x, y, z);
            if (!body.level().isInWorldBounds(p) || !body.level().hasChunkAt(p) || !body.claimed(p)) continue;
            BlockState s = body.level().getBlockState(p);
            if (!(s.getBlock() instanceof CropBlock c) || !c.isMaxAge(s) || !FabricBody.blockId(s).equals(crop.id())) continue;
            double d = x*x + y*y + z*z;
            if (d < best && body.access(p) == null) { best = d; next = p; }
        }
        if (!active.getAsBoolean()) return null;
        if (next == null) {
            if (prog.harvested == 0) return new Result("failed", "none_found", "no ripe reachable crop", Map.of("harvested", 0, "replanted", 0));
            return done(prog);
        }
        BlockState before = body.level().getBlockState(next);
        ItemStack[] cargo = body.cargo.snapshot();
        boolean creative = body.runtime.creativeHelper;
        if (!creative && FabricCargo.insert(cargo, new ItemStack(crop.yield()), 1) != 1) return full(prog);
        if (!net.fabricmc.fabric.api.event.player.PlayerBlockBreakEvents.BEFORE.invoker().beforeBlockBreak(body.level(), body.actor(), next, before, null))
            return finish(prog, "protected");
        if (!active.getAsBoolean() || body.access(next) != null || !body.level().getBlockState(next).equals(before))
            return null;
        boolean seeded = false;
        if (replant && !creative) {
            // Carrots and potatoes replant from the yield itself; others from a carried seed.
            int at = FabricCargo.select(cargo, FabricBody.itemId(new ItemStack(crop.seed())));
            if (at >= 0 && (crop.seed() != crop.yield() || cargo[at].getCount() > 0)) { cargo[at].shrink(1); seeded = true; }
        } else if (replant) seeded = true;
        BlockState after = seeded ? ((CropBlock)before.getBlock()).getStateForAge(0) : Blocks.AIR.defaultBlockState();
        if (!body.level().setBlock(next, after, Block.UPDATE_ALL)) return finish(prog, "world refused change");
        if (!creative) body.cargo.write(cargo);
        prog.harvested++; if (seeded) prog.replanted++;
        prog.changed.add(Map.of("pos", FabricBody.pos(next), "from", FabricBody.blockId(before), "to", FabricBody.blockId(after)));
        return prog.harvested >= wanted ? done(prog) : null;
    }
    private Result done(Progress p) {
        return new Result("done", "harvested", "", Map.of("harvested", p.harvested, "replanted", p.replanted, "changed", List.copyOf(p.changed)));
    }
    private Result full(Progress p) { return finish(p, "inventory_full"); }
    private Result finish(Progress p, String why) {
        return new Result(p.harvested == 0 ? "rejected" : "failed", p.harvested == 0 ? why : "interrupted", why,
            Map.of("harvested", p.harvested, "replanted", p.replanted, "changed", List.copyOf(p.changed)));
    }

    // ---- bounded liquid hazards ------------------------------------------------------------------
    private final class Hazards implements HazardWork.Port {
        @Override public boolean enabled(String op) { return body.runtime.operations.contains(op); }
        private BlockPos at(HazardWork.Cell c) { return new BlockPos(c.x(), c.y(), c.z()); }
        private boolean loaded(BlockPos p) {
            return body.level().isInWorldBounds(p) && body.level().hasChunkAt(p) && body.claimed(p);
        }
        @Override public HazardWork.View observe(HazardWork.Cell cell, BooleanSupplier active) {
            BlockPos p = at(cell);
            if (!loaded(p) || !active.getAsBoolean() || !body.visible(net.minecraft.world.phys.Vec3.atCenterOf(p), p, 12)) return null;
            BlockState s = body.level().getBlockState(p);
            var fluid = s.getFluidState();
            String id = fluid.isEmpty() ? FabricBody.blockId(s) : BuiltInRegistries.BLOCK.getKey(fluid.createLegacyBlock().getBlock()).toString();
            return new HazardWork.View(id, fluid.isSource(), s.isAir(), !s.getCollisionShape(body.level(), p).isEmpty());
        }
        private boolean passable(BlockPos p) {
            if (!loaded(p)) return false;
            BlockState s = body.level().getBlockState(p);
            return s.getFluidState().isEmpty() && s.getCollisionShape(body.level(), p).isEmpty();
        }
        private boolean liquidAround(BlockPos p) {
            for (Direction d : Direction.values()) {
                BlockPos n = p.relative(d);
                if (loaded(n) && !body.level().getBlockState(n).getFluidState().isEmpty()) return true;
            }
            return false;
        }
        private boolean firm(BlockPos below) {
            return loaded(below) && body.level().getBlockState(below).getFluidState().isEmpty()
                && body.level().getBlockState(below).isFaceSturdy(body.level(), below, Direction.UP);
        }
        @Override public boolean safeDig(HazardWork.Cell cell, BooleanSupplier active) {
            BlockPos p = at(cell);
            return active.getAsBoolean() && loaded(p) && !liquidAround(p) && firm(p.below()) && !liquidAround(p.below());
        }
        @Override public boolean dryStand(HazardWork.Cell cell, BooleanSupplier active) {
            BlockPos p = at(cell);
            return active.getAsBoolean() && passable(p) && passable(p.above()) && firm(p.below());
        }
        @Override public Result seal(HazardWork.Cell cell, String liquid, String block, BooleanSupplier active) {
            BlockPos p = at(cell);
            Identifier id = Identifier.tryParse(block);
            Block replacement = id == null ? Blocks.AIR : BuiltInRegistries.BLOCK.getValue(id);
            if (replacement.defaultBlockState().isAir() || !FabricBody.simple(replacement.defaultBlockState())) return Result.rejected("no_item", "unsupported seal block");
            String gate = body.access(p);
            if (gate != null) return Result.rejected(gate, "target not reachable or authorized");
            BlockState before = body.level().getBlockState(p);
            if (before.getFluidState().isEmpty() || !FabricBody.blockId(before.getFluidState().createLegacyBlock()).equals(liquid)) return Result.rejected("target_changed", "not the requested liquid");
            ItemStack[] cargo = body.cargo.snapshot();
            boolean creative = body.runtime.creativeHelper;
            int slot = FabricCargo.select(cargo, BuiltInRegistries.ITEM.getKey(replacement.asItem()).toString());
            if (!creative && slot < 0) return Result.rejected("no_item", "seal block not carried");
            if (!body.useAllowed(p, Direction.UP)) return Result.rejected("protected", "native protection refused");
            if (!active.getAsBoolean() || body.access(p) != null || !body.level().getBlockState(p).equals(before) || !body.cargo.matches(cargo) || !active.getAsBoolean())
                return FabricBody.interrupted("world changed during callback");
            if (!body.level().setBlock(p, replacement.defaultBlockState(), Block.UPDATE_ALL)) return FabricBody.interrupted("world refused change");
            if (!creative) { cargo[slot].shrink(1); body.cargo.write(cargo); }
            return new Result("done", "sealed", "", Map.of("changed", List.of(Map.of("pos", FabricBody.pos(p), "from", liquid, "to", block))));
        }
    }
}
