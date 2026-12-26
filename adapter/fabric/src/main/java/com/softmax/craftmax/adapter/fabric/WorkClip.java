package com.softmax.craftmax.adapter.fabric;

import net.minecraft.core.BlockPos;
import net.minecraft.world.level.material.Fluids;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.level.BlockGetter;
import net.minecraft.world.level.ClipContext;
import net.minecraft.world.level.material.FluidState;
import net.minecraft.world.phys.Vec3;
import net.minecraft.world.phys.shapes.Shapes;
import net.minecraft.world.phys.shapes.VoxelShape;

/**
 * Sightline for block work. Water doesn't occlude it, as it doesn't occlude a player's targeting; otherwise a build's
 * own water seals off the cells behind it from every stance. Collision shapes (also of waterlogged blocks) and lava
 * still occlude. Observation keeps treating water as opaque.
 */
final class WorkClip extends ClipContext {
    WorkClip(Vec3 from, Vec3 to, Entity entity) { super(from, to, Block.COLLIDER, Fluid.ANY, entity); }
    @Override public VoxelShape getFluidShape(FluidState fluid, BlockGetter level, BlockPos pos) {
        return fluid.getType() == Fluids.WATER || fluid.getType() == Fluids.WATER.getFlowing() ? Shapes.empty() : super.getFluidShape(fluid, level, pos);
    }
}
