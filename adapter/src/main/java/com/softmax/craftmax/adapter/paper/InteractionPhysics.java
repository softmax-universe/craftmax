package com.softmax.craftmax.adapter.paper;

import java.lang.reflect.*;
import org.bukkit.block.Block;
import org.bukkit.block.data.BlockData;
import org.bukkit.block.data.type.Switch;

/** Propagate admitted redstone effects exactly like the pinned Paper native blocks. */
final class InteractionPhysics {
    private InteractionPhysics() {}
    static void write(Block block, BlockData next) {
        boolean comparator=next instanceof org.bukkit.block.data.type.Comparator;
        boolean observer=next instanceof org.bukkit.block.data.type.Observer;
        if (!(next instanceof Switch) && !comparator && !observer) { block.setBlockData(next,true); return; }
        try {
            // Resolve the ABI before committing. Use the admitted snapshot, not a new
            // world observation. Native neighbour physics is part of this mutation;
            // do not read or rewrite the supporting block through Bukkit.
            var loader=block.getClass().getClassLoader();
            var stateType=Class.forName("net.minecraft.world.level.block.state.BlockState",true,loader);
            var levelType=Class.forName("net.minecraft.world.level.Level",true,loader);
            var posType=Class.forName("net.minecraft.core.BlockPos",true,loader);
            Object state=next.getClass().getMethod("getState").invoke(next);
            Object nativeBlock=stateType.getMethod("getBlock").invoke(state);
            // Comparator use recomputes its block-entity output even when the
            // powered bit is unchanged; notifying neighbours alone cannot do that.
            Method notify=comparator
                ? nativeBlock.getClass().getDeclaredMethod("refreshOutputState",levelType,posType,stateType)
                : observer
                    ? nativeBlock.getClass().getDeclaredMethod("updateNeighborsInFront",levelType,posType,stateType)
                    : nativeBlock.getClass().getDeclaredMethod("updateNeighbours",stateType,levelType,posType);
            notify.setAccessible(true);
            Object level=block.getClass().getMethod("getHandle").invoke(block);
            Object pos=block.getClass().getMethod("getPosition").invoke(block);
            // Observer shape updates schedule other observers outside this write.
            // Keep source shapes quiet; explicit native output still powers dust.
            block.setBlockData(next,!observer);
            if (comparator || observer) notify.invoke(nativeBlock,level,pos,state);
            else notify.invoke(nativeBlock,state,level,pos);
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException("Unsupported Paper interaction physics ABI",e);
        }
    }
}