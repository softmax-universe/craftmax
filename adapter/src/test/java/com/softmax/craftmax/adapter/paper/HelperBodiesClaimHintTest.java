package com.softmax.craftmax.adapter.paper;

import java.util.UUID;
import org.bukkit.command.ConsoleCommandSender;
import org.bukkit.configuration.file.YamlConfiguration;
import org.junit.jupiter.api.Test;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

// behavior: helpers.spawn-without-claim-says-why
class HelperBodiesClaimHintTest extends HelperBodiesFixture {
    private static final String HINT = "helper: run /helper claim so Pip can move and work";

    @Test void ownerWithoutClaimIsToldAfterTheSpawnMessage() throws Exception {
        command(new HelperBodies(plugin), owner, "spawn", "Pip");
        var order = inOrder(owner);
        order.verify(owner).sendMessage("helper: spawned Pip");
        order.verify(owner).sendMessage(HINT);
    }

    @Test void claimInAnotherWorldStillNeedsOneHere() throws Exception {
        claimIn(UUID.fromString("00000000-0000-0000-0000-000000000009"));
        command(new HelperBodies(plugin), owner, "spawn", "Pip");
        verify(owner).sendMessage(HINT);
    }

    @Test void claimInThisWorldAddsNothing() throws Exception {
        claimIn(world.getUID());
        command(new HelperBodies(plugin), owner, "spawn", "Pip");
        verify(owner).sendMessage("helper: spawned Pip");
        verify(owner, times(1)).sendMessage(anyString());
    }

    @Test void unenforcedClaimsAddNothing() throws Exception {
        config.set("enforce-claims", false);
        command(new HelperBodies(plugin), owner, "spawn", "Pip");
        verify(owner).sendMessage("helper: spawned Pip");
        verify(owner, times(1)).sendMessage(anyString());
    }

    @Test void consoleReplyStaysTheIdAndOwnerGetsTheHint() {
        var console = mock(ConsoleCommandSender.class);
        var helper = mock(org.bukkit.entity.Mob.class);
        when(helper.getWorld()).thenReturn(world);
        HelperCommand.spawned(owner, console, "Pip", "h_1", helper, new YamlConfiguration(), config);
        verify(console).sendMessage("helper: spawned h_1");
        verify(console, times(1)).sendMessage(anyString());
        verify(owner).sendMessage(HINT);
    }

    /** Durable claim as `/helper claim` writes it, loaded by the next HelperBodies. */
    private void claimIn(UUID worldId) throws Exception {
        var index = new YamlConfiguration();
        index.set("claims." + owner.getUniqueId() + ".world", worldId.toString());
        index.save(directory.resolve("bodies.yml").toFile());
    }
}
