package com.softmax.craftmax.adapter.fabric;

import net.fabricmc.fabric.api.event.Event;
import net.fabricmc.fabric.api.event.EventFactory;
import net.minecraft.core.BlockPos;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.entity.item.ItemEntity;

/** Server-thread, owner-attributed protection hooks for adapter-owned transfers.
 * These are real pre-commit hooks, not vanilla menu clicks: no player menu opens.
 * Returning false vetoes the transfer. Mutations require snapshot revalidation.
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
}
