package com.softmax.craftmax.adapter.fabric;

import com.softmax.craftmax.adapter.core.Action;
import net.fabricmc.fabric.api.event.Event;
import net.fabricmc.fabric.api.event.EventFactory;
import net.minecraft.core.BlockPos;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.Container;

/** Owner-attributed adapter container callbacks, in addition to vanilla and Fabric use gates.
 * Called on the server thread before disclosure/effects. False or an exception denies.
 * Mutations by a callback are detected by the adapter's post-callback snapshots.
 */
public final class FabricContainerEvents {
    private FabricContainerEvents() {}
    public enum Phase { OPEN, TRANSFER }
    @FunctionalInterface public interface Before {
        boolean allow(Phase phase,ServerPlayer owner,ServerLevel level,BlockPos position,Container container,Action action);
    }
    public static final Event<Before> BEFORE=EventFactory.createArrayBacked(Before.class,listeners->(phase,owner,level,pos,container,action)->{
        for(Before listener:listeners) {
            try {if(!listener.allow(phase,owner,level,pos,container,action)) return false;}
            catch(RuntimeException failure) {return false;}
        }
        return true;
    });
}
