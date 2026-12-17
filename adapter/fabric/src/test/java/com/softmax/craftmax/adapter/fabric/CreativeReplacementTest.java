package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import net.minecraft.world.level.block.Blocks;
import org.junit.jupiter.api.Test;

/** Controlled native ports, not physical Fabric proof. */
class CreativeReplacementTest extends FabricSandboxTest {
    @Test void replacesConcreteWithoutCargoOrDrops() {
        var white=net.minecraft.core.registries.BuiltInRegistries.BLOCK.getValue(net.minecraft.resources.Identifier.parse("minecraft:white_concrete")).defaultBlockState();
        when(f.level.getBlockState(f.target)).thenReturn(white);
        assertNull(body.check(place("minecraft:light_blue_concrete"),null));
        assertEquals("placed",body.commit(place("minecraft:light_blue_concrete"),white.toString(),()->true).code());
        verify(f.level).setBlock(eq(f.target),argThat(s->FabricBody.blockId(s).equals("minecraft:light_blue_concrete")),anyInt());
        assertTrue(f.hand.get().isEmpty());
        verify(f.level,never()).addFreshEntity(any());
    }
    @Test void breakProtectionVetoPreventsReplacement() {
        when(f.level.getBlockState(f.target)).thenReturn(Blocks.STONE.defaultBlockState());
        var veto=new java.util.concurrent.atomic.AtomicBoolean(true);
        net.fabricmc.fabric.api.event.player.PlayerBlockBreakEvents.BEFORE.register(
            (world,owner,pos,state,blockEntity)-> !(veto.get() && world==f.level && pos.equals(f.target)));
        try {
            assertEquals("protected",body.commit(place("minecraft:light_blue_concrete"),null,()->true).note());
            verify(f.level,never()).setBlock(any(),any(),anyInt());
        } finally {veto.set(false);}
    }
    @Test void breakCallbackCancellationCannotReachUseCallback() {
        when(f.level.getBlockState(f.target)).thenReturn(Blocks.STONE.defaultBlockState());
        var enabled=new java.util.concurrent.atomic.AtomicBoolean(true);
        var active=new java.util.concurrent.atomic.AtomicBoolean(true);
        net.fabricmc.fabric.api.event.player.PlayerBlockBreakEvents.BEFORE.register((world,owner,pos,state,be)-> {
            if(enabled.get() && world==f.level && pos.equals(f.target)) active.set(false);
            return true;
        });
        try {
            assertEquals("interrupted",body.commit(place("minecraft:light_blue_concrete"),null,active::get).code());
            verify(body,never()).useAllowed(any(),any());
            verify(f.level,never()).setBlock(any(),any(),anyInt());
        } finally {enabled.set(false);}
    }
    @Test void refusesUnbreakableAndContainers() {
        for(var block:java.util.List.of(Blocks.BEDROCK,Blocks.BARRIER,Blocks.CHEST,Blocks.BARREL,Blocks.SHULKER_BOX)) {
            when(f.level.getBlockState(f.target)).thenReturn(block.defaultBlockState());
            assertEquals("occupied",body.check(place("minecraft:light_blue_concrete"),null));
        }
        verify(f.level,never()).setBlock(any(),any(),anyInt());
    }
    @Test void survivalStillRefusesOccupiedTarget() throws Exception {
        configure(false,true,true,null);
        f.hand.set(new net.minecraft.world.item.ItemStack(Blocks.DIRT,1));
        when(f.level.getBlockState(f.target)).thenReturn(Blocks.STONE.defaultBlockState());
        assertEquals("occupied",body.check(place("minecraft:dirt"),null));
    }
    @Test void replacementStillHonorsPlacementVetoAndNativeClaim() {
        when(f.level.getBlockState(f.target)).thenReturn(Blocks.STONE.defaultBlockState());
        doReturn(false).when(body).useAllowed(any(),any());
        assertEquals("interrupted",body.commit(place("minecraft:light_blue_concrete"),null,()->true).code());
        when(f.level.mayInteract(player,f.target)).thenReturn(false);
        assertEquals("not_in_claim",body.check(place("minecraft:light_blue_concrete"),null));
        verify(f.level,never()).setBlock(any(),any(),anyInt());
    }
    @Test void idempotentNonAirPlacementSucceedsAndAirCollapseDoesNot() {
        var water=Blocks.WATER.defaultBlockState();
        when(f.level.getBlockState(f.target)).thenReturn(water);
        var same=body.commit(place("minecraft:water"),water.toString(),()->true);
        assertEquals("done",same.status());
        assertEquals("placed",same.code());
        assertEquals(java.util.List.of(),same.evidence().get("changed"));
        verify(f.level,never()).setBlock(any(),any(),anyInt());

        when(f.level.getBlockState(f.target)).thenReturn(Blocks.AIR.defaultBlockState());
        when(f.level.getBlockState(f.target.below())).thenReturn(Blocks.AIR.defaultBlockState());
        when(f.level.setBlock(eq(f.target),eq(Blocks.AIR.defaultBlockState()),anyInt())).thenReturn(false);
        var collapsed=body.commit(place("minecraft:torch"),null,()->true);
        assertEquals("failed",collapsed.status());
        assertEquals("interrupted",collapsed.code());
        verify(f.level).setBlock(eq(f.target),eq(Blocks.AIR.defaultBlockState()),anyInt());
    }
}
