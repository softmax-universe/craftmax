package com.softmax.craftmax.adapter.core;

import java.util.function.LongSupplier;

/** Per-helper offline episode. Reconnect/toggle never replenish a budget; only owner return does.
 * Offline construction fails closed (no protection actor survived a server restart).
 * An admitted final action may finish; elapsed time always fences its commit. */
public final class AwayWork {
    private final LongSupplier clock;
    private final long duration;
    private final int cap;
    private boolean enabled, online, recovered;
    private long since;
    private int actions;
    public AwayWork(boolean enabled, boolean online, long durationMillis, int cap, LongSupplier clock) {
        if (durationMillis <= 0 || cap <= 0) throw new IllegalArgumentException("positive away caps required");
        this.enabled = enabled; this.online = online; this.recovered = online;
        this.duration = durationMillis; this.cap = cap; this.clock = clock;
        since = clock.getAsLong();
    }
    public String setting() { return enabled ? "on" : "off"; }
    public boolean online() { return online; }
    public void setting(boolean value) { enabled = value; }
    public void left(boolean active) {
        if (!online) return;
        online = false; since = clock.getAsLong(); actions = active && enabled ? 1 : 0;
    }
    public void returned() { online = true; recovered = true; actions = 0; }
    public String runningRefusal() {
        if (online) return null;
        if (!enabled) return "owner_away";
        if (!recovered || clock.getAsLong() - since >= duration) return "away_cap";
        return null;
    }
    public String admit() {
        return admit(true);
    }
    /** Preserve every admission refusal without spending physical-work allowance. */
    public String admitObservation() {
        return admit(false);
    }
    private String admit(boolean consume) {
        String refusal = runningRefusal();
        if (refusal != null) return refusal;
        if (!online && actions >= cap) return "away_cap";
        if (!online && consume) actions++;
        return null;
    }
    public boolean keepLoaded(boolean active) {
        return online || (runningRefusal() == null && (active || actions < cap));
    }
}
