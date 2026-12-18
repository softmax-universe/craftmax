package com.softmax.craftmax.adapter.core;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * Block provenance ledger: who placed a block, as {@code human:<player_id>} or
 * {@code helper:<body_id>/<owner_player_id>}. Pure core (no Bukkit); the host supplies a per-chunk
 * {@link Store} (Paper: the chunk's PersistentDataContainer) and the ledger writes every change through
 * to it, so a chunk unload/reload or a restart keeps the record. Server thread only.
 *
 * <p>Identifiers are the adapter's opaque player ids, never names or UUIDs, and nothing here is sent on
 * the wire in this slice.
 */
public final class Provenance {
    /** One block position in a named world. */
    public record Cell(String world, int x, int y, int z) {
        int cx() { return x >> 4; }
        int cz() { return z >> 4; }
    }

    /** Durable per-chunk text. {@code write(..., null)} drops the chunk's record. */
    public interface Store {
        String read(String world, int cx, int cz);
        void write(String world, int cx, int cz, String encoded);
    }

    private record ChunkKey(String world, int cx, int cz) {}

    private final Store store;
    private final Map<ChunkKey, Map<Cell, String>> loaded = new HashMap<>();

    public record Change(Cell cell, String before, String after) {}
    private final java.util.function.Consumer<Change> changed;

    public Provenance(Store store) { this(store, change -> {}); }
    public Provenance(Store store, java.util.function.Consumer<Change> changed) {
        this.store = Objects.requireNonNull(store);
        this.changed = Objects.requireNonNull(changed);
    }

    /** Snapshot of the existing ledger, not a second placement store. Host must fence loaded chunks. */
    public Map<Cell, String> entries(String world, int cx, int cz) {
        return Map.copyOf(chunk(new Cell(world, cx << 4, 0, cz << 4)));
    }

    public static String human(String playerId) { return "human:" + checked(playerId); }

    public static String helper(String bodyId, String ownerId) {
        return "helper:" + checked(bodyId) + "/" + checked(ownerId);
    }

    private static String checked(String id) {
        if (id == null || id.isEmpty() || id.indexOf('\n') >= 0 || id.indexOf('=') >= 0 || id.indexOf('/') >= 0
                || id.indexOf(':') >= 0)
            throw new IllegalArgumentException("invalid provenance id");
        return id;
    }

    /** True when a human other than {@code ownerId} placed the block: a helper must not damage it. */
    public static boolean protectedFrom(String by, String ownerId) {
        return by != null && by.startsWith("human:") && (ownerId == null || !by.equals(human(ownerId)));
    }

    /** The recorded placer, or null when unknown (never recorded, or placed by something untracked). */
    public String by(Cell cell) { return chunk(cell).get(cell); }

    public void place(Cell cell, String by) {
        Objects.requireNonNull(by);
        if (!by.startsWith("human:") && !by.startsWith("helper:")) throw new IllegalArgumentException("invalid provenance");
        Map<Cell, String> m = chunk(cell);
        String before = m.put(cell, by);
        if (!by.equals(before)) {
            save(cell, m);
            changed.accept(new Change(cell, before, by));
        }
    }

    /** Break, burn, explosion or fluid replacement: the block is gone. */
    public void clear(Cell cell) {
        Map<Cell, String> m = chunk(cell);
        String before = m.remove(cell);
        if (before != null) {
            save(cell, m);
            changed.accept(new Change(cell, before, null));
        }
    }

    /** Piston push or pull. Atomic: every source is read before any destination is written, and a
     * destination that no source feeds (a block the piston destroys) loses its record. */
    public void move(List<Cell> from, List<Cell> to) {
        if (from.size() != to.size()) throw new IllegalArgumentException("mismatched move");
        String[] values = new String[from.size()];
        for (int i = 0; i < values.length; i++) values[i] = by(from.get(i));
        for (Cell c : from) clear(c);
        for (int i = 0; i < values.length; i++) {
            if (values[i] != null) place(to.get(i), values[i]); else clear(to.get(i));
        }
    }

    /** Drop the in-memory copy (chunk unload). The store already has every change. */
    public void evict(String world, int cx, int cz) { loaded.remove(new ChunkKey(world, cx, cz)); }

    private Map<Cell, String> chunk(Cell cell) {
        return loaded.computeIfAbsent(new ChunkKey(cell.world(), cell.cx(), cell.cz()),
            k -> decode(k, store.read(k.world(), k.cx(), k.cz())));
    }

    private void save(Cell cell, Map<Cell, String> m) {
        store.write(cell.world(), cell.cx(), cell.cz(), m.isEmpty() ? null : encode(m));
    }

    static String encode(Map<Cell, String> m) {
        StringBuilder out = new StringBuilder();
        m.entrySet().stream()
            .sorted(Map.Entry.<Cell, String>comparingByKey(
                java.util.Comparator.comparingInt(Cell::x).thenComparingInt(Cell::y).thenComparingInt(Cell::z)))
            .forEach(e -> out.append(e.getKey().x()).append(',').append(e.getKey().y()).append(',')
                .append(e.getKey().z()).append('=').append(e.getValue()).append('\n'));
        return out.toString();
    }

    private static Map<Cell, String> decode(ChunkKey k, String text) {
        Map<Cell, String> m = new HashMap<>();
        if (text == null) return m;
        for (String line : text.split("\n")) {
            int eq = line.indexOf('=');
            if (eq < 0) continue; // a damaged line loses only itself
            String[] p = line.substring(0, eq).split(",");
            String by = line.substring(eq + 1);
            if (p.length != 3 || !(by.startsWith("human:") || by.startsWith("helper:"))) continue;
            try {
                Cell c = new Cell(k.world(), Integer.parseInt(p[0]), Integer.parseInt(p[1]), Integer.parseInt(p[2]));
                if (c.cx() == k.cx() && c.cz() == k.cz()) m.put(c, by);
            } catch (NumberFormatException ignored) { /* skip */ }
        }
        return m;
    }
}
