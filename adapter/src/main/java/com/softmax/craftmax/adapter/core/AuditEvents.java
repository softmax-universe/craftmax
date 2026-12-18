package com.softmax.craftmax.adapter.core;

import java.util.*;
import java.util.function.Consumer;

/** Trusted server-side production events. Never construct these from action arguments or inventory totals. */
public final class AuditEvents {
    public record Binding(String actor, String connection, String policyRevision) {
        public Binding {
            if (actor == null || actor.isBlank() || connection == null || connection.isBlank()
                    || policyRevision == null || policyRevision.isBlank()) throw new IllegalArgumentException("unbound event");
        }
    }
    public record Position(String world, int x, int y, int z) {
        public Map<String,Object> wire() { return Map.of("world", world, "x", x, "y", y, "z", z); }
    }
    private final Consumer<Map<String,Object>> writer;
    public AuditEvents(Consumer<Map<String,Object>> writer) { this.writer = writer; }
    public void record(Binding binding, String type, Map<String,Object> data) {
        if (binding == null) return; // Legacy hello has no gradeable policy identity.
        Map<String,Object> row = new LinkedHashMap<>(data);
        row.put("type", type); row.put("actor", binding.actor()); row.put("connection", binding.connection());
        row.put("policyRevision", binding.policyRevision()); row.put("at", System.currentTimeMillis());
        writer.accept(Collections.unmodifiableMap(row));
    }
}
