package com.softmax.craftmax.adapter.fabric;

import com.softmax.craftmax.adapter.core.Action;
import net.fabricmc.fabric.api.event.Event;
import net.fabricmc.fabric.api.event.EventFactory;
import net.minecraft.core.BlockPos;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.Container;
import net.minecraft.world.entity.item.ItemEntity;

/** Owner-attributed pre-commit callbacks, not vanilla menu clicks.
 * Every callback is followed by native snapshot and custody revalidation.
 */
public final class FabricContainerEvents {
    private FabricContainerEvents() {}
    @FunctionalInterface public interface ContainerCallback {
        boolean allow(ServerPlayer owner, BlockPos target);
    }
    @FunctionalInterface public interface PickupCallback {
        boolean allow(ServerPlayer owner, ItemEntity item);
    }
    public static final Event<ContainerCallback> OPEN = containerEvent();
    public static final Event<ContainerCallback> TRANSFER = containerEvent();
    public static final Event<PickupCallback> PICKUP = EventFactory.createArrayBacked(PickupCallback.class,
        listeners -> (owner,item) -> { for(var listener:listeners) if(!listener.allow(owner,item)) return false; return true; });
    private static Event<ContainerCallback> containerEvent() {
        return EventFactory.createArrayBacked(ContainerCallback.class,
            listeners -> (owner,target) -> { for(var listener:listeners) if(!listener.allow(owner,target)) return false; return true; });
    }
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
