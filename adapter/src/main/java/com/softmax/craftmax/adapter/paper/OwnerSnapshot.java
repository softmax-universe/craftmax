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
        World world = player.getWorld();
        double loadedDistance = loadedRayDistance(world,eye,look);
        // CraftWorld uses OUTLINE + CollisionContext.empty() when ignorePassableBlocks is false.
        // Keep the native selectable shape (flowers, torches, etc.), not collision boxes.
        var ray = loadedDistance <= 0 ? null
            : world.rayTraceBlocks(eye,look,loadedDistance,FluidCollisionMode.NEVER,false);
        var hit = ray == null ? null : ray.getHitBlock();
        double distance = hit == null ? loadedDistance : ray.getHitPosition().distance(eye.toVector());
        Map<String,Object> block = hit == null ? null : block(hit);
        if (block != null) {
            block.put("face",ray.getHitBlockFace().name().toLowerCase(Locale.ROOT));
            block.put("distance",Math.min(6,distance));
        }
        result.put("looking_at",block);
        var entities = distance <= 0 ? null : world.rayTraceEntities(eye,look,distance,0,
            e -> e != player && e instanceof LivingEntity living && !living.isInvisible() && player.canSee(e)
                && (!(e instanceof Player p) || p.getGameMode() != GameMode.SPECTATOR));
        Entity entity = entities == null ? null : entities.getHitEntity();
        result.put("entity",entity == null ? null : Map.of("id",entityId.apply(entity),
            "type",entity.getType().getKey().toString(),"distance",Math.min(6,entities.getHitPosition().distance(eye.toVector()))));
        int y = (int)Math.floor(feet.getY()-.01);
        result.put("under_feet",y < world.getMinHeight() || y >= world.getMaxHeight()
            || !world.isChunkLoaded(feet.getBlockX() >> 4,feet.getBlockZ() >> 4)
            ? null : block(world.getBlockAt(feet.getBlockX(),y,feet.getBlockZ())));
        return result;
    }

    /**
     * Bound both native rays BEFORE invoking APIs that may load chunks. Check the entire
     * horizontal swept rectangle, including a one-block shape-neighbour halo: OUTLINE
     * computation can consult adjacent blocks, and the entity ray queries an AABB, not
     * just the cells on the line. Unknown terrain terminates visibility, never skips it.
     */
    static double loadedRayDistance(World world, Location eye, Vector look) {
        // Native traversal also nudges the start backwards. At an integral eye
        // coordinate that can visit the previous cell and then read its neighbours.
        int startX = (int)Math.floor(eye.getX() - look.getX()*1e-5);
        int startZ = (int)Math.floor(eye.getZ() - look.getZ()*1e-5);
        int x = eye.getBlockX(), z = eye.getBlockZ();
        if (!loadedRectangle(world,startX,startZ,x,z)) return 0;
        int stepX = (int)Math.signum(look.getX()), stepZ = (int)Math.signum(look.getZ());
        double deltaX = stepX == 0 ? Double.POSITIVE_INFINITY : 1 / Math.abs(look.getX());
        double deltaZ = stepZ == 0 ? Double.POSITIVE_INFINITY : 1 / Math.abs(look.getZ());
        double nextX = stepX == 0 ? Double.POSITIVE_INFINITY
            : ((stepX > 0 ? x + 1 : x) - eye.getX()) / look.getX();
        double nextZ = stepZ == 0 ? Double.POSITIVE_INFINITY
            : ((stepZ > 0 ? z + 1 : z) - eye.getZ()) / look.getZ();
        // Check just beyond the nominal endpoint too: native traversal expands it.
        while (Math.min(nextX,nextZ) <= 6+1e-5) {
            double boundary = Math.min(nextX,nextZ);
            // Include both cells at exact corner crossings.
            if (nextX == boundary) { x += stepX; nextX += deltaX; }
            if (nextZ == boundary) { z += stepZ; nextZ += deltaZ; }
            if (!loadedRectangle(world,startX,startZ,x,z)) {
                // Native voxel traversal nudges the endpoint (~range * 1e-7).
                // Stay inside the checked prefix even at integral/negative borders.
                return Math.max(0,Math.min(6,boundary - 1e-5));
            }
        }
        return 6;
    }
    static org.bukkit.util.RayTraceResult legacyRay(Player player) {
        var eye=player.getEyeLocation(); var look=eye.getDirection();
        double distance=loadedRayDistance(player.getWorld(),eye,look);
        return distance<=0?null:player.getWorld().rayTraceBlocks(eye,look,distance,FluidCollisionMode.NEVER,false);
    }
    private static boolean loadedRectangle(World world, int startX, int startZ, int x, int z) {
        for (int cx = (Math.min(startX,x)-1) >> 4; cx <= (Math.max(startX,x)+1) >> 4; cx++)
            for (int cz = (Math.min(startZ,z)-1) >> 4; cz <= (Math.max(startZ,z)+1) >> 4; cz++)
                if (!world.isChunkLoaded(cx,cz)) return false;
        return true;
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
