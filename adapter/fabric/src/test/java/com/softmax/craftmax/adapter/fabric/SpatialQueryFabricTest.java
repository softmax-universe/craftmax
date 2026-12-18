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
}
