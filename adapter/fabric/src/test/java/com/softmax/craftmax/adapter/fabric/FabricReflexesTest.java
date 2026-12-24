package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.softmax.craftmax.adapter.core.*;
import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.atomic.*;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.material.Fluids;
import net.minecraft.world.phys.AABB;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;

/** Real reflex/movement ports on a deterministic lava column, not physical conformance. */
class FabricReflexesTest {
    @TempDir Path dir;
    NativePortTest fixture;
    FabricBody body;
    AtomicReference<Vec3> position;
    AtomicLong clock;
    TaskRunner runner;

    @BeforeAll static void bootstrap() { NativePortTest.bootstrap(); }
    @BeforeEach void setup() throws Exception {
        fixture=new NativePortTest(); fixture.dir=dir; fixture.setup(); body=fixture.body;
        position=new AtomicReference<>(new Vec3(.5,64.2,.5));
        when(fixture.entity.position()).thenAnswer(i -> new net.minecraft.world.phys.Vec3(position.get().x(),position.get().y(),position.get().z()));
        when(fixture.entity.getX()).thenAnswer(i -> position.get().x());
        when(fixture.entity.getY()).thenAnswer(i -> position.get().y());
        when(fixture.entity.getZ()).thenAnswer(i -> position.get().z());
        when(fixture.entity.getBoundingBox()).thenAnswer(i -> new AABB(-.175,0,-.175,.175,.6,.175)
            .move(position.get().x(),position.get().y(),position.get().z()));
        doAnswer(i -> { position.set(new Vec3(i.getArgument(0),i.getArgument(1),i.getArgument(2))); return null; })
            .when(fixture.entity).snapTo(anyDouble(),anyDouble(),anyDouble());
        doAnswer(i -> { position.set(new Vec3(i.getArgument(0),i.getArgument(1),i.getArgument(2))); return null; })
            .when(fixture.entity).snapTo(anyDouble(),anyDouble(),anyDouble(),anyFloat(),anyFloat());
        when(fixture.entity.isInLava()).thenAnswer(i -> position.get().y()<66);
        when(fixture.level.getBlockState(any())).thenAnswer(i -> ((BlockPos)i.getArgument(0)).getY()<66
            ? Blocks.LAVA.defaultBlockState() : Blocks.AIR.defaultBlockState());
        when(fixture.level.getFluidState(any())).thenAnswer(i -> ((BlockPos)i.getArgument(0)).getY()<66
            ? Fluids.LAVA.defaultFluidState() : Fluids.EMPTY.defaultFluidState());
        when(fixture.level.noCollision(eq(fixture.entity),any(AABB.class))).thenAnswer(i -> {
            AABB box=i.getArgument(1); // Narrow shaft: every horizontal escape hits a wall.
            return box.minX>=.3 && box.maxX<=.7 && box.minZ>=.3 && box.maxZ<=.7;
        });
        clock=new AtomicLong(); runner=new TaskRunner(body,clock::get,(task,pos)->{});
    }
    @AfterEach void cleanup() throws Exception { fixture.cleanup(); }

    @Test void flyingBodyRisesOutOfDeepLavaAndResumesSameTaskWithinOneSecond() {
        var results=new ArrayList<Result>();
        runner.submit(new Action("travel","mc.goto",body.helper.id(),60,Map.of("x",.5,"y",68,"z",.5)),results::add);
        runner.tick();
        assertTrue(runner.suspended());
        assertEquals(64.5,position.get().y(),1e-9,"first reflex must ascend immediately");
        for(int tick=1;tick<=10 && runner.suspended();tick++) {
            clock.set(tick*100); runner.tick();
        }
        assertNull(body.reflex());
        assertFalse(runner.suspended(),"must not stay in the 12-second lava suspension loop");
        assertEquals("travel",runner.activeId());
        assertTrue(results.isEmpty(),"escape resumes the original action, not an interrupted failure");
        assertTrue(position.get().y()>=66,"must cross into air even with lava directly below");
        assertEquals(.5,position.get().x(),1e-9); assertEquals(.5,position.get().z(),1e-9);
    }

