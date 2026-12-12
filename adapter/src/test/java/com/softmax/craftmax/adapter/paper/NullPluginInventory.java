package com.softmax.craftmax.adapter.paper;

import static org.mockito.Mockito.*;

import org.bukkit.configuration.file.FileConfiguration;
import org.bukkit.entity.Mob;

/** Custody tests need an inventory without a live plugin: one default stack, no reserve keys. */
final class NullPluginInventory {
    private NullPluginInventory() {}
    static HelperInventory of(Mob body) {
        AdapterPlugin plugin = mock(AdapterPlugin.class);
        FileConfiguration config = mock(FileConfiguration.class);
        when(plugin.getConfig()).thenReturn(config);
        when(config.getInt(anyString(), anyInt())).thenAnswer(i -> i.getArgument(1));
        return new HelperInventory(plugin, body);
    }
}
