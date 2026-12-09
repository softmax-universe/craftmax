package com.softmax.craftmax.adapter.fabric;

import com.softmax.craftmax.adapter.core.VillagerWindows;
import java.util.*;
import java.util.function.LongSupplier;
import java.util.function.Supplier;

/** Partition the core monotonic windows by NPC so retirement cannot revoke another NPC's clicks. */
final class FabricVillagerWindows {
    private final Map<String,VillagerWindows> windows=new LinkedHashMap<>();
    private final LongSupplier clock;
    private final Supplier<String> tokens;
    private final long duration;
    FabricVillagerWindows(LongSupplier clock,Supplier<String> tokens,long duration) {
        this.clock=clock;this.tokens=tokens;this.duration=duration;
    }
    String open(String villager,String player,Object session,Runnable fallback) {
        return windows.computeIfAbsent(villager,id->new VillagerWindows(clock,tokens,duration)).open(villager,player,session,fallback);
    }
    boolean eligible(String token,String villager,String player,Object session) {
        VillagerWindows pending=windows.get(villager);
        return pending!=null && pending.eligible(token,villager,player,session);
    }
    boolean consume(String token,String villager,String player,Object session) {
        VillagerWindows pending=windows.get(villager);
        return pending!=null && pending.consume(token,villager,player,session);
    }
    void expire() {
        for(VillagerWindows pending:List.copyOf(windows.values()))pending.expire();
        windows.values().removeIf(pending->pending.size()==0);
    }
    void cancelVillager(String id) {VillagerWindows pending=windows.remove(id);if(pending!=null)pending.clear();}
    void cancelPlayer(String player) {for(VillagerWindows pending:List.copyOf(windows.values()))pending.cancelPlayer(player);}
    void clear() {windows.values().forEach(VillagerWindows::clear);windows.clear();}
    int size() {return windows.values().stream().mapToInt(VillagerWindows::size).sum();}
}
