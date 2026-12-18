package com.softmax.craftmax.adapter.core;

import java.util.HashSet;
import java.util.Set;

/** Independent global and per-helper latches. Host persists the snapshot before publishing changes. */
public final class KillSwitch {
    private boolean global;
    private final Set<String> helpers;
    public KillSwitch(boolean global, Set<String> helpers) { this.global = global; this.helpers = new HashSet<>(helpers); }
    public boolean killed(String id) { return global || helpers.contains(id); }
    /** Applies the current independent latch, not a cached admission decision. */
    public ReflexPolicy.Tick reflex(String id, ReflexPolicy.Snapshot snapshot,
                                   ReflexPolicy.Config config, ReflexPolicy.State state,
                                   long now, boolean stopped) {
        return ReflexPolicy.tick(snapshot, config, state, now, stopped || killed(id));
    }
    public void set(String id, boolean value) {
        if ("all".equals(id)) global = value;
        else if (value) helpers.add(id); else helpers.remove(id);
    }
    public boolean global() { return global; }
    public Set<String> helpers() { return Set.copyOf(helpers); }
}
