package com.softmax.craftmax.adapter.fabric;

import java.util.*;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.TicketType;
import net.minecraft.world.level.ChunkPos;

/** Transient, separately owned chunk tickets; never changes vanilla force-load state. */
final class FabricChunks {
    static final TicketType TYPE=new TicketType(40,TicketType.FLAG_LOADING|TicketType.FLAG_SIMULATION);
    private record Held(ServerLevel level,ChunkPos pos) {}
    private final Set<Held> held=new HashSet<>();
    void refresh(MinecraftServer server,Collection<FabricState.Helper> helpers) {
        Set<Held> wanted=new HashSet<>();
        for(var h:helpers) for(var level:server.getAllLevels()) if(level.dimension().identifier().toString().equals(h.dimension()))
            wanted.add(new Held(level,new ChunkPos(h.chunkX(),h.chunkZ())));
        for(var old:held) if(!wanted.contains(old)) old.level().getChunkSource().removeTicketWithRadius(TYPE,old.pos(),2);
        for(var next:wanted) next.level().getChunkSource().addTicketWithRadius(TYPE,next.pos(),2);
        held.clear();held.addAll(wanted);
    }
    void close() {for(var old:held)old.level().getChunkSource().removeTicketWithRadius(TYPE,old.pos(),2);held.clear();}
}
