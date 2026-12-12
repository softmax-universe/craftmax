package com.softmax.craftmax.adapter.paper;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.Map;
import java.util.HashSet;
import java.util.Set;
import org.bukkit.Chunk;

/** Paper 26.x entity loading is asynchronous; attachment alone is not adoption. */
final class StartupHold {
    private final Map<String, Chunk> held = new HashMap<>();
    private final Set<String> loaded = new HashSet<>();
    private boolean attached;
    private final AdapterPlugin plugin;
    StartupHold(AdapterPlugin plugin) { this.plugin = plugin; }
    private static String key(Chunk c) { return c.getWorld().getUID() + ":" + c.getX() + ":" + c.getZ(); }
    void hold(Chunk c) {
        if (held.putIfAbsent(key(c), c) != null) return;
        plugin.chunkTickets().acquire(c);
        plugin.getServer().getScheduler().runTaskLater(plugin, () -> release(c), 400L);
        if (c.isEntitiesLoaded()) loaded(c);
    }
    // Call only after the entity sweep/adoption, so body tickets are acquired first.
    void loaded(Chunk c) {
        if (!held.containsKey(key(c))) return;
        loaded.add(key(c));
        if (attached) release(c);
    }
    void attached() {
        attached = true;
        for (Chunk c : new ArrayList<>(held.values())) if (loaded.contains(key(c))) release(c);
    }
    private void release(Chunk c) {
        Chunk h = held.remove(key(c)); loaded.remove(key(c));
        if (h != null) plugin.chunkTickets().release(h);
    }
}
