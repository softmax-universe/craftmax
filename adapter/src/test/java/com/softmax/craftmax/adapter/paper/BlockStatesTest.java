package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.Action;
import java.util.*;
import org.bukkit.*;
import org.bukkit.block.Block;
import org.bukkit.block.BlockFace;
import org.bukkit.block.data.BlockData;
import org.bukkit.block.data.Directional;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Fast port-wiring tests; real property vocabulary is exercised on Paper. */
class BlockStatesTest {
    private static Action place(Map<String,Object> extra) {
        Map<String,Object> args = new HashMap<>(Map.of("block", "minecraft:oak_stairs", "x", 1, "y", 64, "z", 2));
        args.putAll(extra);
        return new Action("state-test", "mc.place", "h_pip", 10, args);
    }
    @Test void delegatesStairsDoorTrapdoorAndBedPropertiesToBukkitAndMergesOnlyExplicitFields() {
        for (String state : List.of("oak_stairs[facing=north,half=top,shape=inner_left]",
                "oak_door[facing=west,half=upper,open=true]",
                "oak_trapdoor[facing=east,half=top,open=false]", "red_bed[facing=south,part=head]")) {
            String id = state.substring(0, state.indexOf('['));
            Material material = mock(Material.class);
            Directional defaults = mock(Directional.class);
            BlockData parsed = mock(BlockData.class), merged = mock(BlockData.class);
            when(material.getKey()).thenReturn(NamespacedKey.minecraft(id));
            when(material.createBlockData()).thenReturn(defaults);
            when(defaults.getFaces()).thenReturn(Set.of(BlockFace.EAST));
            when(parsed.getMaterial()).thenReturn(material);
            when(defaults.merge(parsed)).thenReturn(merged);
            try (var bukkit = mockStatic(Bukkit.class)) {
                bukkit.when(() -> Bukkit.createBlockData("minecraft:" + state)).thenReturn(parsed);
                assertSame(merged, BlockWorld.orientedData(material, place(Map.of("state", "minecraft:" + state, "face", "east"))));
                assertSame(merged, BlockWorld.orientedData(material, place(Map.of("state", state.substring(state.indexOf('[')), "face", "east"))));
                verify(defaults, times(2)).setFacing(BlockFace.EAST);
                verify(defaults, times(2)).merge(parsed);
            }
        }
    }
    @Test void plainIdsKeepLegacyFaceAndNeverInvokeStateParser() {
        Material material = mock(Material.class);
        Directional defaults = mock(Directional.class);
        when(material.createBlockData()).thenReturn(defaults);
        when(defaults.getFaces()).thenReturn(Set.of(BlockFace.NORTH));
        try (var bukkit = mockStatic(Bukkit.class)) {
            assertSame(defaults, BlockWorld.orientedData(material, place(Map.of("face", "north"))));
            verify(defaults).setFacing(BlockFace.NORTH);
            bukkit.verifyNoInteractions();
        }
    }
    @Test void parserRejectionAndMismatchedMaterialFailClosed() {
        Material material = mock(Material.class);
        when(material.createBlockData()).thenReturn(mock(BlockData.class));
        try (var bukkit = mockStatic(Bukkit.class)) {
            for (String state : List.of("minecraft:oak_stairs[facing=up]", "minecraft:oak_stairs[unknown=true]")) {
                bukkit.when(() -> Bukkit.createBlockData(state)).thenThrow(new IllegalArgumentException("native refusal"));
                assertThrows(IllegalArgumentException.class, () -> BlockWorld.orientedData(material, place(Map.of("state", state))));
            }
            BlockData foreign = mock(BlockData.class);
            when(foreign.getMaterial()).thenReturn(Material.STONE);
            bukkit.when(() -> Bukkit.createBlockData("minecraft:stone")).thenReturn(foreign);
            assertThrows(IllegalArgumentException.class, () -> BlockWorld.orientedData(material, place(Map.of("state", "minecraft:stone"))));
        }
    }
    @Test void malformedDuplicateAndNonStringStatesNeverReachNativeParser() {
        Material material = mock(Material.class);
        when(material.getKey()).thenReturn(NamespacedKey.minecraft("oak_stairs"));
        when(material.createBlockData()).thenReturn(mock(BlockData.class));
        try (var bukkit = mockStatic(Bukkit.class)) {
            for (Object state : List.of("", "[facing=north,facing=south]", "[half=top,]", "[half=]", "[half=top", 1, "x".repeat(513)))
                assertThrows(IllegalArgumentException.class, () -> BlockWorld.orientedData(material, place(Map.of("state", state))));
            Map<String,Object> nullState = new HashMap<>(); nullState.put("state", null);
            assertThrows(IllegalArgumentException.class, () -> BlockWorld.orientedData(material, place(nullState)));
            bukkit.verifyNoInteractions();
        }
    }
    @Test void queryUsesCanonicalStateWithoutChangingPlainIdsOrPeriodicStateShape() {
        Block block = mock(Block.class);
        BlockData data = mock(BlockData.class);
        when(block.getType()).thenReturn(Material.OAK_STAIRS);
        when(block.getBlockData()).thenReturn(data);
        when(data.getAsString(true)).thenReturn("minecraft:oak_stairs[facing=east,half=top,shape=straight,waterlogged=false]");
        assertEquals("minecraft:oak_stairs", BlockWorld.observation(block, true).get("block"));
        assertEquals(data.getAsString(true), BlockWorld.observation(block, true).get("state"));
        assertFalse(BlockWorld.observation(block, false).containsKey("state"));
        when(block.getType()).thenReturn(Material.STONE);
        when(data.getAsString(true)).thenReturn("minecraft:stone");
        assertFalse(BlockWorld.observation(block, true).containsKey("state"));
        when(block.getType()).thenReturn(Material.CAVE_AIR);
        assertEquals("minecraft:air", BlockWorld.observation(block, true).get("block"));
        assertFalse(BlockWorld.observation(block, true).containsKey("state"));
    }
}
