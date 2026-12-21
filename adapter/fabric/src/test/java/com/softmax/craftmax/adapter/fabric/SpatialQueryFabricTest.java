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
