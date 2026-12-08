package com.softmax.craftmax.adapter.fabric;

import java.util.*;
import net.minecraft.server.level.*;
import net.minecraft.world.level.ChunkPos;

/** Non-persisted, adapter-private tickets, shared by helpers in a chunk, released at every fence. */
final class FabricChunkRetention implements AutoCloseable {
    static final TicketType TYPE=new TicketType(41,TicketType.FLAG_LOADING|TicketType.FLAG_SIMULATION);
    static void register(){net.minecraft.core.Registry.register(net.minecraft.core.registries.BuiltInRegistries.TICKET_TYPE,net.minecraft.resources.Identifier.fromNamespaceAndPath("craftmax","away"),TYPE);}
    record Key(ServerLevel level,ChunkPos chunk) {}
    private Set<Key> held=new HashSet<>();
    void update(Collection<FabricBody> bodies){
        Set<Key> next=new HashSet<>();
        for(FabricBody b:bodies)if(!b.entity.isRemoved() && b.runtime.visible(b) && b.away.keepLoaded(b.runner.activeId()!=null)) {
            // Native unit ports may not provide a chunk source; real ServerLevel always does.
            if(b.level().getChunkSource()!=null)next.add(new Key(b.level(),new ChunkPos((int)Math.floor(b.entity.getX())>>4,(int)Math.floor(b.entity.getZ())>>4)));
        }
        for(Key k:next)k.level().getChunkSource().addTicketWithRadius(TYPE,k.chunk(),2);
        for(Key k:held)if(!next.contains(k))k.level().getChunkSource().removeTicketWithRadius(TYPE,k.chunk(),2);
        held=next;
    }
    @Override public void close(){for(Key k:held)k.level().getChunkSource().removeTicketWithRadius(TYPE,k.chunk(),2);held.clear();}
}
