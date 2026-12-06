package com.softmax.craftmax.adapter.core;

import java.util.*;
import java.util.function.LongSupplier;
import java.util.function.Supplier;

/** Server-thread-only click windows; no platform, player data, or wall clock dependency. */
public final class VillagerWindows {
    private record Window(String villager, String player, Object session, long until, Runnable fallback) {}
    private final Map<String, Window> pending = new LinkedHashMap<>();
    private final LongSupplier clock;
    private final Supplier<String> tokens;
    private final long duration;
    public VillagerWindows(LongSupplier clock, Supplier<String> tokens, long durationNanos) {
        if (durationNanos <= 0) throw new IllegalArgumentException("positive window required");
        this.clock = clock; this.tokens = tokens; this.duration = durationNanos;
    }
    public String open(String villager, String player, Object session, Runnable fallback) {
        String token = tokens.get();
        if (pending.containsKey(token)) throw new IllegalStateException("click token reused");
        pending.put(token, new Window(villager, player, session, clock.getAsLong() + duration, fallback));
        return token;
    }
    public boolean eligible(String token, String villager, String player, Object session) {
        expire();
        Window w = pending.get(token);
        return w != null && session != null && w.session == session
            && w.villager.equals(villager) && w.player.equals(player);
    }
    /** Consume only after moderation and final eligibility checks; rejected text leaves the fallback alive. */
    public boolean consume(String token, String villager, String player, Object session) {
        if (!eligible(token, villager, player, session)) return false;
        pending.remove(token); return true;
    }
    public void expire() {
        long now = clock.getAsLong();
        var due = new ArrayList<Runnable>();
        var it = pending.values().iterator();
        while (it.hasNext()) {
            Window w = it.next();
            if (now - w.until >= 0) { it.remove(); due.add(w.fallback); }
        }
        due.forEach(Runnable::run);
    }
    /** Socket loss never cancels the scripted fallback, but no new session can answer old clicks. */
    public void clear() { pending.clear(); }
    public void cancelPlayer(String player) { pending.values().removeIf(w -> w.player.equals(player)); }
    public int size() { return pending.size(); }
}
