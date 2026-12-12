package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.Session;
import com.softmax.craftmax.adapter.wire.Endpoint;
import org.bukkit.configuration.file.YamlConfiguration;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class HelperBodiesSpawnTest extends HelperBodiesFixture {
    @Test void cancelledNativeSpawnDoesNotPublishOrConsumeSlot() throws Exception {
        var helpers = new HelperBodies(plugin);
        var endpoint = mock(Endpoint.class);
        var connection = new Session(helpers);
        setField(helpers, "endpoint", endpoint);
        setField(helpers, "connection", connection);
        when(endpoint.connected(connection)).thenReturn(true);
        mobSpawnValid = false;
        command(helpers, owner, "spawn", "Pip");
        assertEquals(1, spawned.size());
        verify(owner).sendMessage("helper: spawn unavailable");
        verify(owner, never()).sendMessage("helper: spawned Pip");
        verify(endpoint, never()).event(eq("body.appeared"), anyString(), anyMap());
        assertNull(persisted().getConfigurationSection("helpers"));

        mobSpawnValid = true;
        command(helpers, owner, "spawn", "Pip");
        verify(owner).sendMessage("helper: spawned Pip");
        verify(endpoint).event(eq("body.appeared"), anyString(), anyMap());
        assertEquals(1, persisted().getConfigurationSection("helpers").getKeys(false).size());
    }

    private YamlConfiguration persisted() {
        return YamlConfiguration.loadConfiguration(directory.resolve("bodies.yml").toFile());
    }

    private static void setField(HelperBodies helpers, String name, Object value) throws ReflectiveOperationException {
        var field = HelperBodies.class.getDeclaredField(name);
        field.setAccessible(true);
        field.set(helpers, value);
    }
}
