package com.softmax.craftmax.adapter.paper;

import java.util.*;
import java.util.function.Function;
import org.bukkit.*;
import org.bukkit.block.Block;
import org.bukkit.entity.*;
import org.bukkit.util.Vector;

/** Main-thread, owner-only observations. Never accepts a client-claimed pose. */
final class OwnerSnapshot {
    static final double MAX_RAY = 64.0;
    private OwnerSnapshot() {}
    static Map<String,Object> legacyLookingAt(Player speaker) {
        var ray = legacyRay(speaker); var hit = ray == null ? null : ray.getHitBlock();
        if (hit == null) return null;
        return Map.of("x",hit.getX(),"y",hit.getY(),"z",hit.getZ(),"block",hit.getType().getKey().toString());
    }
    static Map<String,Object> command(Player player,String owner,String dataClass,Map<String,Object> snapshot) {
        var data=new LinkedHashMap<String,Object>();var pos=player.getLocation();
        data.put("player",owner);data.put("data_class",dataClass);
        data.put("owner_pos",Map.of("x",pos.getBlockX(),"y",pos.getBlockY(),"z",pos.getBlockZ()));
        if(snapshot!=null)data.put("owner_snapshot",snapshot);
        data.put("looking_at",snapshot==null?null:legacyBlock(snapshot));return data;
    }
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
        var traced = trace(world,eye,look);
        double loadedDistance = traced.distance();
        var ray = traced.hit();
        var hit = ray == null ? null : ray.getHitBlock();
        double distance = hit == null ? loadedDistance : ray.getHitPosition().distance(eye.toVector());
        Map<String,Object> block = hit == null ? null : block(hit);
        if (block != null) {
            block.put("face",ray.getHitBlockFace().name().toLowerCase(Locale.ROOT));
            block.put("distance",Math.min(MAX_RAY,distance));
        }
        result.put("looking_at",block);
        var entities = entityRay(world,eye,look,distance,
            e -> e != player && e instanceof LivingEntity living && !living.isInvisible() && player.canSee(e)
                && (!(e instanceof Player p) || p.getGameMode() != GameMode.SPECTATOR));
        Entity entity = entities == null ? null : entities.getHitEntity();
        result.put("entity",entity == null ? null : Map.of("id",entityId.apply(entity),
            "type",entity.getType().getKey().toString(),"distance",Math.min(MAX_RAY,entities.getHitPosition().distance(eye.toVector()))));
        int y = (int)Math.floor(feet.getY()-.01);
        result.put("under_feet",y < world.getMinHeight() || y >= world.getMaxHeight()
            || !world.isChunkLoaded(feet.getBlockX() >> 4,feet.getBlockZ() >> 4)
            ? null : block(world.getBlockAt(feet.getBlockX(),y,feet.getBlockZ())));
        return result;
    }

    /** Native entity broadphase reads the loaded entity index, never chunks/blocks. */
    static org.bukkit.util.RayTraceResult entityRay(World world,Location eye,Vector look,double distance,
            java.util.function.Predicate<Entity> filter) {
        // Pinned CraftWorld -> ServerLevel.getEntities only visits indexed entities.
        // The guarded block ray already bounds visibility; an off-ray missing AABB
        // corner is irrelevant. Unqualified API implementations retain preflight.
        double limit=world.getClass().getName().startsWith("org.bukkit.craftbukkit.")
            ? distance : Math.min(distance,loadedRayDistance(world,eye,look,0));
        if(limit<=0)return null;
        var start=eye.toVector();var end=start.clone().add(look.clone().multiply(limit));
        var bounds=org.bukkit.util.BoundingBox.of(start,end).expand(1);
        org.bukkit.util.RayTraceResult nearest=null;
        for(var entity:world.getNearbyEntities(bounds,filter)) {
            var box=entity.getBoundingBox();
            var hit=box.contains(start)?new org.bukkit.util.RayTraceResult(start,entity):box.rayTrace(start,look,limit);
            if(hit==null)continue;
            double d=hit.getHitPosition().distance(start);
            // Bukkit's box ray can return an exit beyond the cap when the eye is
            // inside. Inside is distance zero; a hit on the occluder is not before it.
            if(d<limit){nearest=new org.bukkit.util.RayTraceResult(hit.getHitPosition(),entity);limit=d;}
        }
        return nearest;
    }
    /** Unknown terrain terminates native block visibility, never skips it. */
    private static LoadedOutline.Ray trace(World world, Location eye, Vector look) {
        if (world.getClass().getName().startsWith("org.bukkit.craftbukkit.")) {
            // Block shapes read through a guarded native view, not a speculative halo.
            return LoadedOutline.trace(world,eye,look,MAX_RAY);
        }
        // Non-CraftWorld API implementations have no qualified native block view.
        // Retain the safe conservative public-API path, never an unguarded ray.
        double distance=loadedRayDistance(world,eye,look);
        return new LoadedOutline.Ray(distance<=0?null:
            world.rayTraceBlocks(eye,look,distance,FluidCollisionMode.NEVER,false),distance);
    }
    static double loadedRayDistance(World world, Location eye, Vector look) {
        return loadedRayDistance(world,eye,look,1);
    }
    static double loadedRayDistance(World world, Location eye, Vector look, int halo) {
        // Native traversal also nudges the start backwards. At an integral eye
        // coordinate that can visit the previous cell and then read its neighbours.
        int startX = (int)Math.floor(eye.getX() - look.getX()*1e-5);
        int startZ = (int)Math.floor(eye.getZ() - look.getZ()*1e-5);
        int x = eye.getBlockX(), z = eye.getBlockZ();
        if (!loadedRectangle(world,startX,startZ,x,z,halo)) return 0;
        int stepX = (int)Math.signum(look.getX()), stepZ = (int)Math.signum(look.getZ());
        double deltaX = stepX == 0 ? Double.POSITIVE_INFINITY : 1 / Math.abs(look.getX());
        double deltaZ = stepZ == 0 ? Double.POSITIVE_INFINITY : 1 / Math.abs(look.getZ());
        double nextX = stepX == 0 ? Double.POSITIVE_INFINITY
            : ((stepX > 0 ? x + 1 : x) - eye.getX()) / look.getX();
        double nextZ = stepZ == 0 ? Double.POSITIVE_INFINITY
            : ((stepZ > 0 ? z + 1 : z) - eye.getZ()) / look.getZ();
        // Check just beyond the nominal endpoint too: native traversal expands it.
        while (Math.min(nextX,nextZ) <= MAX_RAY+1e-5) {
            double boundary = Math.min(nextX,nextZ);
            // Include both cells at exact corner crossings.
            if (nextX == boundary) { x += stepX; nextX += deltaX; }
            if (nextZ == boundary) { z += stepZ; nextZ += deltaZ; }
            if (!loadedRectangle(world,startX,startZ,x,z,halo)) {
                // Native voxel traversal nudges the endpoint (~range * 1e-7).
                // Stay inside the checked prefix even at integral/negative borders.
                return Math.max(0,Math.min(MAX_RAY,boundary - 1e-5));
            }
        }
        return MAX_RAY;
    }
    static org.bukkit.util.RayTraceResult legacyRay(Player player) {
        var eye=player.getEyeLocation(); var look=eye.getDirection();
        return trace(player.getWorld(),eye,look).hit();
    }
    private static boolean loadedRectangle(World world, int startX, int startZ, int x, int z, int halo) {
        for (int cx = (Math.min(startX,x)-halo) >> 4; cx <= (Math.max(startX,x)+halo) >> 4; cx++)
            for (int cz = (Math.min(startZ,z)-halo) >> 4; cz <= (Math.max(startZ,z)+halo) >> 4; cz++)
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
