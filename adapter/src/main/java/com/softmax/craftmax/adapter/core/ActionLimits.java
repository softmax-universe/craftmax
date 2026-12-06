package com.softmax.craftmax.adapter.core;

import java.util.*;
import java.util.function.LongSupplier;

/** Strict rolling-second admission, server-thread only. Refusals consume no capacity. */
public final class ActionLimits {
    private final int connectionMax, bodyMax;
    private final LongSupplier clock;
    private final Deque<Long> connection = new ArrayDeque<>();
    private final Map<String, Deque<Long>> bodies = new HashMap<>();
    public ActionLimits(int connectionMax, int bodyMax, LongSupplier clock) {
        if (connectionMax < 1 || bodyMax < 1) throw new IllegalArgumentException("positive action limits required");
        this.connectionMax = connectionMax; this.bodyMax = bodyMax; this.clock = clock;
    }
    private static void expire(Deque<Long> q, long now) { while (!q.isEmpty() && now - q.peekFirst() >= 1000) q.removeFirst(); }
    public Result admit(Action action) {
        long now = clock.getAsLong(); expire(connection, now);
        // Reap idle keys so requests to nonexistent IDs cannot grow the bucket map forever.
        bodies.values().removeIf(q -> { expire(q, now); return q.isEmpty(); });
        Deque<Long> body = bodies.computeIfAbsent(action.body(), k -> new ArrayDeque<>());
        long retry = 0;
        if (connection.size() >= connectionMax) retry = connection.peekFirst() + 1000 - now;
        if (body.size() >= bodyMax) retry = Math.max(retry, body.peekFirst() + 1000 - now);
        if (retry > 0) {
            if (body.isEmpty()) bodies.remove(action.body());
            return new Result("rejected", "rate_limited", "rolling-second action limit", Map.of("retry_after_ms", retry));
        }
        connection.addLast(now); body.addLast(now); return null;
    }
}
