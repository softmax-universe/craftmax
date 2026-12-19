package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.softmax.craftmax.adapter.core.Action;
import java.util.*;
import net.minecraft.core.Direction;
import net.minecraft.world.level.block.*;
import net.minecraft.world.level.block.state.properties.BlockStateProperties;
import net.minecraft.world.level.block.state.properties.DoubleBlockHalf;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** Controlled native ports, not physical world proof. */
class SmartPlacementTest extends FabricSandboxTest {
    Action args(String block, Map<String,Object> extra) {
        var args = new HashMap<>(place(block).args()); args.remove("face"); args.putAll(extra);
        return new Action("smart", "mc.place", body.helper.id(), 10, args);
    }
    void airSupports() {
        for (Direction d : Direction.values()) when(f.level.getBlockState(f.target.relative(d))).thenReturn(Blocks.AIR.defaultBlockState());
    }
    @Test void ceilingLanternResolvesSupportAndWriteTogether() {
        airSupports(); when(f.level.getBlockState(f.target.above())).thenReturn(Blocks.STONE.defaultBlockState());
        var a = args("minecraft:lantern", Map.of());
        assertEquals(f.target.above(), body.support(a));
        assertNull(body.check(a, null));
        assertEquals("placed", body.commit(a, null, () -> true).code());
        verify(body).useAllowed(f.target.above(), Direction.DOWN);
        verify(f.level).setBlock(eq(f.target), eq(Blocks.LANTERN.defaultBlockState().setValue(LanternBlock.HANGING, true)), anyInt());
    }
    @ParameterizedTest @ValueSource(strings={"torch", "soul_torch", "redstone_torch", "oak_sign", "spruce_sign"})
    void wallDefaultsShareSupportAndFinalState(String block) {
        airSupports(); when(f.level.getBlockState(f.target.north())).thenReturn(Blocks.STONE.defaultBlockState());
        var a = args("minecraft:"+block, Map.of());
        var resolved = body.placement(a);
        assertEquals(Direction.NORTH, resolved.support());
        assertEquals(Direction.SOUTH, resolved.state().getValue(BlockStateProperties.HORIZONTAL_FACING));
        assertTrue(FabricBody.blockId(resolved.state()).contains("wall_"));
        assertNull(body.check(a, null));
        assertEquals("placed", body.commit(a, null, () -> true).code());
        verify(f.level).setBlock(eq(f.target), eq(resolved.state()), anyInt());
    }
    @Test void floorWinsAndExplicitAndAreaArgumentsOptOut() {
        airSupports(); when(f.level.getBlockState(f.target.below())).thenReturn(Blocks.STONE.defaultBlockState());
        when(f.level.getBlockState(f.target.north())).thenReturn(Blocks.STONE.defaultBlockState());
        var a = args("minecraft:torch", Map.of());
        assertEquals(Blocks.TORCH.defaultBlockState(), body.placement(a).state());
        for (var extra : List.of(Map.<String,Object>of("face", "top"), Map.<String,Object>of("state", "[hanging=false]"), Map.<String,Object>of("areaPrimitive", true))) {
            assertNull(body.placement(args("minecraft:lantern", extra)).support());
        }
    }
    @Test void noSupportDoesNotInventAnAttachmentAndCallbackChangesAbort() {
        airSupports();
        var a = args("minecraft:lantern", Map.of());
        assertFalse(body.placement(a).state().getValue(LanternBlock.HANGING));
        when(f.level.getBlockState(f.target.above())).thenReturn(Blocks.STONE.defaultBlockState());
        doAnswer(inv -> { when(f.level.getBlockState(f.target.above())).thenReturn(Blocks.AIR.defaultBlockState()); return true; })
            .when(body).useAllowed(any(), any());
        assertEquals("interrupted", body.commit(a, null, () -> true).code());
        verify(f.level, never()).setBlock(any(), any(), anyInt());
    }
    @Test void semanticOrientationAndNonFacingPropertiesReachWrite() {
        var a = args("minecraft:oak_stairs", Map.of("orient", Map.of("ascend", "east"), "state", "[half=top]"));
        assertNull(body.check(a, null));
        assertEquals("placed", body.commit(a, null, () -> true).code());
        verify(f.level).setBlock(eq(f.target), argThat(s -> s.getValue(StairBlock.FACING) == Direction.EAST
            && s.getValue(StairBlock.HALF) == net.minecraft.world.level.block.state.properties.Half.TOP), anyInt());
        var toward = args("minecraft:oak_trapdoor", Map.of("orient", Map.of("face_toward", Map.of("x", -2, "y", 100, "z", 0))));
        assertEquals(Direction.WEST, body.placement(toward).state().getValue(BlockStateProperties.HORIZONTAL_FACING));
        var away = args("minecraft:oak_trapdoor", Map.of("orient", Map.of("face_away_from", Map.of("x", -2, "y", 100, "z", 0))));
        assertEquals(Direction.EAST, body.placement(away).state().getValue(BlockStateProperties.HORIZONTAL_FACING));
    }
    @Test void invalidOrientRejectsAtAdmissionWithoutEffects() {
        for (var extra : List.of(
            Map.<String,Object>of("orient", Map.of("ascend", "up")),
            Map.<String,Object>of("orient", Map.of("face_toward", Map.of("x", 1, "y", 100, "z", 0))),
            Map.<String,Object>of("orient", Map.of("ascend", "east"), "state", "[facing=west]"),
            Map.<String,Object>of("orient", Map.of("face_toward", Map.of("x", 1.5, "y", 64, "z", 0))),
            Map.<String,Object>of("orient", Map.of("ascend", "east", "extra", true)))) {
            var a = args("minecraft:oak_stairs", extra);
            assertEquals("bad_args", body.check(a, null));
            var results = new ArrayList<com.softmax.craftmax.adapter.core.Result>();
            body.submit(a, results::add); assertEquals("bad_args", results.getFirst().code());
        }
        assertEquals("bad_args", body.check(args("minecraft:stone", Map.of("orient", Map.of("ascend", "east"))), null));
        assertEquals("bad_args", body.check(args("minecraft:stone", Map.of("orient", Map.of("face_toward", Map.of("x", 5, "y", 64, "z", 0)))), null));
        verify(body, never()).useAllowed(any(), any());
        verify(f.level, never()).setBlock(any(), any(), anyInt());
    }
    @ParameterizedTest @ValueSource(strings={"tall_grass", "sunflower", "rose_bush", "lilac", "peony", "large_fern"})
    void doublePlantsPlaceAndDigBothHalves(String block) {
        when(f.level.isInWorldBounds(any())).thenReturn(true);
        var a = args("minecraft:"+block, Map.of());
        var lower = FabricBody.requested(a).defaultBlockState();
        var upper = lower.setValue(DoublePlantBlock.HALF, DoubleBlockHalf.UPPER);
        assertEquals("placed", body.commit(a, null, () -> true).code());
        verify(f.level).setBlock(f.target, lower, 2 | 16);
        verify(f.level).setBlock(f.target.above(), upper, 3);
        clearInvocations(f.level);
        when(f.level.getBlockState(f.target)).thenReturn(lower);
        when(f.level.getBlockState(f.target.above())).thenReturn(upper);
        assertEquals(f.target, FabricMultiPart.digCompanion(f.level, upper, f.target.above()));
        assertEquals("broken", body.commit(dig(), null, () -> true).code());
        verify(f.level).setBlock(f.target.above(), Blocks.AIR.defaultBlockState(), 2 | 16 | 32);
        verify(f.level).setBlock(f.target, Blocks.AIR.defaultBlockState(), 3);
    }
    @Test void doublePlantSecondWriteFailureRollsBackFirstAndClaimDenialWritesNothing() {
        when(f.level.isInWorldBounds(any())).thenReturn(true);
        var a = args("minecraft:sunflower", Map.of());
        when(f.level.mayInteract(player, f.target.above())).thenReturn(false);
        assertEquals("not_in_claim", body.check(a, null));
        verify(f.level, never()).setBlock(any(), any(), anyInt());
        when(f.level.mayInteract(player, f.target.above())).thenReturn(true);
        when(f.level.setBlock(eq(f.target.above()), any(), anyInt())).thenReturn(false);
        assertEquals("interrupted", body.commit(a, null, () -> true).code());
        verify(f.level).setBlock(f.target, Blocks.AIR.defaultBlockState(), 3);
    }
}
