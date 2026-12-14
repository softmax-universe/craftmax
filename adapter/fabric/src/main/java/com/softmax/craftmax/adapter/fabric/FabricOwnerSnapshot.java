package com.softmax.craftmax.adapter.fabric;

import java.util.*;
import java.util.function.Function;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.LivingEntity;
import net.minecraft.world.level.BlockGetter;
import net.minecraft.world.level.ClipContext;
import net.minecraft.world.level.block.entity.BlockEntity;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.material.FluidState;
import net.minecraft.world.phys.BlockHitResult;
import net.minecraft.world.phys.Vec3;
import net.minecraft.world.phys.shapes.CollisionContext;

/** Native server-thread owner ray, not a pose supplied by a frontend. */
final class FabricOwnerSnapshot {
    static final double MAX_RAY = 64.0;
    private FabricOwnerSnapshot() {}
    static Map<String,Object> capture(ServerPlayer player, Function<Entity,String> entityId) {
        var eye=player.getEyePosition(); var look=player.getViewVector(1);
        // Bukkit's player.rayTraceBlocks uses OUTLINE with an empty shape context.
        var ray=trace(player,ClipContext.Block.OUTLINE,CollisionContext.empty());
        Map<String,Object> target=null;
        double distance=ray.distance();
        if(ray.hit()!=null) {
            target=block(player,ray.hit().getBlockPos());
            target.put("face",ray.hit().getDirection().getName()); target.put("distance",Math.min(MAX_RAY,distance));
        }
        Entity selected=null; double nearest=distance;
        var entityEnd=eye.add(look.scale(distance));
        for(var e:distance==0?List.<Entity>of():player.level().getEntities(player,player.getBoundingBox().expandTowards(look.scale(distance)).inflate(1),
            e->e instanceof LivingEntity && !e.isSpectator() && !e.isInvisible())) {
            var crossing=e.getBoundingBox().clip(eye,entityEnd);
            double d=e.getBoundingBox().contains(eye)?0:crossing.map(eye::distanceTo).orElse(MAX_RAY+1.0);
            if(d<nearest) {selected=e;nearest=d;}
        }
        // Retain the solid target for existing consumers, but separately expose the
        // first fluid-aware hit. The same guarded traversal fences both rays.
        var surfaceRay=trace(player,ClipContext.Block.OUTLINE,ClipContext.Fluid.ANY,CollisionContext.empty());
        Map<String,Object> fluidHit=null, waterSurface=null;
        if(surfaceRay.hit()!=null && (ray.hit()==null || surfaceRay.distance()<ray.distance())) {
            var p=surfaceRay.hit().getBlockPos();
            var fluid=new LoadedBlocks((ServerLevel)player.level()).getFluidState(p);
            if(!fluid.isEmpty()) {
                fluidHit=block(player,p);
                fluidHit.put("face",surfaceRay.hit().getDirection().getName());
                fluidHit.put("distance",Math.min(MAX_RAY,surfaceRay.distance()));
                var blocks=new LoadedBlocks((ServerLevel)player.level());
                if((fluid.getType()==net.minecraft.world.level.material.Fluids.WATER || fluid.getType()==net.minecraft.world.level.material.Fluids.FLOWING_WATER)
                    && blocks.loaded(p.above()) && blocks.getFluidState(p.above()).isEmpty()) {
                    var hit=surfaceRay.hit().getLocation();
                    waterSurface=xyz(new Vec3(hit.x,p.getY()+1.0,hit.z));
                }
            }
        }
        Map<String,Object> result=new LinkedHashMap<>();
        result.put("version",1); result.put("captured_at",System.currentTimeMillis());
        result.put("pos",xyz(player.position())); result.put("yaw",(((double)player.getYRot()%360+540)%360)-180);
        result.put("fluid_hit",fluidHit); result.put("water_surface",waterSurface);
        result.put("pitch",(double)player.getXRot()); result.put("look",xyz(look)); result.put("looking_at",target);
        result.put("entity",selected==null?null:Map.of("id",entityId.apply(selected),
            "type",BuiltInRegistries.ENTITY_TYPE.getKey(selected.getType()).toString(),"distance",Math.min(MAX_RAY,nearest)));
        var below=BlockPos.containing(player.getX(),player.getY()-.01,player.getZ());
        var feetBlocks=new LoadedBlocks((ServerLevel)player.level());
        result.put("under_feet",player.level().isInWorldBounds(below)&&feetBlocks.loaded(below)?block(player,below):null);
        return result;
    }
    record Ray(BlockHitResult hit,double distance) {}
    /** Shared by the outline snapshot and legacy collider target; neither may load chunks. */
    static Ray trace(ServerPlayer player,ClipContext.Block blockMode,CollisionContext collisionContext) {
        return trace(player,blockMode,ClipContext.Fluid.NONE,collisionContext);
    }
    static Ray trace(ServerPlayer player,ClipContext.Block blockMode,ClipContext.Fluid fluidMode,CollisionContext collisionContext) {
        var eye=player.getEyePosition(); var look=player.getViewVector(1); var end=eye.add(look.scale(MAX_RAY));
        return trace((ServerLevel)player.level(),eye,end,blockMode,fluidMode,collisionContext);
    }
    static Ray trace(ServerLevel level,Vec3 eye,Vec3 end,ClipContext.Block blockMode,ClipContext.Fluid fluidMode,CollisionContext collisionContext) {
        double length=eye.distanceTo(end);
        var look=end.subtract(eye).normalize();
        var blocks=new LoadedBlocks(level);
        // Level.clip reads through getBlockState/getChunk and can synchronously load.
        // Find the known prefix without reading states; unknown space is not air or a hit.
        double limit=BlockGetter.traverseBlocks(eye,end,blocks,
            (view,p)->view.loaded(p)?null:entryDistance(eye,end,p),view->length);
        var knownEnd=eye.add(look.scale(limit));
        var context=new ClipContext(eye,knownEnd,blockMode,fluidMode,collisionContext);
        return limit==0?new Ray(null,0):BlockGetter.traverseBlocks(eye,knownEnd,context,(c,p)->{
            try {
                var state=blocks.getBlockState(p);
                var hit=blocks.clipWithInteractionOverride(eye,knownEnd,p,c.getBlockShape(state,blocks,p),state);
                var fluidHit=fluidMode==ClipContext.Fluid.NONE?null:
                    c.getFluidShape(blocks.getFluidState(p),blocks,p).clip(eye,knownEnd,p);
                if(fluidHit!=null && (hit==null || eye.distanceToSqr(fluidHit.getLocation())<eye.distanceToSqr(hit.getLocation()))) hit=fluidHit;
                return hit==null?null:new Ray(hit,eye.distanceTo(hit.getLocation()));
            } catch(UnknownCell unknown) {
                // Shape implementations may consult adjacent cells. Guard those reads too;
                // if their shape is unknowable, conservatively stop at this cell's entry.
                return new Ray(null,Math.min(limit,entryDistance(eye,knownEnd,p)));
            }
        },c->new Ray(null,limit));
    }
    private static double entryDistance(Vec3 from,Vec3 to,BlockPos p) {
        double t=0;
        double[] start={from.x,from.y,from.z}, delta={to.x-from.x,to.y-from.y,to.z-from.z};
        int[] cell={p.getX(),p.getY(),p.getZ()};
        for(int axis=0;axis<3;axis++) if(delta[axis]!=0)
            t=Math.max(t,(cell[axis]+(delta[axis]<0?1:0)-start[axis])/delta[axis]);
        return from.distanceTo(to)*Math.clamp(t,0,1);
    }
    private static final class UnknownCell extends RuntimeException {
        UnknownCell() { super(null,null,false,false); }
    }
    /** Guard shape-neighbour reads as well as the cells on the ray itself. */
    private record LoadedBlocks(ServerLevel level) implements BlockGetter {
        // Outside build height is known empty, not unknown. Still fence the horizontal
        // column, including shape-neighbour reads above/below the buildable volume.
        boolean loaded(BlockPos p) {
            return level.isInWorldBounds(new BlockPos(p.getX(),level.getMinY(),p.getZ())) && level.hasChunkAt(p)
                && level.getChunkSource().getChunkNow(p.getX()>>4,p.getZ()>>4)!=null;
        }
        private void requireLoaded(BlockPos p) { if(!loaded(p))throw new UnknownCell(); }
        @Override public BlockState getBlockState(BlockPos p) {
            requireLoaded(p);
            return level.isOutsideBuildHeight(p)?net.minecraft.world.level.block.Blocks.AIR.defaultBlockState():
                level.getChunkSource().getChunkNow(p.getX()>>4,p.getZ()>>4).getBlockState(p.immutable());
        }
        @Override public FluidState getFluidState(BlockPos p) { return getBlockState(p).getFluidState(); }
        @Override public BlockEntity getBlockEntity(BlockPos p) {
            requireLoaded(p);return level.isOutsideBuildHeight(p)?null:
                level.getChunkSource().getChunkNow(p.getX()>>4,p.getZ()>>4).getBlockEntities().get(p);
        }
        @Override public int getHeight() { return level.getHeight(); }
        @Override public int getMinY() { return level.getMinY(); }
    }
    private static Map<String,Object> xyz(Vec3 p) {return Map.of("x",p.x,"y",p.y,"z",p.z);}
    static Map<String,Object> block(ServerPlayer player,BlockPos p) {
        Map<String,Object> result=new LinkedHashMap<>(FabricBody.pos(p));
        result.put("block",FabricBody.blockId(new LoadedBlocks((ServerLevel)player.level()).getBlockState(p)));return result;
    }
}
