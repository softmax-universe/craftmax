package com.softmax.craftmax.adapter.fabric;

import com.softmax.craftmax.adapter.core.Vec3;
import java.util.UUID;
import net.minecraft.world.entity.Entity;

final class FabricMovementTargets {
    private FabricMovementTargets() {}
    static Vec3 resolve(FabricBody body, String id) {
        Entity target = null;
        if (id.startsWith("h_")) {
            var helper = body.runtime.bodies.get(id);
            if (helper != null) target = helper.entity;
        } else if (id.startsWith("p_")) target = body.level().players().stream()
            .filter(p -> id.equals(body.runtime.state.playerId(p.getUUID()))).findFirst().orElse(null);
        else if (id.startsWith("e_")) {
            try { target = body.level().getEntity(UUID.fromString(id.substring(2))); }
            catch (IllegalArgumentException ignored) { return null; }
            if (target instanceof net.minecraft.server.level.ServerPlayer) return null;
        }
        if (target == null || target == body.entity || target.isRemoved() || !target.isAlive()
            || target.level() != body.level()) return null;
        return new Vec3(target.getX(), target.getY(), target.getZ());
    }
}
