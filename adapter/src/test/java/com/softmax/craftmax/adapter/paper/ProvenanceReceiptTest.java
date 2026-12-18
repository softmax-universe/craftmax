package com.softmax.craftmax.adapter.paper;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.softmax.craftmax.adapter.core.Action;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import org.bukkit.*;
import org.bukkit.block.*;
import org.bukkit.block.data.BlockData;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.entity.*;
import org.bukkit.event.Event;
import org.bukkit.event.block.BlockBreakEvent;
import org.bukkit.inventory.*;
import org.junit.jupiter.api.Test;

class ProvenanceReceiptTest {
    private static final Action DIG = new Action("a", "mc.dig", "h_body", 10, Map.of("x",0,"y",64,"z",0));
    private final World world = mock(World.class);
    private final Mob mob = mock(Mob.class);
    private final Player owner = mock(Player.class);
    private final Block block = mock(Block.class);
    private final HelperInventory inventory = mock(HelperInventory.class);
    private final ProvenanceLedger ledger = mock(ProvenanceLedger.class);
    private final AtomicReference<String> by = new AtomicReference<>("human:p_owner");
    private final BlockWorld port;

    ProvenanceReceiptTest() {
        UUID uuid = UUID.randomUUID(); when(owner.getUniqueId()).thenReturn(uuid);
        when(mob.getWorld()).thenReturn(world); when(mob.isValid()).thenReturn(true);
        when(mob.getLocation()).thenAnswer(c -> new Location(world,.5,64.5,.5));
        when(mob.getEyeLocation()).thenAnswer(c -> new Location(world,.5,64.5,.5));
        when(world.getMinHeight()).thenReturn(-64); when(world.getMaxHeight()).thenReturn(320); when(world.isChunkLoaded(anyInt(),anyInt())).thenReturn(true);
        when(world.getBlockAt(0,64,0)).thenReturn(block); when(world.getPlayers()).thenReturn(List.of());
        when(block.getLocation()).thenAnswer(c -> new Location(world,0,64,0));
        when(block.getY()).thenReturn(64);
        // Mock only platform registry-dependent Material details; no live Paper claimed here.
        Material stone = mock(Material.class); when(stone.getKey()).thenReturn(NamespacedKey.minecraft("stone"));
        when(block.getType()).thenReturn(stone);
        BlockState old = mock(BlockState.class); when(old.getType()).thenReturn(stone); when(block.getState()).thenReturn(old);
        BlockData data = mock(BlockData.class); when(data.getAsString()).thenReturn("minecraft:stone");
        when(block.getBlockData()).thenReturn(data);
        EntityEquipment equipment = mock(EntityEquipment.class); when(mob.getEquipment()).thenReturn(equipment);
        ItemStack air = mock(ItemStack.class); Material empty = mock(Material.class); when(empty.isAir()).thenReturn(true);
        when(air.getType()).thenReturn(empty); when(equipment.getItemInMainHand()).thenReturn(air);
        when(inventory.snapshot()).thenReturn(new ItemStack[0]);
        when(ledger.by(block)).thenAnswer(c -> by.get());
        doAnswer(c -> { by.set(null); return null; }).when(ledger).cleared(block);
        AdapterPlugin plugin = mock(AdapterPlugin.class); var config = new YamlConfiguration();
        config.set("creative-helper",true); when(plugin.getConfig()).thenReturn(config);
        port = new BlockWorld(plugin,mob,inventory,()->owner,p->true,id->"p_owner",id->"adult",null,null,null,ledger,"h_body");
    }

    @Test void capturesPrivateAttributionBeforeLedgerClear() {
        String[][] cases = {{"human:p_owner","owner"},{"helper:h_body/p_owner","self"},
            {"helper:h_sibling/p_owner","helper"},{null,"unknown"}};
        for (String[] c : cases) {
            by.set(c[0]);
            var result = port.commit(DIG,"minecraft:stone",()->true);
            assertEquals("done",result.status()); assertEquals(c[1],result.evidence().get("provenance"));
            assertNull(by.get(),"commit cleared the original attribution");
            assertFalse(result.evidence().toString().contains("p_owner"));
            assertFalse(result.evidence().toString().contains("h_body"));
        }
        verify(ledger,times(cases.length)).cleared(block);
    }

    @Test void cancelledProtectionDoesNotMutateOrReportProvenance() {
        doAnswer(c -> { ((BlockBreakEvent)c.getArgument(0)).setCancelled(true); return null; }).when(ledger).fire(any(Event.class));
        assertRefused(()->true);
    }

    @Test void callbackCustodyLossDoesNotMutateOrClear() { assertRefused(()->false); }

    @Test void callbackInvalidationDoesNotMutateOrClear() {
        doAnswer(c -> { when(mob.isValid()).thenReturn(false); return null; }).when(ledger).fire(any(Event.class));
        assertRefused(()->true);
    }

    @Test void callbackForeignPlacementIsRecheckedBeforeCommit() {
        doAnswer(c -> { by.set("human:p_friend"); return null; }).when(ledger).fire(any(Event.class));
        assertRefused(()->true);
    }

    private void assertRefused(java.util.function.BooleanSupplier active) {
        var result = port.commit(DIG,"minecraft:stone",active);
        assertEquals("failed",result.status()); assertEquals(Map.of(),result.evidence());
        verify(block,never()).setType(any(Material.class),anyBoolean());
        verify(ledger,never()).cleared(any()); verify(inventory,never()).write(any());
        assertNotNull(by.get());
    }
}
