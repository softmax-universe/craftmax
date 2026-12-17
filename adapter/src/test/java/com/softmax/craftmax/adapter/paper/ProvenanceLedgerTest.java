package com.softmax.craftmax.adapter.paper;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import org.bukkit.Bukkit;
import org.bukkit.Chunk;
import org.bukkit.NamespacedKey;
import org.bukkit.World;
import org.bukkit.block.Block;
import org.bukkit.entity.Player;
import org.bukkit.event.block.BlockBreakEvent;
import org.bukkit.event.block.BlockPlaceEvent;
import org.bukkit.event.world.ChunkUnloadEvent;
import org.bukkit.persistence.PersistentDataContainer;
import org.bukkit.persistence.PersistentDataType;
import org.bukkit.plugin.Plugin;
import org.bukkit.plugin.PluginManager;
import org.junit.jupiter.api.Test;

/** Exercises the actual Paper PDC binding, not just a core Store implementation. */
class ProvenanceLedgerTest {
    @Test void humanAndHelperRecordsSurviveUnloadAndNewBinding() {
        Plugin plugin = mock(Plugin.class); when(plugin.namespace()).thenReturn("craftmaxadapter");
        World world = mock(World.class); UUID worldId = UUID.randomUUID();
        when(world.getUID()).thenReturn(worldId);
        Chunk chunk = mock(Chunk.class); when(chunk.getWorld()).thenReturn(world);
        when(world.getChunkAt(0, 0)).thenReturn(chunk);
        when(world.isChunkLoaded(0, 0)).thenReturn(true);
        PersistentDataContainer pdc = mock(PersistentDataContainer.class);
        when(chunk.getPersistentDataContainer()).thenReturn(pdc);
        Map<NamespacedKey, String> persisted = new HashMap<>();
        when(pdc.get(any(NamespacedKey.class), eq(PersistentDataType.STRING)))
            .thenAnswer(i -> persisted.get(i.getArgument(0)));
        doAnswer(i -> { persisted.put(i.getArgument(0), i.getArgument(2)); return null; })
            .when(pdc).set(any(NamespacedKey.class), eq(PersistentDataType.STRING), anyString());
        doAnswer(i -> { persisted.remove(i.getArgument(0)); return null; }).when(pdc).remove(any(NamespacedKey.class));
        Block block = mock(Block.class); when(block.getWorld()).thenReturn(world);
        when(block.getX()).thenReturn(1); when(block.getY()).thenReturn(64); when(block.getZ()).thenReturn(2);
        Player player = mock(Player.class); when(player.getUniqueId()).thenReturn(UUID.randomUUID());
        BlockPlaceEvent place = mock(BlockPlaceEvent.class);
        when(place.getPlayer()).thenReturn(player); when(place.getBlockPlaced()).thenReturn(block);
        when(place.canBuild()).thenReturn(true);
        BlockBreakEvent broken = new BlockBreakEvent(block, player);
        try (var bukkit = mockStatic(Bukkit.class)) {
            bukkit.when(() -> Bukkit.getWorld(worldId)).thenReturn(world);
            ProvenanceLedger ledger = new ProvenanceLedger(plugin, id -> "p_human");
            ledger.onPlace(place);
            assertEquals("human:p_human", ledger.by(block));
            assertFalse(persisted.isEmpty());
            ledger.onUnload(new ChunkUnloadEvent(chunk));
            assertEquals("human:p_human", ledger.by(block));
            ledger = new ProvenanceLedger(plugin, id -> "p_human");
            assertEquals("human:p_human", ledger.by(block), "new plugin binding reads chunk PDC");
            ledger.onBreak(broken);
            assertNull(ledger.by(block)); assertTrue(persisted.isEmpty());
            ledger.placedByHelper(block, "h_body", "p_owner");
            when(place.canBuild()).thenReturn(false);
            ledger.onPlace(place);
            assertEquals("helper:h_body/p_owner", ledger.by(block), "refused placement retains old attribution");
            when(place.canBuild()).thenReturn(true);
            assertEquals("helper:h_body/p_owner", new ProvenanceLedger(plugin, id -> "p_human").by(block));

            // Synthetic owner events do not erase/reclassify a helper's real record.
            PluginManager manager = mock(PluginManager.class);
            bukkit.when(Bukkit::getPluginManager).thenReturn(manager);
            ProvenanceLedger binding = ledger;
            doAnswer(i -> { binding.onPlace(place); return null; }).when(manager).callEvent(place);
            binding.fire(place);
            assertEquals("helper:h_body/p_owner", binding.by(block));
            doAnswer(i -> { binding.onBreak(broken); return null; }).when(manager).callEvent(broken);
            binding.fire(broken);
            assertEquals("helper:h_body/p_owner", binding.by(block));
            binding.cleared(block);
            assertNull(new ProvenanceLedger(plugin, id -> "p_human").by(block));
        }
    }
}
