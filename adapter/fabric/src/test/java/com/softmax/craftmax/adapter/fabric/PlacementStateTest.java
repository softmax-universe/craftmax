package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.softmax.craftmax.adapter.core.Action;
import java.util.*;
import net.minecraft.world.level.block.Blocks;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

/** Native registry properties and controlled host effects; not physical conformance. */
class PlacementStateTest extends FabricSandboxTest {
    Action oriented(String id,String state) {
        var args=new HashMap<>(place(id).args());args.put("state",state);
        return new Action("oriented","mc.place",body.helper.id(),10,args);
    }
    @ParameterizedTest @CsvSource(delimiter=';',value={
        "minecraft:oak_stairs;[facing=north,half=top,shape=inner_left,waterlogged=true]",
        "minecraft:oak_door;[facing=east,half=upper,hinge=right,open=true]",
        "minecraft:oak_slab;[type=top,waterlogged=true]",
        "minecraft:oak_log;[axis=x]",
        "minecraft:oak_trapdoor;[facing=south,half=top,open=true]",
        "minecraft:wall_torch;[facing=west]",
        "minecraft:oak_wall_sign;[facing=north,waterlogged=false]",
        "minecraft:oak_sign;[rotation=7]"
    })
    void validPropertiesReachNativeWrite(String id,String state) {
        var a=oriented(id,state);
        assertNull(body.check(a,null));
        assertEquals("placed",body.commit(a,null,()->true).code());
        var expected=FabricPlacementState.apply(FabricBody.requested(a).defaultBlockState(),state);
        verify(f.level).setBlock(eq(f.target),eq(expected),anyInt());
        assertTrue(f.hand.get().isEmpty());
    }
    @Test void fullIdMustMatchAndMatchesSuffix() {
        var base=Blocks.OAK_STAIRS.defaultBlockState();
        assertEquals(FabricPlacementState.apply(base,"[facing=north]"),
            FabricPlacementState.apply(base,"minecraft:oak_stairs[facing=north]"));
        assertSame(base,FabricPlacementState.apply(base,null));
    }
    @ParameterizedTest @ValueSource(strings={"", "minecraft:oak_stairs", "[facing=up]", "[missing=north]",
        "minecraft:stone[facing=north]", "[facing=north,facing=south]", "[]", "[facing=north,]",
        "[facing=north]{}", "[facing=north] trailing", "[facing=north=west]", "[facing=North]"})
    void invalidStateRejectsBeforeCallbacksOrEffects(String state) {
        var a=oriented("minecraft:oak_stairs",state);
        assertEquals("bad_args",body.check(a,null));
        assertEquals("interrupted",body.commit(a,null,()->true).code());
        verify(body,never()).useAllowed(any(),any());
        verify(f.level,never()).setBlock(any(),any(),anyInt());
    }
    @Test void creativeClearsAndReplacesBlockEntitiesButRetainsProtections() throws Exception {
        for(String id:List.of("chest","oak_sign","red_bed","white_banner","furnace")) {
            var block=net.minecraft.core.registries.BuiltInRegistries.BLOCK.getValue(net.minecraft.resources.Identifier.parse("minecraft:"+id));
            assertFalse(block.defaultBlockState().isAir(),id);
            when(f.level.getBlockState(f.target)).thenReturn(block.defaultBlockState());
            assertNull(body.check(dig(),null));
            assertEquals("broken",body.commit(dig(),null,()->true).code());
            assertNull(body.check(place("minecraft:dirt"),null));
            assertEquals("placed",body.commit(place("minecraft:dirt"),null,()->true).code());
        }
        clearInvocations(f.level);
        configure(true,false,false,(o,w,p)->false);
        when(f.level.getBlockState(f.target)).thenReturn(Blocks.CHEST.defaultBlockState());
        assertEquals("not_in_claim",body.check(dig(),null));
        assertEquals("not_in_claim",body.check(place("minecraft:dirt"),null));
        verify(f.level,never()).setBlock(any(),any(),anyInt());
    }
    @Test void survivalStillCannotClearBlockEntities() throws Exception {
        configure(false,false,false,null);
        when(f.level.getBlockState(f.target)).thenReturn(Blocks.CHEST.defaultBlockState());
        assertEquals("unbreakable",body.check(dig(),null));
    }
    @Test void nativeBreakVetoStillProtectsBlockEntities() {
        when(f.level.getBlockState(f.target)).thenReturn(Blocks.CHEST.defaultBlockState());
        var enabled=new java.util.concurrent.atomic.AtomicBoolean(true);
        net.fabricmc.fabric.api.event.player.PlayerBlockBreakEvents.BEFORE.register((world,owner,pos,state,be)->
            !(enabled.get() && world==f.level && pos.equals(f.target)));
        try {
            assertEquals("protected",body.commit(dig(),null,()->true).note());
            assertEquals("protected",body.commit(place("minecraft:dirt"),null,()->true).note());
            verify(f.level,never()).setBlock(any(),any(),anyInt());
        } finally {enabled.set(false);}
    }
    @Test void fabricClearAirRespectsClaimsLoadedChunksAndOwnerPolicy() throws Exception {
        var clear = new Action("c", "mc.clear_area", body.helper.id(), 10, place("minecraft:air").args());
        when(f.level.getBlockState(f.target)).thenReturn(Blocks.AIR.defaultBlockState());
        assertTrue(body.clearAir(clear));
        when(f.level.getBlockState(f.target)).thenReturn(Blocks.CAVE_AIR.defaultBlockState());
        assertTrue(body.clearAir(clear));
        when(f.level.getBlockState(f.target)).thenReturn(Blocks.STONE.defaultBlockState());
        assertFalse(body.clearAir(clear));
        when(f.level.getBlockState(f.target)).thenReturn(Blocks.AIR.defaultBlockState());
        when(f.level.hasChunkAt(f.target)).thenReturn(false);
        assertFalse(body.clearAir(clear));
        when(f.level.hasChunkAt(f.target)).thenReturn(true);
        configure(true, false, false, (o, w, p) -> false);
        assertFalse(body.clearAir(clear));
        configure(true, false, true, null);
        when(f.runtime.server.getPlayerList().getPlayer(body.helper.owner())).thenReturn(null);
        body.away.left(true);
        assertFalse(body.clearAir(clear));
    }
}
