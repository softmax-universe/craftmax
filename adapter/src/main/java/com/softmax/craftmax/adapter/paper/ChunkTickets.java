package com.softmax.craftmax.adapter.paper;

import java.util.HashMap;
import java.util.Map;
import org.bukkit.Chunk;
import org.bukkit.plugin.Plugin;

/** Server-thread shared custody: Bukkit has only one ticket per plugin/chunk. */
final class ChunkTickets {
    private final Plugin plugin;
    private final Map<Chunk,Integer> references = new HashMap<>();
    ChunkTickets(Plugin plugin) { this.plugin=plugin; }
    void acquire(Chunk chunk) {
        if(!references.containsKey(chunk)) chunk.addPluginChunkTicket(plugin);
        references.merge(chunk,1,Integer::sum);
    }
    void release(Chunk chunk) {
        Integer count=references.get(chunk);
        if(count==null) throw new IllegalStateException("unowned chunk ticket");
        if(count==1) {
            references.remove(chunk);
            chunk.removePluginChunkTicket(plugin);
        } else references.put(chunk,count-1);
    }
}
