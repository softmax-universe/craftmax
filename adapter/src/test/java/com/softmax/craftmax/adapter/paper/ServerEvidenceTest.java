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
    @Test void legacyHelloProducesNoGradeableEvents() {
        evidence().pickup(null, "minecraft:cobblestone", 11); assertTrue(rows.isEmpty());
        assertThrows(IllegalArgumentException.class, () -> new AuditEvents.Binding("h_a", "conn", ""));
    }
}
