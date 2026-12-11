package com.softmax.craftmax.adapter.fabric;

import java.util.Map;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.block.Blocks;
import org.junit.jupiter.api.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Native registry fixture, not live-world evidence. */
class StructureQueryFabricTest {
    @org.junit.jupiter.api.io.TempDir java.nio.file.Path dir;
    NativePortTest fixture;
    java.util.function.Predicate<BlockPos> occupied=p->p.getX()>=0 && p.getX()<30
        && p.getZ()>=0 && p.getZ()<20 && p.getY()==65;
    @BeforeAll static void bootstrap() { NativePortTest.bootstrap(); }
    @BeforeEach void setup() throws Exception {
        fixture=new NativePortTest();fixture.dir=dir;fixture.setup();
        doReturn(true).when(fixture.body).claimed(any());
        when(fixture.level.getBlockState(any())).thenAnswer(i->{
            BlockPos p=i.getArgument(0);assertTrue(p.getY()>64,"read excluded ground");
            assertTrue(fixture.level.hasChunkAt(p),"read unloaded chunk");
            assertTrue(fixture.body.claimed(p),"read outside claim");
            return occupied.test(p)?Blocks.STONE_BRICKS.defaultBlockState():Blocks.AIR.defaultBlockState();
        });
    }
    @AfterEach void cleanup() throws Exception {fixture.cleanup();}
    Map<String,Object> query() {
        return fixture.body.query("structure",Map.of("seed",Map.of("x",0,"y",65,"z",0),"floor_y",64));
    }
    @Test void entireThirtyByTwentyRoofBeyondSixteenIsReadOnly() {
        var r=query();assertEquals(600,r.get("block_count"));assertEquals(false,r.get("truncated"));
        assertEquals(Map.of("min",Map.of("x",0,"y",65,"z",0),"max",Map.of("x",29,"y",65,"z",19)),r.get("bounds"));
        assertEquals(65,r.get("roof_y"));verify(fixture.level,never()).setBlock(any(),any(),anyInt());
        verify(fixture.level,never()).clip(any());
    }
    @Test void unloadedChunksAndDeniedClaimsNeverRead() {
        when(fixture.level.hasChunkAt(any(BlockPos.class))).thenAnswer(i->((BlockPos)i.getArgument(0)).getX()<16);
        var r=query();assertEquals(320,r.get("block_count"));assertEquals(true,r.get("truncated"));
        verify(fixture.level,never()).getBlockState(argThat(p->p.getX()>=16));
        doReturn(false).when(fixture.body).claimed(any());clearInvocations(fixture.level);
        assertEquals(false,query().get("found"));verify(fixture.level,never()).getBlockState(any());
    }
    @Test void visitedBudgetTruncatesDenseComponent() {
        occupied=p->true;var r=query();assertEquals(true,r.get("truncated"));
        assertTrue((int)r.get("block_count")<=8192);verify(fixture.level,atMost(8193)).getBlockState(any());
    }
}