    @Test void lowCeilingStillAllowsGuardedHorizontalExit() {
        position.set(new Vec3(.6,64.2,.5));
        when(fixture.entity.isInLava()).thenAnswer(i -> position.get().x()<1.175);
        when(fixture.level.noCollision(eq(fixture.entity),any(AABB.class))).thenAnswer(i ->
            ((AABB)i.getArgument(1)).maxY<=65);
        doAnswer(i -> {
            BlockPos p=i.getArgument(0);
            return (p.getY()==65 ? Blocks.STONE : p.getY()==64 && p.getX()==0
                ? Blocks.LAVA : Blocks.AIR).defaultBlockState();
        }).when(fixture.level).getBlockState(any());
        doAnswer(i -> fixture.level.getBlockState((BlockPos)i.getArgument(0)).getFluidState())
            .when(fixture.level).getFluidState(any());
        var reflexes=new FabricReflexes(body);
        for(int tick=0;tick<10 && fixture.entity.isInLava();tick++)reflexes.reflex("lava",tick*100,()->true);
        assertFalse(fixture.entity.isInLava(),"must use open lateral exit when the roof blocks ascent");
        assertEquals(64.2,position.get().y(),1e-9,"must not pass through the roof");
    }

    @Test void ceilingAndWallsPreventEscapeRatherThanTeleportingThroughThem() {
        when(fixture.level.noCollision(eq(fixture.entity),any(AABB.class))).thenReturn(false);
        Vec3 start=position.get(); new FabricReflexes(body).reflex("lava",0,()->true);
        assertEquals(start,position.get());
    }
    @Test void unloadedAscentIsRefused() {
        when(fixture.level.hasChunkAt(any(BlockPos.class))).thenReturn(false);
        Vec3 start=position.get(); new FabricReflexes(body).reflex("lava",0,()->true);
        assertEquals(start,position.get());
    }
    @Test void claimVetoPreventsLavaEscape() {
        doReturn(false).when(body).canRoam(any());
        Vec3 start=position.get(); new FabricReflexes(body).reflex("lava",0,()->true);
        assertEquals(start,position.get());
    }
    @Test void cancellationDuringCollisionCheckPreventsFinalHop() {
        var active=new AtomicBoolean(true);
        doAnswer(i -> { active.set(false); return false; }).when(body).blocked(any());
        Vec3 start=position.get(); new FabricReflexes(body).reflex("lava",0,active::get);
        assertEquals(start,position.get());
    }
    /** Water at y=65 on a wall at y=64 whose collision reaches y=65.5. */
    private void wallUnderWater(net.minecraft.world.level.block.Block above) {
        position.set(new Vec3(.5,65,.5));
        when(fixture.entity.isInLava()).thenReturn(false);
        doAnswer(i -> {
            int y=((BlockPos)i.getArgument(0)).getY();
            return (y==64 ? Blocks.STONE_BRICK_WALL : y==65 ? Blocks.WATER : y==66 ? above : Blocks.AIR).defaultBlockState();
        }).when(fixture.level).getBlockState(any());
        doAnswer(i -> ((BlockPos)i.getArgument(0)).getY()==65
            ? Fluids.WATER.defaultFluidState() : Fluids.EMPTY.defaultFluidState())
            .when(fixture.level).getFluidState(any());
        doAnswer(i -> ((AABB)i.getArgument(1)).minY>=65.5)
            .when(fixture.level).noCollision(eq(fixture.entity),any(AABB.class));
        when(fixture.entity.isInWater()).thenAnswer(i -> position.get().y()<66);
    }

    @Test void bodyInsideWallOverhangEscapesWater() {
        wallUnderWater(Blocks.AIR);
        var reflexes=new FabricReflexes(body);
        for(int tick=0;tick<10;tick++)reflexes.reflex("treadWater",tick*100,()->true);
        assertTrue(position.get().y()>=66,"must leave the water, not stay wedged in the wall");
    }

    @Test void wallOverhangLiftDoesNotEnterACeiling() {
        wallUnderWater(Blocks.STONE);
        Vec3 start=position.get(); new FabricReflexes(body).reflex("treadWater",0,()->true);
        assertEquals(start,position.get());
    }

    @Test void walkerDoesNotAcquireFlyingLavaAscent() {
        doReturn(true).when(body).walks();
        Vec3 start=position.get(); new FabricReflexes(body).reflex("lava",0,()->true);
        assertEquals(start,position.get());
    }
}
