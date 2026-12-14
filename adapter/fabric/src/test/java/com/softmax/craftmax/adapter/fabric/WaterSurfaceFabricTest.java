package com.softmax.craftmax.adapter.fabric;

import java.util.Map;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.phys.Vec3;
import org.junit.jupiter.api.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class WaterSurfaceFabricTest {
    @org.junit.jupiter.api.io.TempDir java.nio.file.Path dir;
    NativePortTest f;
    @BeforeAll static void bootstrap() { NativePortTest.bootstrap(); }
    @BeforeEach void setup() throws Exception {
        f=new NativePortTest(); f.dir=dir; f.setup();
        when(f.level.getMinY()).thenReturn(-64); when(f.level.getMaxY()).thenReturn(320);
        when(f.level.getHeight()).thenReturn(384); when(f.level.getSeaLevel()).thenReturn(63);
        when(f.level.isOutsideBuildHeight(any(BlockPos.class))).thenAnswer(i->{int y=((BlockPos)i.getArgument(0)).getY();return y< -64 || y>=320;});
        when(f.level.getBlockState(any(BlockPos.class))).thenAnswer(i->{
            int y=((BlockPos)i.getArgument(0)).getY();
            return (y==45?Blocks.GRAVEL:y>=46 && y<=62?Blocks.WATER:Blocks.AIR).defaultBlockState();
        });
        when(f.entity.blockPosition()).thenReturn(new BlockPos(0,117,0));
        when(f.entity.getEyePosition()).thenReturn(new Vec3(.5,118,.5));
        when(f.entity.position()).thenReturn(new Vec3(.5,117,.5));
        when(f.body.owner().getEyePosition()).thenReturn(new Vec3(.5,118,.5));
        when(f.body.owner().getViewVector(1)).thenReturn(new Vec3(0,-1,0));
    }
    @AfterEach void cleanup() throws Exception { f.cleanup(); }
    @Test void gazeFindsWaterEvenWhenSolidSeabedIsBeyondRayRange() {
        var snapshot=f.body.ownerSnapshot();
        assertNull(snapshot.get("looking_at"));
        assertEquals("minecraft:water",((Map<?,?>)snapshot.get("fluid_hit")).get("block"));
        assertEquals(Map.of("x",.5,"y",63.0,"z",.5),snapshot.get("water_surface"));
        assertTrue(com.softmax.craftmax.adapter.wire.Schemas.load().validate("defs.json#/$defs/owner_snapshot",
            new com.fasterxml.jackson.databind.ObjectMapper().valueToTree(snapshot)).isEmpty());
        verify(f.level,never()).clip(any());
    }
    @Test void underwaterRayDoesNotMislabelInteriorWaterAsSurface() {
        when(f.body.owner().getEyePosition()).thenReturn(new Vec3(.5,55,.5));
        assertNull(f.body.ownerSnapshot().get("water_surface"));
    }
    @Test void solidRayIsRetainedAlongsideWaterRay() {
        when(f.body.owner().getEyePosition()).thenReturn(new Vec3(.5,100,.5));
        var snapshot=f.body.ownerSnapshot();
        assertEquals("minecraft:gravel",((Map<?,?>)snapshot.get("looking_at")).get("block"));
        assertEquals(62,((Map<?,?>)snapshot.get("fluid_hit")).get("y"));
    }
    @Test void solidBeforeWaterDoesNotExposeFluidBehindIt() {
        when(f.level.getBlockState(new BlockPos(0,90,0))).thenReturn(Blocks.STONE.defaultBlockState());
        var snapshot=f.body.ownerSnapshot();
        assertNull(snapshot.get("fluid_hit")); assertNull(snapshot.get("water_surface"));
    }
    @Test void unloadedWaterNeverLoadsOrInventsSurface() {
        when(f.level.hasChunkAt(any(BlockPos.class))).thenAnswer(i->((BlockPos)i.getArgument(0)).getY()>70);
        assertNull(f.body.ownerSnapshot().get("fluid_hit"));
        assertFalse(f.body.query("ground").containsKey("water_surface_y"));
        verify(f.level,never()).getBlockState(new BlockPos(0,62,0));
    }
    @Test void hoveringGroundReportsWaterlineAndSeabedWithoutMoving() {
        var evidence=f.body.query("ground");
        assertNull(evidence.get("ground")); assertEquals(63.0,evidence.get("water_surface_y"));
        assertEquals(63,evidence.get("sea_level")); assertEquals(45,evidence.get("seabed_y"));
        var result=Map.of("status","done","code","queried","evidence",evidence);
        assertTrue(com.softmax.craftmax.adapter.wire.Schemas.load().validate("ops/mc.query.json#/$defs/done",
            new com.fasterxml.jackson.databind.ObjectMapper().valueToTree(result)).isEmpty());
        verify(f.entity,never()).snapTo(anyDouble(),anyDouble(),anyDouble());
        verify(f.level,never()).setBlock(any(),any(),anyInt());
    }
    @Test void flowingWaterAlsoReportsSurface() {
        var flowing=Blocks.WATER.defaultBlockState().setValue(net.minecraft.world.level.block.LiquidBlock.LEVEL,1);
        when(f.level.getBlockState(new BlockPos(0,62,0))).thenReturn(flowing);
        assertNotNull(f.body.ownerSnapshot().get("water_surface"));
        assertEquals(63.0,f.body.query("ground").get("water_surface_y"));
    }
    @Test void waterlineIsObservedNotAssumedFromSeaLevel() {
        when(f.level.getSeaLevel()).thenReturn(80);
        assertEquals(63.0,f.body.query("ground").get("water_surface_y"));
    }
    @Test void hiddenOrUnclaimedWaterIsNotDisclosed() {
        when(f.entity.getEyePosition()).thenReturn(new Vec3(.5,250,.5));
        assertFalse(f.body.query("ground").containsKey("water_surface_y"));
        when(f.entity.getEyePosition()).thenReturn(new Vec3(.5,118,.5));
        doReturn(false).when(f.body).claimed(new BlockPos(0,62,0));
        assertFalse(f.body.query("ground").containsKey("water_surface_y"));
    }
    @Test void solidWaterloggedRoofDoesNotBecomeAWaterline() {
        var roots=Blocks.MANGROVE_ROOTS.defaultBlockState().setValue(
            net.minecraft.world.level.block.state.properties.BlockStateProperties.WATERLOGGED,true);
        assertTrue(roots.isSolid()); assertFalse(roots.getFluidState().isEmpty());
        when(f.level.getBlockState(new BlockPos(0,90,0))).thenReturn(roots);
        var evidence=f.body.query("ground");
        assertFalse(evidence.containsKey("water_surface_y"));
        assertFalse(evidence.containsKey("seabed_y"));
    }
    @Test void roofHidesWaterAndUnavailableBedIsNotInvented() {
        when(f.level.getBlockState(new BlockPos(0,90,0))).thenReturn(Blocks.STONE.defaultBlockState());
        assertFalse(f.body.query("ground").containsKey("water_surface_y"));
        when(f.level.getBlockState(new BlockPos(0,90,0))).thenReturn(Blocks.AIR.defaultBlockState());
        doReturn(false).when(f.body).claimed(new BlockPos(0,50,0));
        var evidence=f.body.query("ground");
        assertEquals(63.0,evidence.get("water_surface_y")); assertFalse(evidence.containsKey("seabed_y"));
    }
}
