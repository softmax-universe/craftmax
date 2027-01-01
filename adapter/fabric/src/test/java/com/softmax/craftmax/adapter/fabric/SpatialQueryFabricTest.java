package com.softmax.craftmax.adapter.fabric;

import java.util.List;
import java.util.Map;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.block.Blocks;
import org.junit.jupiter.api.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/** Native registry fixture, not live-world evidence. */
class SpatialQueryFabricTest {
    @org.junit.jupiter.api.io.TempDir java.nio.file.Path dir;
    NativePortTest fixture;
    @BeforeAll static void bootstrap() { NativePortTest.bootstrap(); }
    @BeforeEach void setup() throws Exception {
        fixture=new NativePortTest();fixture.dir=dir;fixture.setup();
        doReturn(true).when(fixture.body).claimed(any());
        when(fixture.level.getBlockState(any())).thenAnswer(i->{
            BlockPos p=i.getArgument(0);
            assertTrue(fixture.level.hasChunkAt(p),"read unloaded chunk");
            assertTrue(fixture.body.claimed(p),"read outside claim");
            return p.getY()<=64?Blocks.GRASS_BLOCK.defaultBlockState():Blocks.AIR.defaultBlockState();
        });
    }
    @AfterEach void cleanup() throws Exception {fixture.cleanup();}
    @Test void blocksDoNotReadBehindWallOrOutsideLoadedClaim() {
        var target=new BlockPos(2,64,0);
        when(fixture.level.clip(any())).thenReturn(new net.minecraft.world.phys.BlockHitResult(
            new net.minecraft.world.phys.Vec3(1,64.5,.5),net.minecraft.core.Direction.WEST,new BlockPos(1,64,0),false));
        var args=Map.<String,Object>of("min",Map.of("x",2,"y",64,"z",0),"max",Map.of("x",2,"y",64,"z",0));
        assertEquals(List.of(0),fixture.body.query("blocks",args).get("cells"));
        verify(fixture.level,never()).getBlockState(target);
        clearInvocations(fixture.level);
        doReturn(false).when(fixture.body).claimed(any());
        assertEquals(List.of("unknown"),fixture.body.query("blocks",args).get("palette"));
        verify(fixture.level,never()).clip(any());
        verify(fixture.level,never()).getBlockState(any());
        doReturn(true).when(fixture.body).claimed(any());
        when(fixture.level.hasChunkAt(target)).thenReturn(false);
        assertEquals(List.of(0),fixture.body.query("blocks",args).get("cells"));
        verify(fixture.level,never()).clip(any());
    }
    @Test void blockRayRefusesUnloadedIntermediateChunkBeforeNativeClip() {
        // Eye and target chunks are loaded, but the diagonal crosses an unavailable corner.
        when(fixture.entity.blockPosition()).thenReturn(new BlockPos(15,64,15));
        doReturn(new com.softmax.craftmax.adapter.core.Vec3(15,64,15)).when(fixture.body).position();
        when(fixture.entity.position()).thenReturn(new net.minecraft.world.phys.Vec3(15.5,64,15.5));
        when(fixture.entity.getEyePosition()).thenReturn(new net.minecraft.world.phys.Vec3(15.5,65,15.5));
        when(fixture.level.getChunkSource().getChunkNow(1,0)).thenReturn(null);
        var args=Map.<String,Object>of("min",Map.of("x",17,"y",64,"z",17),"max",Map.of("x",17,"y",64,"z",17));
        assertEquals(List.of("unknown"),fixture.body.query("blocks",args).get("palette"));
        verify(fixture.level,never()).clip(any());
        verify(fixture.level,never()).getBlockState(any());
        when(fixture.level.getChunkSource().getChunkNow(1,0)).thenReturn(mock(net.minecraft.world.level.chunk.LevelChunk.class));
        fixture.body.query("blocks",args);
        verify(fixture.level).clip(any());
    }
    @Test void blockRayFencesNativeExtensionBehindBoundaryEye() {
        when(fixture.entity.blockPosition()).thenReturn(new BlockPos(16,64,0));
        when(fixture.entity.position()).thenReturn(new net.minecraft.world.phys.Vec3(16,64,.5));
        when(fixture.entity.getEyePosition()).thenReturn(new net.minecraft.world.phys.Vec3(16,65,.5));
        when(fixture.level.getChunkSource().getChunkNow(0,0)).thenReturn(null);
        var args=Map.<String,Object>of("min",Map.of("x",17,"y",64,"z",0),"max",Map.of("x",17,"y",64,"z",0));
        assertEquals(List.of("unknown"),fixture.body.query("blocks",args).get("palette"));
        verify(fixture.level,never()).clip(any());
        when(fixture.level.getChunkSource().getChunkNow(0,0)).thenReturn(mock(net.minecraft.world.level.chunk.LevelChunk.class));
        fixture.body.query("blocks",args);
        verify(fixture.level).clip(any());
    }
    @Test void nearestOpenFencesCollisionFootprintAndSupportBeforeNativeReads() {
        doReturn(new com.softmax.craftmax.adapter.core.Vec3(7,65,7)).when(fixture.body).position();
        var cell=new com.softmax.craftmax.adapter.core.StructureQuery.Cell(7,65,7);
        assertTrue(fixture.body.availableRoamCell(cell));
        doReturn(false).when(fixture.body).claimed(new BlockPos(8,66,7));
        assertFalse(fixture.body.availableRoamCell(cell));
        var args=Map.<String,Object>of("near",Map.of("x",7,"y",65,"z",7),"radius",1);
        // No candidate in this radius may inspect the denied body-height cell.
        doReturn(false).when(fixture.body).claimed(any());
        assertEquals(false,com.softmax.craftmax.adapter.core.LocalGeometryQuery.nearestOpen(fixture.body,args).get("reachable"));
        verify(fixture.level,never()).noCollision(any(),any(net.minecraft.world.phys.AABB.class));
        doReturn(true).when(fixture.body).claimed(any());
        doReturn(false).when(fixture.body).claimed(new BlockPos(7,64,7));
        assertFalse(fixture.body.availableRoamCell(cell));
        doReturn(true).when(fixture.body).claimed(any());
        doReturn(false).when(fixture.body).claimed(new BlockPos(7,63,7));
        assertFalse(fixture.body.availableRoamCell(cell));
        doReturn(true).when(fixture.body).claimed(any());
        when(fixture.level.getChunkSource().getChunkNow(1,0)).thenReturn(null);
        assertFalse(fixture.body.availableRoamCell(new com.softmax.craftmax.adapter.core.StructureQuery.Cell(15,65,7)));
    }
    @Test void standingOnUsesTheContactVoxelForSlabsAndFullBlocks() {
        when(fixture.entity.getX()).thenReturn(.5);
        when(fixture.entity.getZ()).thenReturn(.5);
        when(fixture.entity.getY()).thenReturn(65.0);
        doReturn(Blocks.STONE.defaultBlockState()).when(fixture.level).getBlockState(new BlockPos(0,64,0));
        assertEquals("minecraft:stone",fixture.body.perception().get("standing_on"));
        when(fixture.entity.getY()).thenReturn(64.5);
        doReturn(Blocks.OAK_SLAB.defaultBlockState()).when(fixture.level).getBlockState(new BlockPos(0,64,0));
        doReturn(Blocks.DIRT.defaultBlockState()).when(fixture.level).getBlockState(new BlockPos(0,63,0));
        assertEquals("minecraft:oak_slab",fixture.body.perception().get("standing_on"));
        when(fixture.entity.onGround()).thenReturn(true);
        when(fixture.entity.getX()).thenReturn(1.1);
        fixture.entity.mainSupportingBlockPos=java.util.Optional.of(new BlockPos(0,64,0));
        assertEquals("minecraft:oak_slab",fixture.body.perception().get("standing_on"));
        assertEquals(64.5,fixture.body.perception().get("surface_y"));
        doReturn(false).when(fixture.body).claimed(new BlockPos(0,64,0));
        assertFalse(fixture.body.perception().containsKey("standing_on"));
    }
    @Test void heightmapReadsNaturalSurfaceAndNeverMutates() {
        var r=fixture.body.query("heightmap",Map.of("radius",1));
        assertEquals("heightmap",r.get("what"));
        assertEquals(List.of("NNN","NNN","NNN"),r.get("surfaces"));
        verify(fixture.level,never()).setBlock(any(),any(),anyInt());
    }
    @Test void deniedClaimsAreNeverReadAndReportUnknown() {
        doReturn(false).when(fixture.body).claimed(any());
        var r=fixture.body.query("heightmap",Map.of("radius",1));
        assertEquals(List.of("UUU","UUU","UUU"),r.get("surfaces"));
        verify(fixture.level,never()).getBlockState(any());
    }
    @Test void voxelProjectionAndReachAreClaimGated() {
        var v=fixture.body.query("voxel_projection",Map.of("min",Map.of("x",0,"y",64,"z",0),"max",Map.of("x",1,"y",65,"z",1)));
        assertEquals("voxel_projection",v.get("what"));
        doReturn(false).when(fixture.body).claimed(any());
        var reach=fixture.body.query("can_reach",Map.of("to",Map.of("x",3,"y",65,"z",0)));
        assertEquals(false,reach.get("reachable"));
    }
    @Test void roofedFloorPlanUsesNativeBlocksAndClaimFences() {
        doAnswer(i->{
            BlockPos p=i.getArgument(0);
            assertTrue(fixture.body.claimed(p));
            assertTrue(fixture.level.hasChunkAt(p));
            if(p.getY()==67) return Blocks.SPRUCE_PLANKS.defaultBlockState();
            if(p.getX()==1 && p.getZ()==0) return Blocks.OAK_DOOR.defaultBlockState();
            if(p.getX()==2 && p.getZ()==2) return Blocks.GLASS_PANE.defaultBlockState();
            return (p.getX()==0 || p.getX()==2 || p.getZ()==0 || p.getZ()==2
                ? Blocks.STONE : Blocks.AIR).defaultBlockState();
        }).when(fixture.level).getBlockState(any());
        var args=Map.<String,Object>of("min",Map.of("x",0,"y",65,"z",0),
            "max",Map.of("x",2,"y",67,"z",2),"slice_y",65);
        var r=fixture.body.query("voxel_projection",args);
        assertEquals(List.of("DBD","D.D","DDA"),r.get("slice_view"));
        assertEquals(Map.of("A","minecraft:glass_pane","B","minecraft:oak_door",
            "C","minecraft:spruce_planks","D","minecraft:stone",".","air"),r.get("legend"));
        clearInvocations(fixture.level);
        doReturn(false).when(fixture.body).claimed(any());
        assertEquals(List.of("???","???","???"),fixture.body.query("voxel_projection",args).get("slice_view"));
        verify(fixture.level,never()).getBlockState(any());
    }
    private boolean reach(int from,int to,String mode) {
        var result=fixture.body.query("can_reach",Map.of("mode",mode,
            "from",Map.of("x",from,"y",65,"z",0),"to",Map.of("x",to,"y",65,"z",0)));
        return Boolean.TRUE.equals(result.get("reachable"));
    }
    @Test void walkingSweepAndFlightUseOnlyFencedBlockReads() {
        assertTrue(reach(0,1,"walk"));
        assertTrue(reach(0,1,"body"));
        doAnswer(i->((BlockPos)i.getArgument(0)).getX()>=0).when(fixture.body).claimed(any());
        assertFalse(reach(-1,0,"walk"));
        verify(fixture.level,never()).noCollision(any(),any(net.minecraft.world.phys.AABB.class));
    }
    @Test void fullBodyAndSupportMustBeAvailable() {
        when(fixture.entity.getBoundingBox()).thenReturn(new net.minecraft.world.phys.AABB(-.7,65,-.7,.7,67.7,.7));
        assertTrue(reach(15,15,"walk"));
        doReturn(false).when(fixture.body).claimed(new BlockPos(16,67,1));
        assertFalse(reach(15,15,"body"));
        assertFalse(reach(15,15,"walk"));
        doReturn(true).when(fixture.body).claimed(any());
        when(fixture.level.getChunkSource().getChunkNow(1,0)).thenReturn(null);
        assertFalse(reach(15,15,"body"));
        assertFalse(reach(15,15,"walk"));
        doReturn(false).when(fixture.body).claimed(new BlockPos(0,64,0));
        assertFalse(reach(0,0,"walk"));
    }
    @Test void lavaIsUnknownAndCannotAttractOrSupportPads() {
        doAnswer(i->{
            BlockPos pos=i.getArgument(0);
            if(pos.getY()>64) return Blocks.AIR.defaultBlockState();
            return (pos.getX()==0?Blocks.STONE:Blocks.LAVA).defaultBlockState();
        }).when(fixture.level).getBlockState(any());
        var result=fixture.body.query("heightmap",Map.of("radius",1,"pad_width",1,"prefer","near_water"));
        assertEquals(List.of("UNU","UNU","UNU"),result.get("surfaces"));
        var pad=(Map<?,?>)result.get("suggested_pad");
        assertEquals(0,pad.get("x"));
        assertEquals(false,pad.get("water_adjacent"));
    }
    @Test void taggedWaterAttractsPads() {
        // Bootstrap has no server datapack tags.
        var water=mock(net.minecraft.world.level.block.state.BlockState.class);
        var fluid=mock(net.minecraft.world.level.material.FluidState.class);
        when(water.getFluidState()).thenReturn(fluid);
        when(fluid.is(net.minecraft.tags.FluidTags.WATER)).thenReturn(true);
        doReturn(water).when(fixture.level).getBlockState(new BlockPos(0,64,0));
        var result=fixture.body.query("heightmap",Map.of("radius",1,"pad_width",1,"prefer","near_water"));
        assertEquals(List.of("NNN","NWN","NNN"),result.get("surfaces"));
        assertEquals(true,((Map<?,?>)result.get("suggested_pad")).get("water_adjacent"));
    }
    @Test void stepUpChecksHeadroomOverTheLowerCellDuringTheSweep() {
        doAnswer(i->{
            BlockPos p=i.getArgument(0);
            return p.getZ()==0 && p.getX()>=0 && p.getX()<=1 && p.getY()>=64 && p.getY()<=66;
        }).when(fixture.body).claimed(any());
        doReturn(Blocks.STONE.defaultBlockState()).when(fixture.level).getBlockState(new BlockPos(1,65,0));
        var args=Map.<String,Object>of("mode","walk","from",Map.of("x",0,"y",65,"z",0),
            "to",Map.of("x",1,"y",66,"z",0));
        assertEquals(true,fixture.body.query("can_reach",args).get("reachable"));
        doReturn(Blocks.STONE.defaultBlockState()).when(fixture.level).getBlockState(new BlockPos(0,66,0));
        assertEquals(false,fixture.body.query("can_reach",args).get("reachable"));
        doReturn(false).when(fixture.body).claimed(new BlockPos(0,66,0));
        assertEquals(false,fixture.body.query("can_reach",args).get("reachable"));
    }
}
