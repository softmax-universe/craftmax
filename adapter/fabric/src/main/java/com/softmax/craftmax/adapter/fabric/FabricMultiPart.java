package com.softmax.craftmax.adapter.fabric;

import com.softmax.craftmax.adapter.core.Action;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.world.level.Level;
import net.minecraft.world.level.block.BedBlock;
import net.minecraft.world.level.block.DoorBlock;
import net.minecraft.world.level.block.DoublePlantBlock;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.BedPart;
import net.minecraft.world.level.block.state.properties.DoubleBlockHalf;
import net.minecraft.world.phys.AABB;

/**
 * Atomic two-cell blocks (doors, beds, double plants) for standalone mc.place / mc.dig only.
 * AreaWork marks its per-cell primitives with {@code areaPrimitive} so a fill or clear
 * never writes outside its own cell set (floor_y, changed/skipped disjointness).
 */
final class FabricMultiPart {
    private FabricMultiPart() {}

    static boolean standalone(Action a) { return !Boolean.TRUE.equals(a.args().get("areaPrimitive")); }

    /** Companion cell for a freshly placed first half, or null for single-cell placement. */
    static BlockPos placeCompanion(BlockState after, BlockPos p) {
        if ((after.getBlock() instanceof DoorBlock || after.getBlock() instanceof DoublePlantBlock)
            && after.getValue(DoublePlantBlock.HALF) == DoubleBlockHalf.LOWER) return p.above();
        if (after.getBlock() instanceof BedBlock && after.getValue(BedBlock.PART) == BedPart.FOOT)
            return p.relative(after.getValue(BedBlock.FACING));
        return null;
    }

    static BlockState placeCompanionState(BlockState after) {
        if (after.getBlock() instanceof DoorBlock || after.getBlock() instanceof DoublePlantBlock)
            return after.setValue(DoublePlantBlock.HALF, DoubleBlockHalf.UPPER);
        return after.setValue(BedBlock.PART, BedPart.HEAD);
    }

    /** Matching other half of an existing door/bed/double plant at p, or null when absent or mismatched. */
    static BlockPos digCompanion(Level level, BlockState before, BlockPos p) {
        BlockPos c; 
        if (before.getBlock() instanceof DoorBlock || before.getBlock() instanceof DoublePlantBlock) {
            c = before.getValue(DoorBlock.HALF) == DoubleBlockHalf.LOWER ? p.above() : p.below();
        } else if (before.getBlock() instanceof BedBlock) {
            Direction f = before.getValue(BedBlock.FACING);
            c = before.getValue(BedBlock.PART) == BedPart.FOOT ? p.relative(f) : p.relative(f.getOpposite());
        } else return null;
        if (!level.isInWorldBounds(c)) return null;
        BlockState o = level.getBlockState(c);
        if (o.getBlock() != before.getBlock()) return null;
        if (before.getBlock() instanceof DoorBlock) {
            if (o.getValue(DoorBlock.HALF) == before.getValue(DoorBlock.HALF)
                || o.getValue(DoorBlock.FACING) != before.getValue(DoorBlock.FACING)) return null;
        } else if (before.getBlock() instanceof DoublePlantBlock) {
            if (o.getValue(DoublePlantBlock.HALF) == before.getValue(DoublePlantBlock.HALF)) return null;
        } else if (o.getValue(BedBlock.PART) == before.getValue(BedBlock.PART)
            || o.getValue(BedBlock.FACING) != before.getValue(BedBlock.FACING)) return null;
        return c;
    }

    private static String custody(FabricBody b, BlockPos c) {
        if (!b.level().isInWorldBounds(c) || !b.claimed(c) || !b.nativeInteraction(c)) return "not_in_claim";
        return b.runtime.subzones.fence(b,c);
    }

    static String checkPlace(FabricBody b, BlockPos p, BlockState after) {
        BlockPos c = placeCompanion(after, p);
        if (c == null) return null;
        String refusal = custody(b, c); if (refusal != null) return refusal;
        BlockState cur = b.level().getBlockState(c);
        if (cur.equals(placeCompanionState(after))) return null;
        if (!cur.isAir()) {
            String guard = b.creativeContainerGuard(c); if (guard != null) return guard;
        }
        if (!cur.isAir() && (!b.runtime.creativeHelper || cur.getDestroySpeed(b.level(), c) < 0)
            || b.level().getEntities(b.entity, new AABB(c)).stream()
                .anyMatch(e -> !(e instanceof net.minecraft.world.entity.Display))
            || b.entity.getBoundingBox().intersects(new AABB(c))) return "occupied";
        return null;
    }

    static String checkDig(FabricBody b, BlockPos p, BlockState before) {
        BlockPos c = digCompanion(b.level(), before, p);
        if (c == null) return null;
        String refusal = custody(b, c); if (refusal != null) return refusal;
        BlockState cur = b.level().getBlockState(c);
        String guard = b.creativeContainerGuard(c); if (guard != null) return guard;
        return cur.isAir() || cur.getDestroySpeed(b.level(), c) < 0 ? "unbreakable" : null;
    }
}
