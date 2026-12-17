package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.nio.file.Path;
import java.util.*;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.resources.Identifier;
import net.minecraft.world.entity.LivingEntity;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.phys.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;

/** Real native voxel traversal and shapes; no mocked level.clip result. */
class OwnerSnapshotLoadedOnlyTest {
    @TempDir Path dir;
    NativePortTest f;
    @BeforeAll static void bootstrap() { NativePortTest.bootstrap(); }
    @BeforeEach void setup() throws Exception {
        f=new NativePortTest(); f.dir=dir; f.setup();
        // East across a loaded-chunk boundary two blocks from the eye.
        var p=f.body.owner();
        when(p.getEyePosition()).thenReturn(new Vec3(14,65.5,.5));
        when(p.getViewVector(1)).thenReturn(new Vec3(1,0,0));
        when(p.position()).thenReturn(new Vec3(14,64,.5));
        when(p.getX()).thenReturn(14.0); when(p.getY()).thenReturn(64.0); when(p.getZ()).thenReturn(.5);
        when(p.getBoundingBox()).thenReturn(new AABB(13.7,64,.2,14.3,65.8,.8));
        when(f.level.hasChunkAt(any(BlockPos.class))).thenAnswer(i->((BlockPos)i.getArgument(0)).getX()<16);
        // Any raw read outside the loaded prefix is an actual regression, not air.
        when(f.level.getBlockState(any())).thenAnswer(i->{
            BlockPos pos=i.getArgument(0); assertTrue(pos.getX()<16,"read unknown cell "+pos);
            return Blocks.AIR.defaultBlockState();
        });
    }
    @AfterEach void cleanup() throws Exception { f.cleanup(); }
    Map<String,Object> capture() { return FabricOwnerSnapshot.capture(f.body.owner(),e->"e_test"); }
    LivingEntity cow(double x) {
        var e=mock(LivingEntity.class);
        when(e.getBoundingBox()).thenReturn(new AABB(x,65,.2,x+.25,66,.8));
        doReturn(BuiltInRegistries.ENTITY_TYPE.getValue(Identifier.parse("minecraft:cow"))).when(e).getType();
        return e;
    }
    @Test void ticketedHolderWithPendingFullChunkDoesNotLoadRayMaterialOrFeet() {
        when(f.level.hasChunkAt(any(BlockPos.class))).thenReturn(true);
        when(f.level.getChunkSource().getChunkNow(anyInt(),anyInt())).thenReturn(null);
        var result=capture();assertNull(result.get("looking_at"));assertNull(result.get("entity"));assertNull(result.get("under_feet"));
        verify(f.level,never()).getBlockState(any());verify(f.level,never()).getBlockEntity(any());
    }
    @Test void unknownCellStopsRayWithoutCallingLoadingClipOrInventingBlockHit() {
        assertNull(capture().get("looking_at"));
        verify(f.level,never()).clip(any());
        verify(f.level,never()).getBlockState(argThat(p->p.getX()>=16));
        verify(f.level,never()).getFluidState(any());
        verify(f.level,never()).getBlockEntity(any());
    }
    @Test void unknownCellOccludesEntitiesEvenWhenLaterChunkIsLoaded() {
        when(f.level.hasChunkAt(any(BlockPos.class))).thenAnswer(i->((BlockPos)i.getArgument(0)).getX()!=16);
        var behind=cow(17); var before=cow(15); var boundary=cow(16);
        when(f.level.getEntities(eq(f.body.owner()),any(AABB.class),any())).thenReturn(List.of(behind,before,boundary));
        assertEquals(Map.of("id","e_test","type","minecraft:cow","distance",1.0),capture().get("entity"));
        when(f.level.getEntities(eq(f.body.owner()),any(AABB.class),any())).thenReturn(List.of(behind,boundary));
        assertNull(capture().get("entity"));
        verify(f.level,never()).getBlockState(argThat(p->p.getX()>=16));
    }
    @Test void unloadedEyeHasNoBlockOrEntityTarget() {
        when(f.level.hasChunkAt(any(BlockPos.class))).thenReturn(false);
        var atEye=cow(14);
        when(f.level.getEntities(eq(f.body.owner()),any(AABB.class),any())).thenReturn(List.of(atEye));
        var result=capture();assertNull(result.get("looking_at"));assertNull(result.get("entity"));assertNull(result.get("under_feet"));
        verify(f.level,never()).getBlockState(any());
    }
    @Test void loadedOutlineHitBeforeUnknownRetainsFaceAndDistance() {
        var grass=new BlockPos(15,65,0);
        when(f.level.getBlockState(grass)).thenReturn(Blocks.SHORT_GRASS.defaultBlockState());
        var target=(Map<?,?>)capture().get("looking_at");
        assertNotNull(target); assertEquals("minecraft:short_grass",target.get("block"));
        assertEquals("west",target.get("face"));assertTrue(((Number)target.get("distance")).doubleValue()<2);
        verify(f.level,never()).clip(any());
    }
    @Test void shapeNeighbourReadsCannotLoadUnknownCellsOrGuessAHit() {
        var pos=new BlockPos(15,65,0);
        var state=mock(net.minecraft.world.level.block.state.BlockState.class);
        when(state.getShape(any(),any(),any())).thenAnswer(i->{
            net.minecraft.world.level.BlockGetter view=i.getArgument(0);
            view.getBlockState(pos.east());
            return net.minecraft.world.phys.shapes.Shapes.block();
        });
        when(f.level.getBlockState(pos)).thenReturn(state);
        var behind=cow(15.5);var before=cow(14.5);
        when(f.level.getEntities(eq(f.body.owner()),any(AABB.class),any())).thenReturn(List.of(behind,before));
        var result=capture();assertNull(result.get("looking_at"));
        assertEquals(Map.of("id","e_test","type","minecraft:cow","distance",.5),result.get("entity"));
        verify(state).getShape(any(),eq(pos),any());
        verify(f.level,never()).getBlockState(pos.east());
    }
    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.CsvSource({"1,0,0", "-1,0,0", "0,0,1", "0,0,-1", "0,1,0", "0,-1,0", "1,1,1", "-1,-1,-1"})
    void firstUnknownCellBoundsEntitiesInEveryDirection(double x,double y,double z) {
        var look=new Vec3(x,y,z).normalize();var eye=new Vec3(14.5,65.5,.5);
        when(f.body.owner().getEyePosition()).thenReturn(eye);when(f.body.owner().getViewVector(1)).thenReturn(look);
        // Only the eye cell is known; exercise both signed grid boundaries and ties.
        var eyeCell=BlockPos.containing(eye);
        when(f.level.hasChunkAt(any(BlockPos.class))).thenAnswer(i->eyeCell.equals(i.getArgument(0)));
        doReturn(Blocks.AIR.defaultBlockState()).when(f.level).getBlockState(any());
        var beyond=mock(LivingEntity.class);
        when(beyond.getBoundingBox()).thenReturn(AABB.ofSize(eye.add(look.scale(2)),.2,.2,.2));
        when(f.level.getEntities(eq(f.body.owner()),any(AABB.class),any())).thenReturn(List.of(beyond));
        var result=capture();assertNull(result.get("looking_at"));assertNull(result.get("entity"));
        verify(f.level,never()).getBlockState(argThat(p->!eyeCell.equals(p)));
    }
    @Test void outOfBoundsCellStopsBeforeStateReadEvenIfChunkIsLoaded() {
        when(f.level.hasChunkAt(any(BlockPos.class))).thenReturn(true);
        when(f.level.isInWorldBounds(any())).thenAnswer(i->((BlockPos)i.getArgument(0)).getX()<16);
        var behind=cow(17);
        when(f.level.getEntities(eq(f.body.owner()),any(AABB.class),any())).thenReturn(List.of(behind));
        var result=capture();assertNull(result.get("looking_at"));assertNull(result.get("entity"));
        verify(f.level,never()).getBlockState(argThat(p->p.getX()>=16));
    }
    @Test void legacyColliderStopsAtUnknownWithoutCallingLoadingClip() {
        assertNull(FabricRuntime.lookingAt(f.body.owner()));
        verify(f.level,never()).clip(any());
        verify(f.level,never()).getBlockState(argThat(p->p.getX()>=16));
    }
    @Test void legacyColliderPreservesCollisionRatherThanOutlineShapes() {
        var grass=new BlockPos(14,65,0);var stone=new BlockPos(15,65,0);
        when(f.level.getBlockState(grass)).thenReturn(Blocks.SHORT_GRASS.defaultBlockState());
        when(f.level.getBlockState(stone)).thenReturn(Blocks.STONE.defaultBlockState());
        assertEquals("minecraft:short_grass",((Map<?,?>)capture().get("looking_at")).get("block"));
        assertEquals(Map.of("x",15,"y",65,"z",0,"block","minecraft:stone"),FabricRuntime.lookingAt(f.body.owner()));
        verify(f.level,never()).clip(any());
    }
    @Test void legacyColliderKeepsPlayerCollisionContext() {
        var pos=new BlockPos(15,65,0);
        var state=mock(net.minecraft.world.level.block.state.BlockState.class);
        when(state.getCollisionShape(any(),eq(pos),any())).thenAnswer(i->{
            var context=assertInstanceOf(net.minecraft.world.phys.shapes.EntityCollisionContext.class,i.getArgument(2));
            assertSame(f.body.owner(),context.getEntity());
            return net.minecraft.world.phys.shapes.Shapes.empty();
        });
        when(f.level.getBlockState(pos)).thenReturn(state);
        assertNull(FabricRuntime.lookingAt(f.body.owner()));
        verify(state).getCollisionShape(any(),any(),any());
    }
    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(strings={"block","fluid","entity"})
    void legacyColliderGuardsEveryShapeNeighbourRead(String kind) {
        var pos=new BlockPos(15,65,0);
        var state=mock(net.minecraft.world.level.block.state.BlockState.class);
        when(state.getCollisionShape(any(),eq(pos),any())).thenAnswer(i->{
            net.minecraft.world.level.BlockGetter view=i.getArgument(0);
            switch(kind) {
                case "block" -> view.getBlockState(pos.east());
                case "fluid" -> view.getFluidState(pos.east());
                case "entity" -> view.getBlockEntity(pos.east());
            }
            return net.minecraft.world.phys.shapes.Shapes.block();
        });
        when(f.level.getBlockState(pos)).thenReturn(state);
        assertNull(FabricRuntime.lookingAt(f.body.owner()));
        verify(state).getCollisionShape(any(),any(),any());
        verify(f.level,never()).getBlockState(pos.east());
        verify(f.level,never()).getFluidState(any());
        verify(f.level,never()).getBlockEntity(any());
    }
    void buildHeight() {
        when(f.level.getMinY()).thenReturn(-64);when(f.level.getHeight()).thenReturn(384);
        when(f.level.isOutsideBuildHeight(any(BlockPos.class))).thenAnswer(i->{
            int y=((BlockPos)i.getArgument(0)).getY();return y < -64 || y >= 320;
        });
        when(f.level.isInWorldBounds(any())).thenAnswer(i->{
            var p=(BlockPos)i.getArgument(0);return p.getX()<16 && p.getY()>=-64 && p.getY()<320;
        });
        // Neither known empty vertical cells nor unloaded horizontal cells need raw reads.
        doAnswer(i->{
            var p=(BlockPos)i.getArgument(0);
            assertTrue(p.getX()<16 && p.getY()>=-64 && p.getY()<320,"raw read outside loaded build volume "+p);
            return Blocks.AIR.defaultBlockState();
        }).when(f.level).getBlockState(any());
    }
    void verticalRay(double eyeY,double direction) {
        var p=f.body.owner();
        when(p.getEyePosition()).thenReturn(new Vec3(14.5,eyeY,.5));
        when(p.getViewVector(1)).thenReturn(new Vec3(0,direction,0));
        when(p.getBoundingBox()).thenReturn(new AABB(14.2,eyeY-1.5,.2,14.8,eyeY+.2,.8));
    }
    @Test void aboveCeilingDownwardRayHitsTopLayerForBothTargetModes() {
        buildHeight();verticalRay(321.5,-1);
        var top=new BlockPos(14,319,0);
        doReturn(Blocks.STONE.defaultBlockState()).when(f.level).getBlockState(top);
        var target=(Map<?,?>)capture().get("looking_at");
        assertNotNull(target);assertEquals(319,target.get("y"));assertEquals("up",target.get("face"));assertEquals(1.5,target.get("distance"));
        assertEquals(Map.of("x",14,"y",319,"z",0,"block","minecraft:stone"),FabricRuntime.lookingAt(f.body.owner()));
        verify(f.level,never()).getBlockState(argThat(p->p.getY()>=320));
        verify(f.level,never()).clip(any());
    }
    @Test void aboveCeilingDownwardRayFindsEntityBeforeTopLayerBlock() {
        buildHeight();verticalRay(321.5,-1);
        doReturn(Blocks.STONE.defaultBlockState()).when(f.level).getBlockState(new BlockPos(14,319,0));
        var cow=cow(14.4);
        when(cow.getBoundingBox()).thenReturn(new AABB(14.2,319.5,.2,14.8,321,.8));
        when(f.level.getEntities(eq(f.body.owner()),any(AABB.class),any())).thenReturn(List.of(cow));
        assertEquals(Map.of("id","e_test","type","minecraft:cow","distance",.5),capture().get("entity"));
        verify(f.level,never()).getBlockState(argThat(p->p.getY()>=320));
    }
    @Test void belowFloorUpwardRayHitsBottomLayer() {
        buildHeight();verticalRay(-65.5,1);
        doReturn(Blocks.STONE.defaultBlockState()).when(f.level).getBlockState(new BlockPos(14,-64,0));
        var target=(Map<?,?>)capture().get("looking_at");
        assertNotNull(target);assertEquals(-64,target.get("y"));assertEquals("down",target.get("face"));assertEquals(1.5,target.get("distance"));
        assertEquals("minecraft:stone",FabricRuntime.lookingAt(f.body.owner()).get("block"));
        verify(f.level,never()).getBlockState(argThat(p->p.getY() < -64));
    }
    @Test void aboveCeilingStillStopsAtUnloadedHorizontalColumn() {
        buildHeight();
        when(f.body.owner().getEyePosition()).thenReturn(new Vec3(14,321.5,.5));
        var behind=cow(17);when(behind.getBoundingBox()).thenReturn(new AABB(17,321,.2,17.5,322,.8));
        when(f.level.getEntities(eq(f.body.owner()),any(AABB.class),any())).thenReturn(List.of(behind));
        var result=capture();assertNull(result.get("looking_at"));assertNull(result.get("entity"));
        assertNull(FabricRuntime.lookingAt(f.body.owner()));
        verify(f.level,never()).getBlockState(argThat(p->p.getX()>=16 || p.getY()>=320));
    }
    @Test void topLayerShapeCanReadKnownEmptyAboveCeilingNeighbours() {
        buildHeight();verticalRay(321.5,-1);
        var pos=new BlockPos(14,319,0);
        var state=mock(net.minecraft.world.level.block.state.BlockState.class);
        when(state.getShape(any(),eq(pos),any())).thenAnswer(i->{
            net.minecraft.world.level.BlockGetter view=i.getArgument(0);
            assertTrue(view.getBlockState(pos.above()).isAir());
            assertTrue(view.getFluidState(pos.above()).isEmpty());
            assertNull(view.getBlockEntity(pos.above()));
            // Return empty to avoid an unrelated interaction-shape lookup on this mock.
            return net.minecraft.world.phys.shapes.Shapes.empty();
        });
        doReturn(state).when(f.level).getBlockState(pos);
        assertNull(capture().get("looking_at"));
        // Native traversal reuses a MutableBlockPos, so do not compare its final value.
        verify(state).getShape(any(),any(),any());
        verify(f.level,never()).getBlockState(pos.above());
        verify(f.level,never()).getBlockEntity(pos.above());
    }
    @Test void fullyLoadedRayRetainsSixBlockRange() {
        when(f.level.hasChunkAt(any(BlockPos.class))).thenReturn(true);
        doReturn(Blocks.AIR.defaultBlockState()).when(f.level).getBlockState(any());
        var stone=new BlockPos(19,65,0);when(f.level.getBlockState(stone)).thenReturn(Blocks.STONE.defaultBlockState());
        var target=(Map<?,?>)capture().get("looking_at");
        assertEquals("minecraft:stone",target.get("block"));assertEquals(5.0,target.get("distance"));assertEquals("west",target.get("face"));
    }
    @Test void lookingAtDetectsLavaSurfaceWithoutRawFluidLookup() {
        when(f.level.hasChunkAt(any(BlockPos.class))).thenReturn(true);
        doReturn(Blocks.AIR.defaultBlockState()).when(f.level).getBlockState(any());
        var lava=new BlockPos(17,65,0);when(f.level.getBlockState(lava)).thenReturn(Blocks.LAVA.defaultBlockState());
        var stoneBelow=new BlockPos(18,65,0);when(f.level.getBlockState(stoneBelow)).thenReturn(Blocks.STONE.defaultBlockState());
        var target=(Map<?,?>)capture().get("looking_at");
        assertEquals("minecraft:lava",target.get("block"));assertEquals(17,target.get("x"));
        verify(f.level,never()).getFluidState(any());
    }
}
