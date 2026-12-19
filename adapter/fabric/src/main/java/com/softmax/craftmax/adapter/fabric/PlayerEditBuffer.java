package com.softmax.craftmax.adapter.fabric;

import java.util.*;
import java.util.function.LongSupplier;

/**
 * In-memory, per-player coalescing buffer for human block edits. Server-thread only; never touches
 * disk or the wire. {@link #drain} releases at most one flush per {@link #FLUSH_MS}, and every
 * batch carries at most {@link #MAX_DELTAS} deltas; a larger edit collapses to a bounding box.
 */
final class PlayerEditBuffer {
    static final int MAX_DELTAS = 64;
    static final long FLUSH_MS = 1000;

    record Delta(int x, int y, int z, String from, String to) {}
    record Box(int minX, int minY, int minZ, int maxX, int maxY, int maxZ) {}
    /** Either {@code deltas} (at most 64) or, when the edit overflowed, a {@code box}. */
    record Batch(UUID player, String world, List<Delta> deltas, Box box, int count) {}

    private static final class Pending {
        final Map<Long, Delta> deltas = new LinkedHashMap<>();
        Box box; int count;
        void add(Delta d) {
            count++;
            box = box == null ? new Box(d.x, d.y, d.z, d.x, d.y, d.z) : new Box(
                Math.min(box.minX, d.x), Math.min(box.minY, d.y), Math.min(box.minZ, d.z),
                Math.max(box.maxX, d.x), Math.max(box.maxY, d.y), Math.max(box.maxZ, d.z));
        }
    }

    private record Key(UUID player, String world) {}
    private final Map<Key, Pending> pending = new LinkedHashMap<>();
    private final Set<Key> overflowed = new HashSet<>();
    private long lastFlush = Long.MIN_VALUE;

    /** Preserve native state identity: e.g. bottom and double slabs share a block ID. */
    void record(UUID player, String world, int x, int y, int z,
                net.minecraft.world.level.block.state.BlockState from,
                net.minecraft.world.level.block.state.BlockState to) {
        // Internal capture representation only, not a wire resource ID. BlockState.toString()
        // includes all properties, so coalescing cancels only an actual return to the same state.
        record(player, world, x, y, z, from.toString(), to.toString());
    }

    void record(UUID player, String world, int x, int y, int z, String from, String to) {
        if (from.equals(to)) return;
        Key key = new Key(player, world);
        Pending p = pending.computeIfAbsent(key, k -> new Pending());
        long packed = ((long) x & 0x3FFFFFF) << 38 | ((long) z & 0x3FFFFFF) << 12 | ((long) y & 0xFFF);
        Delta previous = p.deltas.get(packed);
        // Repeated edits of one cell coalesce: keep the original block, take the latest.
        Delta d = new Delta(x, y, z, previous == null ? from : previous.from, to);
        p.add(d);
        if (!overflowed.contains(key)) {
            if (d.from.equals(d.to)) p.deltas.remove(packed); else p.deltas.put(packed, d);
            if (p.deltas.size() > MAX_DELTAS) { overflowed.add(key); p.deltas.clear(); }
        }
    }

    /** Drains everything buffered, but at most once per {@link #FLUSH_MS}; empty otherwise. */
    List<Batch> drain(long nowMs) {
        if (pending.isEmpty() || (lastFlush != Long.MIN_VALUE && nowMs - lastFlush < FLUSH_MS)) return List.of();
        lastFlush = nowMs;
        List<Batch> out = new ArrayList<>();
        for (var e : pending.entrySet()) {
            Pending p = e.getValue();
            boolean box = overflowed.contains(e.getKey());
            if (!box && p.deltas.isEmpty()) continue;
            out.add(new Batch(e.getKey().player, e.getKey().world,
                box ? List.of() : List.copyOf(p.deltas.values()), box ? p.box : null, p.count));
        }
        pending.clear(); overflowed.clear();
        return out;
    }

    void clear() { pending.clear(); overflowed.clear(); }
    int players() { return pending.size(); }
}
