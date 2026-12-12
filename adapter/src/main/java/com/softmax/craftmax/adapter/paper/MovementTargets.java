package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.Vec3;
import java.util.UUID;
import java.util.function.Function;
import org.bukkit.entity.Entity;
import org.bukkit.entity.Player;

/** Resolve observed IDs only against live same-world entities, never display names. */
final class MovementTargets {
    private MovementTargets() {}
    static Vec3 resolve(Entity body, String id, Function<UUID,String> playerId, Function<String,Entity> helper) {
        Entity target = null;
        if (id.startsWith("h_")) target = helper.apply(id);
        else if (id.startsWith("p_")) target = body.getWorld().getPlayers().stream()
            .filter(p -> id.equals(playerId.apply(p.getUniqueId()))).findFirst().orElse(null);
        else if (id.startsWith("e_")) {
            try { target = body.getWorld().getEntity(UUID.fromString(id.substring(2))); }
            catch (IllegalArgumentException ignored) { return null; }
            if (target instanceof Player) return null;
        }
        if (target == null || target == body || !target.isValid() || target.isDead()
            || !body.getWorld().equals(target.getWorld()) || (target instanceof Player p && !p.isOnline())) return null;
        var at = target.getLocation();
        return new Vec3(at.getX(), at.getY(), at.getZ());
    }
}
