package com.softmax.craftmax.adapter.fabric;

import com.softmax.craftmax.adapter.core.*;
import java.util.Map;
import net.minecraft.core.Direction;
import net.minecraft.tags.FluidTags;
import net.minecraft.world.level.EmptyBlockGetter;
import net.minecraft.world.phys.AABB;
import net.minecraft.world.phys.shapes.BooleanOp;
import net.minecraft.world.phys.shapes.Shapes;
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
        BlockPos pos=new BlockPos(x,y,z);
        if(!b.level().isInWorldBounds(pos) || !b.claimed(pos)) return null;
        var chunk=b.level().getChunkSource().getChunkNow(x>>4,z>>4);
        return chunk==null?null:chunk.getBlockState(pos);
    }
    static Map<String,Object> query(FabricBody b,String what,Map<String,Object> args) {
        BlockPos feet=b.entity.blockPosition();
        var cell=new StructureQuery.Cell(feet.getX(),feet.getY(),feet.getZ());
        return switch(what) {
            case "heightmap" -> HeightmapQuery.observe(cell,args,new HeightmapQuery.Port() {
                public boolean available(int x,int y,int z) {return FabricSpatialQueries.available(b,x,y,z);}
                public HeightmapQuery.Kind kind(int x,int y,int z) {
                    BlockState s=state(b,x,y,z);
                    if(s==null) return null;
                    if(s.isAir()) return HeightmapQuery.Kind.AIR;
                    var fluid=s.getFluidState();
                    // Unknown stops the column scan and excludes the cell from pads.
                    if(!fluid.isEmpty()) return fluid.is(FluidTags.WATER)?HeightmapQuery.Kind.WATER:null;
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
            case "can_reach" -> ReachQuery.observe(new GroundRoute.Cell(cell.x(),cell.y(),cell.z()),args,new ReachPort(b));
            default -> throw new IllegalArgumentException("unsupported query");
        };
    }

    /** Block-only estimate. Shape callbacks get no live level or entity access. */
    private static final class ReachPort implements ReachQuery.Port {
        private final FabricBody body;
        private final double halfWidth,halfDepth,height;

        ReachPort(FabricBody body) {
            this.body=body;
            var box=body.entity.getBoundingBox();
            halfWidth=box.getXsize()/2;
            halfDepth=box.getZsize()/2;
            height=box.getYsize();
        }

        public boolean walks() {return body.walks();}
        public boolean standing(GroundRoute.Cell at) {return clear(at.center(),true);}
        public boolean open(GroundRoute.Cell at) {return clear(at.center(),false);}
        public boolean edge(GroundRoute.Cell from,GroundRoute.Cell to) {
            return FabricGroundNavigation.edge(from,to,p->clear(p,false));
        }

        private boolean clear(Vec3 p,boolean requireSupport) {
            var box=new AABB(p.x()-halfWidth,p.y(),p.z()-halfDepth,
                p.x()+halfWidth,p.y()+height,p.z()+halfDepth);
            boolean supported=false;
            // Include the layer below for shapes such as fences that extend above their cell.
            int below=(int)Math.floor(box.minY)-1;
            for(int x=(int)Math.floor(box.minX);x<box.maxX;x++)
                for(int z=(int)Math.floor(box.minZ);z<box.maxZ;z++)
                    for(int y=below;y<box.maxY;y++) {
                        BlockState s=state(body,x,y,z);
                        if(s==null) return false;
                        if(s.isAir()) continue;
                        BlockPos pos=new BlockPos(x,y,z);
                        var shape=s.getCollisionShape(EmptyBlockGetter.INSTANCE,pos);
                        if(!shape.isEmpty() && Shapes.joinIsNotEmpty(shape,Shapes.create(box.move(-x,-y,-z)),BooleanOp.AND))
                            return false;
                        if(requireSupport && y==below && s.isFaceSturdy(EmptyBlockGetter.INSTANCE,pos,Direction.UP))
                            supported=true;
                    }
            return !requireSupport || supported;
        }
    }
}
