package com.softmax.craftmax.adapter.paper;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.io.File;
import java.nio.file.Path;
import java.util.UUID;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.plugin.Plugin;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class PlayerClassesTest {
    @TempDir Path dir;

    private Plugin host(String defaultClass) {
        YamlConfiguration config = new YamlConfiguration();
        if (defaultClass != null) config.set("default-class", defaultClass);
        Plugin plugin = mock(Plugin.class);
        when(plugin.getConfig()).thenReturn(config);
        return plugin;
    }

    @Test void aNewOwnerIsRecordedWithTheHostDefaultAndTheRecordIsSaved() {
        File file = dir.resolve("classes.yml").toFile();
        UUID adult = UUID.randomUUID(), minor = UUID.randomUUID(), unset = UUID.randomUUID();
        YamlConfiguration classes = new YamlConfiguration();
        PlayerClasses.recordAtCreation(host("adult"), classes, file, adult);
        PlayerClasses.recordAtCreation(host("minor"), classes, file, minor);
        PlayerClasses.recordAtCreation(host(null), classes, file, unset);
        YamlConfiguration saved = YamlConfiguration.loadConfiguration(file);
        assertEquals("adult", saved.getString(adult.toString()));
        assertEquals("minor", saved.getString(minor.toString()));
        assertEquals("adult", saved.getString(unset.toString()));
    }

    @Test void anExistingRecordIsNeverOverwritten() {
        File file = dir.resolve("classes.yml").toFile();
        UUID owner = UUID.randomUUID();
        YamlConfiguration classes = new YamlConfiguration();
        classes.set(owner.toString(), "minor");
        PlayerClasses.recordAtCreation(host("adult"), classes, file, owner);
        assertEquals("minor", classes.getString(owner.toString()));
        assertFalse(file.exists());
    }

    @Test void anUnknownSettingIsTreatedAsMinor() {
        assertEquals("minor", PlayerClasses.configured("grownup"));
        assertEquals("adult", PlayerClasses.configured("adult"));
    }
}
