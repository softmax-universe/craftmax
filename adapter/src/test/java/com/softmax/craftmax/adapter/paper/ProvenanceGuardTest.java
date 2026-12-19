package com.softmax.craftmax.adapter.paper;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.softmax.craftmax.adapter.core.Action;
import java.util.Map;
import java.util.UUID;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.World;
import org.bukkit.block.Block;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.entity.Mob;
import org.bukkit.entity.Player;
import org.junit.jupiter.api.Test;

class ProvenanceGuardTest {
    private final UUID ownerUuid = UUID.randomUUID();

    private BlockWorld world(ProvenanceLedger ledger, Block target, boolean ownerOnline) {
        World w = mock(World.class); Mob mob = mock(Mob.class);
        when(mob.getWorld()).thenReturn(w);
        when(mob.isValid()).thenReturn(true);
        when(w.isChunkLoaded(anyInt(), anyInt())).thenReturn(true);
        when(mob.getLocation()).thenReturn(new Location(w, 0, 64, 0));
        when(mob.getEyeLocation()).thenReturn(new Location(w, 0.5, 64.5, 0.5));
        when(w.isChunkLoaded(anyInt(),anyInt())).thenReturn(true);
        when(w.getMinHeight()).thenReturn(-64); when(w.getMaxHeight()).thenReturn(320);
        when(w.getBlockAt(0, 64, 0)).thenReturn(target);
        when(target.getWorld()).thenReturn(w);
        when(target.getLocation()).thenReturn(new Location(w, 0, 64, 0));
        AdapterPlugin plugin = mock(AdapterPlugin.class);
        var config = new YamlConfiguration(); config.set("require-owner-online", false);
        when(plugin.getConfig()).thenReturn(config);
        Player owner = mock(Player.class); when(owner.getUniqueId()).thenReturn(ownerUuid);
        return new BlockWorld(plugin, mob, null, () -> ownerOnline ? owner : null, loc -> true,
            id -> id.equals(ownerUuid) ? "p_owner" : "p_other", id -> "adult", null, null, null, ledger, "h_body");
    }

    private static Block stone() {
        Block b = mock(Block.class); when(b.getType()).thenReturn(Material.STONE); when(b.isEmpty()).thenReturn(false); return b;
    }

    private static final Action DIG = new Action("a", "mc.dig", "h_body", 10, Map.of("x", 0, "y", 64, "z", 0));

    @Test void refusesToDigAnotherHumansBlockInsideTheClaim() {
        ProvenanceLedger ledger = mock(ProvenanceLedger.class);
        Block b = stone(); when(ledger.by(b)).thenReturn("human:p_friend");
        assertEquals("protected", world(ledger, b, true).check(DIG, null));
        verify(b, never()).setType(any(Material.class), anyBoolean());
    }

    @Test void unreachableCellsNeverRevealProvenance() {
        ProvenanceLedger ledger = mock(ProvenanceLedger.class);
        Block b = stone();
        BlockWorld world = world(ledger, b, true);
        Location distant = new Location(b.getWorld(), 100, 64, 0);
        when(b.getLocation()).thenReturn(distant);
        assertEquals("out_of_reach", world.check(DIG, null));
        verify(ledger, never()).by(any());
    }

    @Test void failsClosedWhenNoOwnerIsOnlineToCompareAgainst() {
        ProvenanceLedger ledger = mock(ProvenanceLedger.class);
        Block b = stone(); when(ledger.by(b)).thenReturn("human:p_owner");
        assertEquals("protected", world(ledger, b, false).check(DIG, null));
    }

    @Test void ownerPlacedAndHelperPlacedAndUnknownBlocksAreNotProtected() {
        for (String by : new String[] {"human:p_owner", "helper:h_body/p_owner", null}) {
            ProvenanceLedger ledger = mock(ProvenanceLedger.class);
            Block b = stone(); when(ledger.by(b)).thenReturn(by);
            assertFalse(world(ledger, b, true).griefs(b), String.valueOf(by));
        }
    }

    @Test void airIsNeverProtected() {
        ProvenanceLedger ledger = mock(ProvenanceLedger.class);
        Block air = mock(Block.class); when(air.isEmpty()).thenReturn(true);
        when(ledger.by(air)).thenReturn("human:p_friend");
        assertFalse(world(ledger, air, true).griefs(air));
    }

    @Test void withoutALedgerNothingIsProtected() {
        Block b = stone();
        assertFalse(world(null, b, true).griefs(b));
    }
}
