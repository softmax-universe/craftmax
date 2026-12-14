package com.softmax.craftmax.adapter.fabric;

import java.util.Map;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.block.state.BlockState;

/** Read-only loaded/claimed column waterline; never equate dimension sea level with observed water. */
final class FabricWaterColumn {
    private FabricWaterColumn() {}
    static void append(FabricBody body, BlockPos feet, Map<String,Object> evidence) {
        var level=body.level();
        Double waterY=null;
        // Bound custom dimensions too. Stop at the first solid: roofs are not oceans.
        int top=level.getMaxY()-1, bottom=Math.max(level.getMinY(),top-4095);
        for(int y=top;y>=bottom;y--) {
            var p=new BlockPos(feet.getX(),y,feet.getZ());
            if(!level.isInWorldBounds(p) || !level.hasChunkAt(p) || !body.claimed(p)) return;
            // Claim hooks may unload chunks. Recheck via the non-loading accessor.
            var chunk=level.getChunkSource().getChunkNow(p.getX()>>4,p.getZ()>>4);
            if(chunk==null) return;
            BlockState state=chunk.getBlockState(p);
            var fluid=state.getFluidState();
            if(waterY==null && (fluid.getType()==net.minecraft.world.level.material.Fluids.WATER || fluid.getType()==net.minecraft.world.level.material.Fluids.FLOWING_WATER)) {
                // Fluid height is 8/9 for an exposed source; the block placement
                // waterline is its top voxel boundary, not the visual fluid mesh.
                var eye=body.entity.getEyePosition();
                var target=new net.minecraft.world.phys.Vec3(p.getX()+.5,y+.999,p.getZ()+.5);
                if(eye.distanceToSqr(target)>128*128) return;
                var ray=FabricOwnerSnapshot.trace(level,eye,target,net.minecraft.world.level.ClipContext.Block.COLLIDER,
                    net.minecraft.world.level.ClipContext.Fluid.ANY,net.minecraft.world.phys.shapes.CollisionContext.empty());
                if(ray.hit()!=null ? !p.equals(ray.hit().getBlockPos()) : ray.distance()+1e-7<eye.distanceTo(target)) return;
                waterY=(double)y+1;
                evidence.put("water_surface_y",waterY);
                evidence.put("sea_level",level.getSeaLevel());
            }
            if(state.isSolid()) {
                if(waterY!=null) evidence.put("seabed_y",y);
                return;
            }
            // A non-water fluid is not a water column and may hide deeper water.
            if(!fluid.isEmpty() && !(fluid.getType()==net.minecraft.world.level.material.Fluids.WATER || fluid.getType()==net.minecraft.world.level.material.Fluids.FLOWING_WATER)) return;
        }
    }
}
