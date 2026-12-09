package com.softmax.craftmax.adapter.fabric;

import java.util.*;
import java.util.function.Function;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.LivingEntity;
import net.minecraft.world.level.ClipContext;
import net.minecraft.world.phys.HitResult;
import net.minecraft.world.phys.Vec3;

/** Native server-thread owner ray, not a pose supplied by a frontend. */
final class FabricOwnerSnapshot {
    private FabricOwnerSnapshot() {}
    static Map<String,Object> capture(ServerPlayer player, Function<Entity,String> entityId) {
        var eye=player.getEyePosition(); var look=player.getViewVector(1); var end=eye.add(look.scale(6));
        // Bukkit's player.rayTraceBlocks uses OUTLINE with an empty shape context.
        // Keep the native ports equal even for held-item-dependent scaffolding shapes.
        var hit=player.level().clip(new ClipContext(eye,end,ClipContext.Block.OUTLINE,ClipContext.Fluid.NONE,net.minecraft.world.phys.shapes.CollisionContext.empty()));
        Map<String,Object> target=null;
        double distance=6;
        if(hit.getType()==HitResult.Type.BLOCK && player.level().hasChunkAt(hit.getBlockPos())) {
            target=block(player,hit.getBlockPos()); distance=eye.distanceTo(hit.getLocation());
            target.put("face",hit.getDirection().getName()); target.put("distance",Math.min(6,distance));
        }
        Entity selected=null; double nearest=distance;
        for(var e:player.level().getEntities(player,player.getBoundingBox().expandTowards(look.scale(6)).inflate(1),
            e->e instanceof LivingEntity && !e.isSpectator() && !e.isInvisible())) {
            var crossing=e.getBoundingBox().clip(eye,end);
            double d=e.getBoundingBox().contains(eye)?0:crossing.map(eye::distanceTo).orElse(7.0);
            if(d<nearest) {selected=e;nearest=d;}
        }
        Map<String,Object> result=new LinkedHashMap<>();
        result.put("version",1); result.put("captured_at",System.currentTimeMillis());
        result.put("pos",xyz(player.position())); result.put("yaw",(((double)player.getYRot()%360+540)%360)-180);
        result.put("pitch",(double)player.getXRot()); result.put("look",xyz(look)); result.put("looking_at",target);
        result.put("entity",selected==null?null:Map.of("id",entityId.apply(selected),
            "type",BuiltInRegistries.ENTITY_TYPE.getKey(selected.getType()).toString(),"distance",Math.min(6,nearest)));
        var below=BlockPos.containing(player.getX(),player.getY()-.01,player.getZ());
        result.put("under_feet",player.level().isInWorldBounds(below)&&player.level().hasChunkAt(below)?block(player,below):null);
        return result;
    }
    private static Map<String,Object> xyz(Vec3 p) {return Map.of("x",p.x,"y",p.y,"z",p.z);}
    private static Map<String,Object> block(ServerPlayer player,BlockPos p) {
        Map<String,Object> result=new LinkedHashMap<>(FabricBody.pos(p));
        result.put("block",FabricBody.blockId(player.level().getBlockState(p)));return result;
    }
}
