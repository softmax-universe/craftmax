package com.softmax.craftmax.adapter.paper;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.softmax.craftmax.adapter.core.*;
import java.util.*;
import org.bukkit.*;
import org.bukkit.block.Block;
import org.bukkit.event.block.BlockPlaceEvent;
import org.bukkit.persistence.*;
import org.junit.jupiter.api.Test;

class ServerEvidenceTest {
    final List<Map<String,Object>> rows = new ArrayList<>();
    final AdapterPlugin plugin = mock(AdapterPlugin.class);
    final World world = mock(World.class);
    final Chunk chunk = mock(Chunk.class);
    final PersistentDataContainer pdc = mock(PersistentDataContainer.class);
    final Map<NamespacedKey,String> stored = new HashMap<>();
    final AuditEvents.Binding a = new AuditEvents.Binding("h_a", "conn-1", "rev-1");
    ServerEvidenceTest() {
        when(plugin.namespace()).thenReturn("craftmax");
        when(world.getUID()).thenReturn(UUID.randomUUID());
        when(chunk.getPersistentDataContainer()).thenReturn(pdc);
        when(pdc.get(any(NamespacedKey.class), eq(PersistentDataType.STRING))).thenAnswer(i -> stored.get(i.getArgument(0)));
        doAnswer(i -> { stored.put(i.getArgument(0), i.getArgument(2)); return null; })
            .when(pdc).set(any(NamespacedKey.class), eq(PersistentDataType.STRING), anyString());
    }
    Block block(Material material) {
        Block b = mock(Block.class); when(b.getWorld()).thenReturn(world); when(b.getChunk()).thenReturn(chunk);
        when(b.getType()).thenReturn(material); when(b.getX()).thenReturn(1); when(b.getY()).thenReturn(64);
        return b;
    }
    ServerEvidence evidence() { return new ServerEvidence(plugin, new AuditEvents(rows::add)); }
    @Test void giveAndLooseSecondPlayerItemsCannotBecomeNaturalStone() {
        ServerEvidence e = evidence();
        e.pickup(a, "minecraft:cobblestone", 11);
        assertEquals("unknown", rows.getFirst().get("source"));
        assertEquals("h_a", rows.getFirst().get("actor"));
        e.mined(a, block(Material.AIR), Material.STONE, 2);
        assertEquals("natural_stone", rows.getLast().get("source"));
        assertEquals(2, rows.getLast().get("count"));
    }
    @Test void placedStoneIsNotNaturalEvenAfterEvidenceObjectRestart() {
        Block b = block(Material.STONE); ServerEvidence e = evidence(); e.place(a, b);
        evidence().mined(a, b, Material.STONE, 11);
        assertEquals("unknown", rows.getLast().get("source"));
    }
    @Test void onlySameBindingOwnTableSurvivesUntilCraft() {
        ServerEvidence e = evidence(); Block table = block(Material.CRAFTING_TABLE);
        e.craft(a, table, "minecraft:furnace", 1); assertEquals(false, rows.getLast().get("ownTable"));
        e.place(a, table); e.craft(a, table, "minecraft:furnace", 1);
        assertEquals(true, rows.getLast().get("ownTable"));
        var revision2 = new AuditEvents.Binding("h_a", "conn-1", "rev-2");
        e.craft(revision2, table, "minecraft:furnace", 1);
        assertEquals(false, rows.getLast().get("ownTable")); assertEquals("rev-2", rows.getLast().get("policyRevision"));
        BlockPlaceEvent foreign = mock(BlockPlaceEvent.class); when(foreign.getBlock()).thenReturn(table);
        e.placed(foreign); e.craft(a, table, "minecraft:furnace", 1);
        assertEquals(false, rows.getLast().get("ownTable"));
    }
    @Test void pistonExtensionAndRetractionRetireStoneAndTableCredit() {
        for (var direction : List.of(org.bukkit.block.BlockFace.EAST, org.bukkit.block.BlockFace.WEST)) {
            ServerEvidence e = evidence();
            Block source = block(Material.STONE), destination = block(Material.STONE);
            when(destination.getX()).thenReturn(2);
            when(source.getRelative(direction)).thenReturn(destination);
            Block piston = block(Material.PISTON);
            var data = mock(org.bukkit.block.data.Directional.class);
            when(piston.getBlockData()).thenReturn(data);
            when(data.getFacing()).thenReturn(org.bukkit.block.BlockFace.EAST);
            e.place(a, source);
            if (direction == org.bukkit.block.BlockFace.EAST) {
                var event = mock(org.bukkit.event.block.BlockPistonExtendEvent.class);
                when(event.getBlocks()).thenReturn(List.of(source)); when(event.getBlock()).thenReturn(piston);
                e.extended(event);
            } else {
                var event = mock(org.bukkit.event.block.BlockPistonRetractEvent.class);
                when(event.getBlocks()).thenReturn(List.of(source)); when(event.getBlock()).thenReturn(piston);
                e.retracted(event);
            }
            e.mined(a, destination, Material.STONE, 1);
            assertEquals("unknown", rows.getLast().get("source"));
            when(source.getType()).thenReturn(Material.CRAFTING_TABLE);
            when(destination.getType()).thenReturn(Material.CRAFTING_TABLE);
            e.place(a, source); e.place(a, destination);
            when(data.getFacing()).thenReturn(direction);
            var event = mock(org.bukkit.event.block.BlockPistonExtendEvent.class);
            when(event.getBlocks()).thenReturn(List.of(source)); when(event.getBlock()).thenReturn(piston);
            e.extended(event);
            e.craft(a, source, "minecraft:furnace", 1);
            assertEquals(false, rows.getLast().get("ownTable"));
            e.craft(a, destination, "minecraft:furnace", 1);
            assertEquals(false, rows.getLast().get("ownTable"));
        }
    }
    @Test void legacyHelloProducesNoGradeableEvents() {
        evidence().pickup(null, "minecraft:cobblestone", 11); assertTrue(rows.isEmpty());
        assertThrows(IllegalArgumentException.class, () -> new AuditEvents.Binding("h_a", "conn", ""));
    }
}
