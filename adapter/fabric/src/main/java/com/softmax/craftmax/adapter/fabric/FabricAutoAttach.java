package com.softmax.craftmax.adapter.fabric;

import com.softmax.craftmax.adapter.core.Action;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.resources.Identifier;
import net.minecraft.world.level.block.*;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.BlockStateProperties;

/** Deterministic standalone defaults; explicit state/face and area primitives opt out. */
final class FabricAutoAttach {
    private FabricAutoAttach() {}
    record Placement(BlockState state, Direction support) {}

    static Placement resolve(FabricBody body, Action a, BlockState state) {
        if (!a.op().equals("mc.place") || !FabricMultiPart.standalone(a)
            || a.args().containsKey("state") || a.args().containsKey("face")) return new Placement(state, null);
        var id = BuiltInRegistries.BLOCK.getKey(state.getBlock());
        String path = id.getPath();
        boolean lantern = state.getBlock() instanceof LanternBlock;
        String wall = switch (path) {
            case "torch" -> "wall_torch";
            case "soul_torch" -> "soul_wall_torch";
            case "redstone_torch" -> "redstone_wall_torch";
            default -> state.getBlock() instanceof StandingSignBlock ? path.substring(0, path.length()-5)+"_wall_sign" : null;
        };
        if (!id.getNamespace().equals("minecraft") || !lantern && wall == null) return new Placement(state, null);
        BlockPos p = FabricBody.at(a);
        if (sturdy(body, p, Direction.DOWN)) return new Placement(state, Direction.DOWN);
        if (lantern) {
            if (sturdy(body, p, Direction.UP))
                return new Placement(state.setValue(LanternBlock.HANGING, true), Direction.UP);
        } else {
            for (Direction d : new Direction[]{Direction.NORTH, Direction.SOUTH, Direction.EAST, Direction.WEST}) {
                if (!sturdy(body, p, d)) continue;
                BlockState attached = BuiltInRegistries.BLOCK.getValue(Identifier.parse("minecraft:"+wall)).defaultBlockState();
                Direction facing = d.getOpposite();
                // Semantic facing is authoritative: never silently attach the opposite way.
                if (a.args().containsKey("orient") && state.hasProperty(BlockStateProperties.HORIZONTAL_FACING)
                    && state.getValue(BlockStateProperties.HORIZONTAL_FACING) != facing) continue;
                return new Placement(attached.setValue(BlockStateProperties.HORIZONTAL_FACING, facing), d);
            }
        }
        return new Placement(state, Direction.DOWN);
    }

    private static boolean sturdy(FabricBody body, BlockPos p, Direction d) {
        BlockPos support = p.relative(d);
        return body.claimed(support) && body.level().getBlockState(support).isFaceSturdy(body.level(), support, d.getOpposite());
    }
}
