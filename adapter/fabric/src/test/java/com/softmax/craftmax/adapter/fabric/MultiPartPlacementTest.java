package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.softmax.craftmax.adapter.core.Action;
import java.util.*;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.world.level.block.BedBlock;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.DoorBlock;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.BedPart;
import net.minecraft.world.level.block.state.properties.DoubleBlockHalf;
import org.junit.jupiter.api.Test;

/** Door/bed atomicity on controlled native ports, not physical Fabric proof. */
class MultiPartPlacementTest extends FabricSandboxTest {
    BlockPos up() { return f.target.above(); }
    BlockPos head() { return f.target.relative(Direction.EAST); }
    BlockState door(DoubleBlockHalf h) { return Blocks.OAK_DOOR.defaultBlockState().setValue(DoorBlock.HALF, h); }
    BlockState bed(BedPart part) { return net.minecraft.core.registries.BuiltInRegistries.BLOCK.getValue(net.minecraft.resources.Identifier.parse("minecraft:red_bed")).defaultBlockState().setValue(BedBlock.PART, part).setValue(BedBlock.FACING, Direction.EAST); }
    Action area(Action a) { var m = new HashMap<>(a.args()); m.put("areaPrimitive", true); return new Action(a.id(), a.op(), a.body(), a.deadlineS(), m); }
    Action withState(Action a, String state) { var m = new HashMap<>(a.args()); m.put("state", state); return new Action(a.id(), a.op(), a.body(), a.deadlineS(), m); }
    Action placeWith(String block, String state) { return withState(place(block), state); }

