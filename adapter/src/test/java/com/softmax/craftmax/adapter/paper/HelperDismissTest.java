package com.softmax.craftmax.adapter.paper;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import java.util.List;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.Chunk;
import org.bukkit.entity.Player;
import org.bukkit.event.world.EntitiesUnloadEvent;
import org.junit.jupiter.api.Test;

/** Mock Paper command boundaries, not live entity/chunk physics. */
// behavior: helpers.dismiss-selects-owned-name
class HelperDismissTest extends HelperBodiesFixture {
    private YamlConfiguration persisted() {
        return YamlConfiguration.loadConfiguration(directory.resolve("bodies.yml").toFile());
    }
    private HelperBodies twoHelpers() throws Exception {
        config.set("max-helpers-per-owner", 3);
        var helpers = new HelperBodies(plugin);
        command(helpers, owner, "spawn", "Pip");
        command(helpers, owner, "spawn", "Dot");
        return helpers;
    }

    @Test void bareDismissWithSeveralHelpersRefusesUntilOnlyOneRemains() throws Exception {
        var helpers = twoHelpers();
        command(helpers, owner, "dismiss");
        verify(owner).sendMessage("helper: use /helper dismiss <name>; you have several helpers");
        for (var mob : spawned) verify(mob, never()).remove();
        assertEquals(2, persisted().getConfigurationSection("helpers").getKeys(false).size());
        command(helpers, owner, "dismiss", "Dot");
        command(helpers, owner, "dismiss");
        for (var mob : spawned) verify(mob).remove();
        assertTrue(persisted().getConfigurationSection("helpers").getKeys(false).isEmpty());
    }

    @Test void unknownForeignAndExtraArgumentsRemoveNothing() throws Exception {
        var helpers = twoHelpers();
        Player other = player("00000000-0000-0000-0000-000000000003");
        command(helpers, other, "spawn", "Zip");
        command(helpers, owner, "dismiss", "Zip");
        command(helpers, owner, "dismiss", "Missing");
        command(helpers, owner, "dismiss", "Dot", "Pip");
        verify(owner).sendMessage("helper: no owned helper named Zip");
        verify(owner).sendMessage("helper: no owned helper named Missing");
        verify(owner).sendMessage("helper: use /helper dismiss [name]");
        for (var mob : spawned) verify(mob, never()).remove();
        assertEquals(3, persisted().getConfigurationSection("helpers").getKeys(false).size());
    }

    @Test void sameNameOwnedBySomeoneElseDoesNotMakeSelectionAmbiguous() throws Exception {
        var helpers = twoHelpers();
        Player other = player("00000000-0000-0000-0000-000000000003");
        command(helpers, other, "spawn", "Dot");
        command(helpers, owner, "dismiss", "dot");
        verify(spawned.get(1)).remove();
        verify(spawned.getFirst(), never()).remove();
        verify(spawned.get(2), never()).remove();
        assertEquals(2, persisted().getConfigurationSection("helpers").getKeys(false).size());
    }

    @Test void duplicateNamesWithinOwnerAreAmbiguousEvenWhenOneIsUnloaded() throws Exception {
        var helpers = twoHelpers();
        command(helpers, owner, "spawn", "Pip");
        helpers.unloaded(new EntitiesUnloadEvent(mock(Chunk.class), List.of(spawned.get(2))));
        command(helpers, owner, "dismiss", "pIp");
        verify(owner).sendMessage("helper: ambiguous helper name; nothing dismissed");
        for (var mob : spawned) verify(mob, never()).remove();
        assertEquals(3, persisted().getConfigurationSection("helpers").getKeys(false).size());
    }

    @Test void namedUnloadedHelperDoesNotDismissLoadedSiblingAndCompletionIsOwnerScoped() throws Exception {
        var helpers = twoHelpers();
        Player other = player("00000000-0000-0000-0000-000000000003");
        command(helpers, other, "spawn", "Zip");
        helpers.unloaded(new EntitiesUnloadEvent(mock(Chunk.class), List.of(spawned.get(1))));
        command(helpers, owner, "dismiss", "dOt");
        verify(owner).sendMessage("helper: Dot is not loaded, so it cannot be dismissed; go near x 8, z 8 and try again");
        command(helpers, owner, "dismiss");
        verify(owner).sendMessage("helper: use /helper dismiss <name>; you have several helpers");
        for (var mob : spawned) verify(mob, never()).remove();
        assertEquals(3, persisted().getConfigurationSection("helpers").getKeys(false).size());
        var hints = new HelperCommand(helpers, () -> List.of("Pip", "Dot", "Zip"), List::of);
        assertEquals(List.of("Pip", "Dot"), hints.onTabComplete(owner, null, "helper", new String[]{"dismiss", ""}));
        assertEquals(List.of("Dot"), hints.onTabComplete(owner, null, "helper", new String[]{"dismiss", "d"}));
        assertEquals(List.of("Zip"), hints.onTabComplete(other, null, "helper", new String[]{"dismiss", ""}));
        assertEquals(List.of(), hints.onTabComplete(owner, null, "helper", new String[]{"dismiss", "Dot", ""}));
    }
}
