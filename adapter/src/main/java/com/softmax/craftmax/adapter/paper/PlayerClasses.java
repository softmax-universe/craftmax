package com.softmax.craftmax.adapter.paper;

import java.io.File;
import java.io.IOException;
import java.util.UUID;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.plugin.Plugin;

/** A player's class is written down once, when a helper of theirs is first created or loaded:
 * the host's `default-class` (adult unless it says minor). After that only an operator changes
 * it, with `helper class <player> minor|adult`. A player with no helper has no record and is a minor. */
final class PlayerClasses {
    private PlayerClasses() {}
    static String configured(String value) { return value == null || value.equals("adult") ? "adult" : "minor"; }
    static void recordAtCreation(Plugin plugin, YamlConfiguration classes, File file, UUID owner) {
        if (classes.isSet(owner.toString())) return;
        classes.set(owner.toString(), configured(plugin.getConfig().getString("default-class", "adult")));
        try { classes.save(file); } catch (IOException e) { throw new IllegalStateException("cannot save classes", e); }
    }
}