    @Test void doorPlaceWritesBothHalvesAndReportsBothCells() {
        when(f.level.isInWorldBounds(any(BlockPos.class))).thenReturn(true);
        var r = body.commit(place("minecraft:oak_door"), null, () -> true);
        assertEquals("placed", r.code());
        verify(f.level).setBlock(eq(f.target), argThat(s -> s.getValue(DoorBlock.HALF) == DoubleBlockHalf.LOWER), eq(2 | 16));
        verify(f.level).setBlock(eq(up()), argThat(s -> s.getValue(DoorBlock.HALF) == DoubleBlockHalf.UPPER), eq(3));
        assertEquals(2, ((List<?>) r.evidence().get("changed")).size());
    }
    @Test void bedPlaceWritesFootAndHeadAlongFacing() {
        when(f.level.isInWorldBounds(any(BlockPos.class))).thenReturn(true);
        var r = body.commit(placeWith("minecraft:red_bed", "[facing=east]"), null, () -> true);
        assertEquals("placed", r.code(), r.note());
        verify(f.level).setBlock(eq(f.target), argThat(s -> s.getValue(BedBlock.PART) == BedPart.FOOT), anyInt());
        verify(f.level).setBlock(eq(head()), argThat(s -> s.getValue(BedBlock.PART) == BedPart.HEAD), eq(3));
        assertEquals(2, ((List<?>) r.evidence().get("changed")).size());
    }
    @Test void explicitUpperHalfAndAreaPrimitivesStaySingleCell() {
        when(f.level.isInWorldBounds(any(BlockPos.class))).thenReturn(true);
        assertNull(FabricMultiPart.placeCompanion(door(DoubleBlockHalf.UPPER), f.target));
        assertNull(FabricMultiPart.placeCompanion(bed(BedPart.HEAD), f.target));
        assertFalse(FabricMultiPart.standalone(area(place("minecraft:oak_door"))));
        var r = body.commit(area(place("minecraft:oak_door")), null, () -> true);
        assertEquals("placed", r.code());
        verify(f.level, times(1)).setBlock(any(), any(), anyInt());
        verify(f.level, never()).setBlock(eq(up()), any(), anyInt());
        assertEquals(1, ((List<?>) r.evidence().get("changed")).size());
        assertNull(body.check(area(place("minecraft:oak_door")), null));
    }
    @Test void companionOutsideClaimRefusesBeforeAnyWrite() {
        when(f.level.isInWorldBounds(any(BlockPos.class))).thenReturn(true);
        when(f.level.mayInteract(player, up())).thenReturn(false);
        assertEquals("not_in_claim", body.check(place("minecraft:oak_door"), null));
        when(f.level.mayInteract(player, up())).thenReturn(true);
        when(f.level.isInWorldBounds(up())).thenReturn(false);
        assertEquals("not_in_claim", body.check(place("minecraft:oak_door"), null));
        verify(f.level, never()).setBlock(any(), any(), anyInt());
    }
    @Test void occupiedCompanionRefusesAndSurvivalDoesNotReplace() throws Exception {
        when(f.level.isInWorldBounds(any(BlockPos.class))).thenReturn(true);
        when(f.level.getBlockState(up())).thenReturn(Blocks.BEDROCK.defaultBlockState());
        assertEquals("occupied", body.check(place("minecraft:oak_door"), null));
        verify(f.level, never()).setBlock(any(), any(), anyInt());
    }
    @Test void companionBreakProtectionVetoWritesNothing() {
        when(f.level.isInWorldBounds(any(BlockPos.class))).thenReturn(true);
        when(f.level.getBlockState(up())).thenReturn(Blocks.STONE.defaultBlockState());
        var veto = new java.util.concurrent.atomic.AtomicBoolean(true);
        net.fabricmc.fabric.api.event.player.PlayerBlockBreakEvents.BEFORE.register(
            (world, owner, pos, state, be) -> !(veto.get() && world == f.level && pos.equals(up())));
        try {
            assertEquals("protected", body.commit(place("minecraft:oak_door"), null, () -> true).note());
            verify(f.level, never()).setBlock(any(), any(), anyInt());
        } finally { veto.set(false); }
    }
    @Test void idempotentReplaceOnlyWhenBothHalvesAlreadyMatch() {
        when(f.level.isInWorldBounds(any(BlockPos.class))).thenReturn(true);
        when(f.level.getBlockState(f.target)).thenReturn(door(DoubleBlockHalf.LOWER));
        when(f.level.getBlockState(up())).thenReturn(Blocks.AIR.defaultBlockState());
        var r = body.commit(place("minecraft:oak_door"), door(DoubleBlockHalf.LOWER).toString(), () -> true);
        assertEquals("placed", r.code());
        verify(f.level).setBlock(eq(up()), any(), anyInt()); // missing upper half still completed
        assertEquals(1, ((List<?>) r.evidence().get("changed")).size());
    }
    @Test void digResolvesEitherHalfAndRemovesBoth() {
        when(f.level.isInWorldBounds(any(BlockPos.class))).thenReturn(true);
        when(f.level.getBlockState(f.target)).thenReturn(door(DoubleBlockHalf.LOWER));
        when(f.level.getBlockState(up())).thenReturn(door(DoubleBlockHalf.UPPER));
        var r = body.commit(dig(), null, () -> true);
        assertEquals("broken", r.code());
        verify(f.level).setBlock(eq(up()), eq(Blocks.AIR.defaultBlockState()), eq(2 | 16 | 32));
        verify(f.level).setBlock(eq(f.target), eq(Blocks.AIR.defaultBlockState()), eq(3));
        assertEquals(2, ((List<?>) r.evidence().get("changed")).size());

        // Digging the upper half resolves the lower one.
        when(f.level.getBlockState(f.target.below())).thenReturn(door(DoubleBlockHalf.LOWER));
        assertEquals(f.target.below(), FabricMultiPart.digCompanion(f.level, door(DoubleBlockHalf.UPPER), f.target));
    }
    @Test void bedDigResolvesPartnerOnlyWithMatchingFacing() {
        when(f.level.isInWorldBounds(any(BlockPos.class))).thenReturn(true);
        when(f.level.getBlockState(head())).thenReturn(bed(BedPart.HEAD));
        assertEquals(head(), FabricMultiPart.digCompanion(f.level, bed(BedPart.FOOT), f.target));
        when(f.level.getBlockState(f.target)).thenReturn(bed(BedPart.FOOT));
        assertEquals(f.target, FabricMultiPart.digCompanion(f.level, bed(BedPart.HEAD), head()));
        when(f.level.getBlockState(head())).thenReturn(bed(BedPart.HEAD).setValue(BedBlock.FACING, Direction.WEST));
        assertNull(FabricMultiPart.digCompanion(f.level, bed(BedPart.FOOT), f.target));
        when(f.level.getBlockState(head())).thenReturn(Blocks.STONE.defaultBlockState());
        assertNull(FabricMultiPart.digCompanion(f.level, bed(BedPart.FOOT), f.target));
    }
    @Test void areaPrimitiveDigNeverTouchesTheOtherHalf() {
        when(f.level.isInWorldBounds(any(BlockPos.class))).thenReturn(true);
        when(f.level.getBlockState(f.target)).thenReturn(door(DoubleBlockHalf.LOWER));
        when(f.level.getBlockState(up())).thenReturn(door(DoubleBlockHalf.UPPER));
        var r = body.commit(area(dig()), null, () -> true);
        assertEquals("broken", r.code());
        verify(f.level, times(1)).setBlock(any(), any(), anyInt());
        verify(f.level, never()).setBlock(eq(up()), any(), anyInt());
    }
}
