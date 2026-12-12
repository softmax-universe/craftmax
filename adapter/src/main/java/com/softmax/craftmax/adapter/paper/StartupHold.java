package com.softmax.craftmax.adapter.paper;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.Map;
import org.bukkit.Chunk;

/**
 * Paper 26.x loads a chunk's entities after getChunkAt returns and unloads an unticketed chunk again,
 * so a persisted helper can be missed. Hold a startup ticket until a connector attaches (or 20 s pass).
 */
final class StartupHold {
    private final Map<String, Chunk> held = new HashMap<>();
    private final AdapterPlugin plugin;
    StartupHold(AdapterPlugin plugin) { this.plugin = plugin; }
    private static String key(Chunk c) { return c.getWorld().getUID() + ":" + c.getX() + ":" + c.getZ(); }
    void hold(Chunk c) {
        if (held.putIfAbsent(key(c), c) != null) return;
        plugin.chunkTickets().acquire(c);
        plugin.getServer().getScheduler().runTaskLater(plugin, () -> release(c), 400L);
    }
    void releaseAll() { for (Chunk c : new ArrayList<>(held.values())) release(c); }
    private void release(Chunk c) { Chunk h = held.remove(key(c)); if (h != null) plugin.chunkTickets().release(h); }
}
