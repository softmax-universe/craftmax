package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import java.lang.reflect.Modifier;
import java.util.*;
import net.minecraft.world.item.context.BlockPlaceContext;
import net.minecraft.world.level.block.state.BlockState;
import org.junit.jupiter.api.Test;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

class PlayerEditBufferTest {
    static final UUID A = new UUID(0, 1), B = new UUID(0, 2);
    static final String W = "minecraft:overworld";

    @Test void flushesAtMostOncePerSecond() {
        var b = new PlayerEditBuffer();
        b.record(A, W, 0, 64, 0, "minecraft:air", "minecraft:stone");
        assertEquals(1, b.drain(10_000).size());
        b.record(A, W, 1, 64, 0, "minecraft:air", "minecraft:stone");
        assertTrue(b.drain(10_999).isEmpty(), "second flush inside 1s");
        assertEquals(1, b.drain(11_000).size());
        assertTrue(b.drain(20_000).isEmpty(), "nothing buffered");
    }

    @Test void neverMoreThan64DeltasPerBatchElseBox() {
        var b = new PlayerEditBuffer();
        for (int i = 0; i < 64; i++) b.record(A, W, i, 64, 0, "minecraft:air", "minecraft:stone");
        var exact = b.drain(0).getFirst();
        assertEquals(64, exact.deltas().size());
        assertNull(exact.box());
        for (int i = 0; i < 65; i++) b.record(A, W, i, 70, 5, "minecraft:air", "minecraft:stone");
        var over = b.drain(5_000).getFirst();
        assertTrue(over.deltas().isEmpty());
        assertEquals(new PlayerEditBuffer.Box(0, 70, 5, 64, 70, 5), over.box());
        assertEquals(65, over.count());
    }

    @Test void perPlayerAndCoalescesRepeatedCell() {
        var b = new PlayerEditBuffer();
        b.record(A, W, 0, 64, 0, "minecraft:air", "minecraft:stone");
        b.record(A, W, 0, 64, 0, "minecraft:stone", "minecraft:dirt");
        b.record(B, W, 9, 64, 9, "minecraft:dirt", "minecraft:air");
        var out = b.drain(0);
        assertEquals(2, out.size());
        assertEquals(List.of(new PlayerEditBuffer.Delta(0, 64, 0, "minecraft:air", "minecraft:dirt")), out.get(0).deltas());
        assertEquals(B, out.get(1).player());
    }

    @Test void placeThenBreakCancelsOut() {
        var b = new PlayerEditBuffer();
        b.record(A, W, 0, 64, 0, "minecraft:air", "minecraft:stone");
        b.record(A, W, 0, 64, 0, "minecraft:stone", "minecraft:air");
        assertTrue(b.drain(0).isEmpty());
    }

    @Test void nativeStateOnlyPlacementIsCapturedAndCanCancel() {
        net.minecraft.SharedConstants.tryDetectVersion();
        net.minecraft.server.Bootstrap.bootStrap();
        var bottom = net.minecraft.world.level.block.Blocks.STONE_SLAB.defaultBlockState()
            .setValue(net.minecraft.world.level.block.SlabBlock.TYPE, net.minecraft.world.level.block.state.properties.SlabType.BOTTOM);
        var doubled = bottom.setValue(net.minecraft.world.level.block.SlabBlock.TYPE,
            net.minecraft.world.level.block.state.properties.SlabType.DOUBLE);
        assertEquals(FabricBody.blockId(bottom), FabricBody.blockId(doubled));
        var b = new PlayerEditBuffer();
        b.record(A, W, 0, 64, 0, bottom, doubled);
        var delta = b.drain(0).getFirst().deltas().getFirst();
        assertEquals(bottom.toString(), delta.from());
        assertEquals(doubled.toString(), delta.to());
        assertNotEquals(delta.from(), delta.to());
        b.record(A, W, 0, 64, 0, bottom, doubled);
        b.record(A, W, 0, 64, 0, doubled, bottom);
        assertTrue(b.drain(1000).isEmpty(), "only a true state round-trip cancels");
    }

    @Test void blockItemHookMatchesNativePlaceBlock() throws Exception {
        var nativeMethod = net.minecraft.world.item.BlockItem.class.getDeclaredMethod("placeBlock", BlockPlaceContext.class, BlockState.class);
        var mixin = Class.forName("com.softmax.craftmax.adapter.fabric.mixin.BlockItemMixin");
        var hook = mixin.getDeclaredMethod("craftmaxAfter", BlockPlaceContext.class, BlockState.class, CallbackInfoReturnable.class);
        assertEquals(Modifier.isStatic(nativeMethod.getModifiers()), Modifier.isStatic(hook.getModifiers()));
        assertEquals(boolean.class, nativeMethod.getReturnType());
    }
}
