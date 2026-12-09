package com.softmax.craftmax.adapter.fabric;

import java.util.Map;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.phys.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Reuses the real native registry fixture; no live model or server required. */
class GroundQueryFabricTest {
    @org.junit.jupiter.api.io.TempDir java.nio.file.Path dir;
    NativePortTest fixture;
    net.minecraft.server.level.ServerLevel level;
    FabricBody body;
    @org.junit.jupiter.api.BeforeAll static void bootstrap() { NativePortTest.bootstrap(); }
    @org.junit.jupiter.api.BeforeEach void setup() throws Exception {
        fixture=new NativePortTest(); fixture.dir=dir; fixture.setup();
        level=fixture.level; body=fixture.body;
    }
    @org.junit.jupiter.api.AfterEach void cleanup() throws Exception { fixture.cleanup(); }
    @Test void groundReportsLocalRoofAndNeverTheTerrainBelow() {
        BlockPos roof=new BlockPos(0,63,0);
        when(level.getBlockState(roof)).thenReturn(Blocks.OAK_PLANKS.defaultBlockState());
        assertEquals(Map.of("what","ground","ground",Map.of("pos",Map.of("x",0,"y",63,"z",0),
            "block","minecraft:oak_planks")),body.query("ground"));
        verify(level,never()).getBlockState(roof.below());
        verify(level,never()).setBlock(any(),any(),anyInt());
    }
    @Test void groundRejectsUnloadedAndUnclaimedBeforeReading() {
        BlockPos p=new BlockPos(0,63,0);
        when(level.hasChunkAt(p)).thenReturn(false);
        assertNull(body.query("ground").get("ground")); verify(level,never()).getBlockState(p);
        when(level.hasChunkAt(p)).thenReturn(true); doReturn(false).when(body).claimed(p);
        assertNull(body.query("ground").get("ground")); verify(level,never()).getBlockState(p);
    }
    @Test void groundDoesNotSeeThroughFirstSolidOccluder() {
        BlockPos p=new BlockPos(0,63,0);
        when(level.getBlockState(p)).thenReturn(Blocks.STONE.defaultBlockState());
        when(level.clip(any())).thenReturn(new BlockHitResult(new Vec3(0,64,0),net.minecraft.core.Direction.UP,p.above(),false));
        assertNull(body.query("ground").get("ground")); verify(level,never()).getBlockState(p.below());
    }
}
