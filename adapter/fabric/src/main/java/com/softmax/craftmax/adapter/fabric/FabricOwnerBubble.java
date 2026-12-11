package com.softmax.craftmax.adapter.fabric;

import java.util.UUID;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.entity.Display;
import net.minecraft.world.entity.EntityTypes;

/** Native tracking veto applies even to the initial spawn packet. No disk identity exists. */
final class FabricOwnerBubble extends Display.TextDisplay {
    private final UUID owner;
    FabricOwnerBubble(ServerLevel level,UUID owner) {super(EntityTypes.TEXT_DISPLAY,level);this.owner=owner;}
    @Override public boolean broadcastToPlayer(ServerPlayer player) {
        return owner.equals(player.getUUID()) && player.level()==level() && super.broadcastToPlayer(player);
    }
    @Override public boolean shouldBeSaved() {return false;}
}
