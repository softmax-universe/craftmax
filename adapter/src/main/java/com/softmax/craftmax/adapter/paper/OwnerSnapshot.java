package com.softmax.craftmax.adapter.paper;

import java.util.*;
import java.util.function.Function;
import org.bukkit.*;
import org.bukkit.block.Block;
import org.bukkit.entity.*;
import org.bukkit.util.Vector;

/** Main-thread, owner-only observations. Never accepts a client-claimed pose. */
final class OwnerSnapshot {
    private OwnerSnapshot() {}
    /** Capture time is evidence freshness, not a physical state change. */
    static boolean sameState(Map<String,Object> a, Map<String,Object> b) {
        return Objects.equals(withoutCaptureTime(a),withoutCaptureTime(b));
    }
    private static Map<String,Object> withoutCaptureTime(Map<String,Object> state) {
        if (state == null || !(state.get("owner") instanceof Map<?,?> owner)
            || !(owner.get("snapshot") instanceof Map<?,?> snapshot)) return state;
        var stableSnapshot = new LinkedHashMap<>(snapshot); stableSnapshot.remove("captured_at");
        var stableOwner = new LinkedHashMap<Object,Object>(owner); stableOwner.put("snapshot",stableSnapshot);
        var stable = new LinkedHashMap<>(state); stable.put("owner",stableOwner); return stable;
    }
    static Map<String,Object> capture(Player player, Function<Entity,String> entityId) {
        Location feet = player.getLocation(), eye = player.getEyeLocation();
        Vector look = eye.getDirection();
        Map<String,Object> result = new LinkedHashMap<>();
        result.put("version",1); result.put("captured_at",System.currentTimeMillis());
        result.put("pos",xyz(feet.getX(),feet.getY(),feet.getZ()));
        result.put("yaw",(((double)feet.getYaw()%360+540)%360)-180);
        result.put("pitch",(double)feet.getPitch());
        result.put("look",xyz(look.getX(),look.getY(),look.getZ()));
        var ray = player.rayTraceBlocks(6,FluidCollisionMode.NEVER);
        var hit = ray == null ? null : ray.getHitBlock();
        double distance = hit == null ? 6 : ray.getHitPosition().distance(eye.toVector());
        Map<String,Object> block = hit == null ? null : block(hit);
        if (block != null) {
            block.put("face",ray.getHitBlockFace().name().toLowerCase(Locale.ROOT));
            block.put("distance",Math.min(6,distance));
        }
        result.put("looking_at",block);
        var entities = player.getWorld().rayTraceEntities(eye,look,distance,0,
            e -> e != player && e instanceof LivingEntity living && !living.isInvisible() && player.canSee(e)
                && (!(e instanceof Player p) || p.getGameMode() != GameMode.SPECTATOR));
        Entity entity = entities == null ? null : entities.getHitEntity();
        result.put("entity",entity == null ? null : Map.of("id",entityId.apply(entity),
            "type",entity.getType().getKey().toString(),"distance",Math.min(6,entities.getHitPosition().distance(eye.toVector()))));
        int y = (int)Math.floor(feet.getY()-.01);
        result.put("under_feet",y < player.getWorld().getMinHeight() || y >= player.getWorld().getMaxHeight()
            ? null : block(player.getWorld().getBlockAt(feet.getBlockX(),y,feet.getBlockZ())));
        return result;
    }
    private static Map<String,Object> xyz(double x,double y,double z) { return Map.of("x",x,"y",y,"z",z); }
    private static Map<String,Object> block(Block b) {
        Map<String,Object> result = new LinkedHashMap<>();
        result.put("x",b.getX()); result.put("y",b.getY()); result.put("z",b.getZ());
        result.put("block",b.getType().getKey().toString()); return result;
    }
    static Map<String,Object> legacyBlock(Map<String,Object> snapshot) {
        if (!(snapshot.get("looking_at") instanceof Map<?,?> hit)) return null;
        Map<String,Object> result = new LinkedHashMap<>();
        for (String key : List.of("x","y","z","block")) result.put(key,hit.get(key));
        return result;
    }
}
