package com.softmax.craftmax.adapter.fabric;

import com.softmax.craftmax.adapter.core.*;
import java.util.Map;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.block.state.BlockState;

/** Read-only spatial queries. Every read is non-loading (getChunkNow) and claim-checked first. */
final class FabricSpatialQueries {
    private FabricSpatialQueries() {}
    static boolean supports(String what) {
        return what.equals("heightmap") || what.equals("can_reach") || what.equals("voxel_projection");
    }
    private static boolean available(FabricBody b,int x,int y,int z) {
        BlockPos p=new BlockPos(x,y,z);
        return b.level().isInWorldBounds(p) && b.claimed(p) && b.level().getChunkSource().getChunkNow(x>>4,z>>4)!=null;
    }
    private static BlockState state(FabricBody b,int x,int y,int z) {
        var chunk=b.level().getChunkSource().getChunkNow(x>>4,z>>4);
        return chunk==null?null:chunk.getBlockState(new BlockPos(x,y,z));
    }
    static Map<String,Object> query(FabricBody b,String what,Map<String,Object> args) {
        BlockPos feet=b.entity.blockPosition();
        var cell=new StructureQuery.Cell(feet.getX(),feet.getY(),feet.getZ());
        return switch(what) {
            case "heightmap" -> HeightmapQuery.observe(cell,args,new HeightmapQuery.Port() {
                public boolean available(int x,int y,int z) {return FabricSpatialQueries.available(b,x,y,z);}
                public HeightmapQuery.Kind kind(int x,int y,int z) {
                    BlockState s=state(b,x,y,z);
                    if(s==null || s.isAir()) return HeightmapQuery.Kind.AIR;
                    if(!s.getFluidState().isEmpty()) return HeightmapQuery.Kind.WATER;
                    if(!s.isSolid()) return HeightmapQuery.Kind.AIR;
                    return FabricNaturalResources.natural(s)?HeightmapQuery.Kind.NATURAL:HeightmapQuery.Kind.CRAFTED;
                }
            });
            case "voxel_projection" -> VoxelViewQuery.observe(cell,args,new VoxelViewQuery.Port() {
                public boolean available(int x,int y,int z) {return FabricSpatialQueries.available(b,x,y,z);}
                public String block(int x,int y,int z) {
                    BlockState s=state(b,x,y,z);
                    return s==null||s.isAir()?null:FabricBody.blockId(s);
                }
            });
            case "can_reach" -> ReachQuery.observe(new GroundRoute.Cell(cell.x(),cell.y(),cell.z()),args,new ReachQuery.Port() {
                public boolean walks() {return b.walks();}
                public boolean standing(GroundRoute.Cell at) {
                    return available(at.x(),at.y(),at.z()) && available(at.x(),at.y()-1,at.z()) && b.navigation.supported(at);
                }
                public boolean edge(GroundRoute.Cell from,GroundRoute.Cell to) {return b.navigation.edge(from,to);}
                public boolean open(GroundRoute.Cell at) {
                    return available(at.x(),at.y(),at.z()) && !b.blocked(new Vec3(at.x()+.5,at.y(),at.z()+.5));
                }
                private boolean available(int x,int y,int z) {return FabricSpatialQueries.available(b,x,y,z);}
            });
            default -> throw new IllegalArgumentException("unsupported query");
        };
    }
}
