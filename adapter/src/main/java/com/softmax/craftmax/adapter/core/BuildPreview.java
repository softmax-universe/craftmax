package com.softmax.craftmax.adapter.core;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import java.util.function.LongSupplier;

/** Pure, synchronous preview custody. Clock units are milliseconds; use a monotonic clock.
 * The host must obtain the actual player identity independently of wire arguments, revoke on
 * custody changes, and check valid() immediately before every build effect. Port methods must
 * not reenter this controller. A port may only create/remove displays, never edit world blocks.
 * Digests are opaque, trusted canonical-request digests verified by the connector.
 */
public final class BuildPreview {
    public static final int MAX_CELLS = 4096;
    public static final long MAX_PREVIEW_MS = 120_000;
    public static final long MAX_BUILD_MS = 3_600_000;

    public record Pos(int x, int y, int z) {}
    public record Cell(int x, int y, int z, String block) {
        public Cell { text(block); }
        public Pos pos() { return new Pos(x, y, z); }
    }
    public record Binding(String body, String owner, String session, String claimRevision) {
        public Binding { text(body); text(owner); text(session); text(claimRevision); }
    }
    public record Preview(String id, Binding binding, Pos source, List<Cell> cells,
                          String revision, String digest, long expiresAt) {
        public Preview { cells = List.copyOf(cells); }
    }
    public record Approval(String token, String previewId, Binding binding,
                           String revision, String digest, long expiresAt) {}
    public record Lease(String id, String previewId, Binding binding,
                        String revision, String digest, long expiresAt) {}
    public interface Port {
        /** On failure remove(preview) must clean up even partially spawned displays. */
        void spawn(Preview preview);
        void remove(Preview preview);
    }

    private static final class Entry {
        final Preview preview;
        Approval approval;
        Lease lease;
        boolean shown = true;
        boolean confirmed;
        Entry(Preview preview) { this.preview = preview; }
    }
    private final Port port;
    private final LongSupplier clock;
    private final int maxPreviews;
    private final int maxTotalCells;
    private final Map<String, Entry> bodies = new HashMap<>();

    public BuildPreview(Port port, LongSupplier clock, int maxPreviews, int maxTotalCells) {
        this.port = Objects.requireNonNull(port);
        this.clock = Objects.requireNonNull(clock);
        if (maxPreviews < 1 || maxTotalCells < 1) throw new IllegalArgumentException("invalid capacity");
        this.maxPreviews = maxPreviews;
        this.maxTotalCells = maxTotalCells;
    }

    /** Replacement revokes prior approval AND any running lease for this body. */
    public synchronized Preview show(Binding binding, Pos source, List<Cell> cells,
                                     String revision, String digest, long lifetimeMs) {
        Objects.requireNonNull(binding);
        Objects.requireNonNull(source);
        text(revision); text(digest);
        duration(lifetimeMs, MAX_PREVIEW_MS);
        List<Cell> copy = checked(cells, source);
        tick();
        Entry old = bodies.get(binding.body());
        long occupied = bodies.values().stream().mapToLong(e -> e.preview.cells().size()).sum();
        if (bodies.size() - (old == null ? 0 : 1) >= maxPreviews
                || occupied - (old == null ? 0 : old.preview.cells().size()) + copy.size() > maxTotalCells) {
            throw new IllegalStateException("preview capacity");
        }
        if (old != null) revoke(binding.body());
        Preview preview = new Preview(id(), binding, source, copy, revision, digest,
                Math.addExact(clock.getAsLong(), lifetimeMs));
        Entry entry = new Entry(preview);
        bodies.put(binding.body(), entry);
        try {
            port.spawn(preview);
        } catch (RuntimeException failure) {
            bodies.remove(binding.body());
            try { port.remove(preview); } catch (RuntimeException cleanup) { failure.addSuppressed(cleanup); }
            throw failure;
        }
        return preview;
    }

    /** Only the exact actual owner can confirm; confirmation cannot be replayed/minted twice. */
    public synchronized Optional<Approval> confirm(String actualOwner, String previewId) {
        tick();
        Entry e = find(previewId);
        if (e == null || e.confirmed || !e.preview.binding().owner().equals(actualOwner)) return Optional.empty();
        e.confirmed = true;
        Preview p = e.preview;
        e.approval = new Approval(id(), p.id(), p.binding(), p.revision(), p.digest(), p.expiresAt());
        return Optional.of(e.approval);
    }

    /** Exact immutable binding+digest; successful consumption retires all preview displays.
     * A lease has its own bounded deadline, independent of the preview deadline. */
    public synchronized Optional<Lease> consume(String approvalToken, Binding binding,
                                               String digest, long buildLifetimeMs) {
        duration(buildLifetimeMs, MAX_BUILD_MS);
        tick();
        Entry e = binding == null ? null : bodies.get(binding.body());
        if (e == null || e.approval == null || e.lease != null
                || !e.approval.token().equals(approvalToken)
                || !e.preview.binding().equals(binding) || !e.preview.digest().equals(digest)) {
            return Optional.empty();
        }
        Preview p = e.preview;
        Lease lease = new Lease(id(), p.id(), p.binding(), p.revision(), p.digest(),
                Math.addExact(clock.getAsLong(), buildLifetimeMs));
        e.approval = null;
        e.lease = lease;
        try { hide(e); } catch (RuntimeException failure) {
            bodies.remove(binding.body());
            throw failure;
        }
        return Optional.of(lease);
    }

    /** A caller-constructed record never grants authority unless equal to the stored lease. */
    public synchronized boolean valid(Lease lease, Binding currentBinding, String digest) {
        tick();
        Entry e = lease == null ? null : bodies.get(lease.binding().body());
        return e != null && lease.equals(e.lease) && lease.binding().equals(currentBinding)
                && lease.digest().equals(digest);
    }

    public synchronized Optional<Preview> current(String body) {
        tick();
        Entry e = bodies.get(body);
        return e == null ? Optional.empty() : Optional.of(e.preview);
    }

    /** Use for Stop, body removal, owner changes, or any claim revision change. */
    public synchronized void cancel(String body) { revoke(body); }

    public synchronized void disconnect(String session) {
        revokeMatching(bodies.values().stream().filter(e -> e.preview.binding().session().equals(session))
                .map(e -> e.preview.binding().body()).toList());
    }

    /** Retire previews and active leases for a body when the host observes new custody. */
    public synchronized void claimChanged(String body) { revoke(body); }

    /** Host must schedule this to remove expired displays even with no incoming requests. */
    public synchronized void tick() {
        long now = clock.getAsLong();
        revokeMatching(bodies.values().stream()
                .filter(e -> now >= (e.lease == null ? e.preview.expiresAt() : e.lease.expiresAt()))
                .map(e -> e.preview.binding().body()).toList());
    }

    public synchronized void clear() { revokeMatching(List.copyOf(bodies.keySet())); }

    private void revokeMatching(List<String> keys) {
        RuntimeException failure = null;
        for (String body : keys) {
            try { revoke(body); } catch (RuntimeException ex) {
                if (failure == null) failure = ex; else failure.addSuppressed(ex);
            }
        }
        if (failure != null) throw failure;
    }
    private void revoke(String body) {
        Entry e = bodies.remove(body); // Revoke authority before external cleanup, even if it throws.
        if (e != null) hide(e);
    }
    private void hide(Entry e) {
        if (e.shown) {
            e.shown = false;
            port.remove(e.preview);
        }
    }
    private Entry find(String previewId) {
        return bodies.values().stream().filter(e -> e.preview.id().equals(previewId)).findFirst().orElse(null);
    }
    private static String id() { return UUID.randomUUID().toString(); }
    private static void text(String value) {
        if (value == null || value.isBlank() || value.length() > 1024) throw new IllegalArgumentException("invalid text");
    }
    private static void duration(long duration, long max) {
        if (duration < 1 || duration > max) throw new IllegalArgumentException("invalid lifetime");
    }
    private static List<Cell> checked(List<Cell> cells, Pos source) {
        Objects.requireNonNull(cells);
        if (cells.isEmpty() || cells.size() > MAX_CELLS) throw new IllegalArgumentException("cell count");
        var seen = new HashSet<Pos>();
        for (Cell cell : cells) {
            Objects.requireNonNull(cell);
            if (!seen.add(cell.pos())) throw new IllegalArgumentException("duplicate cell");
            if (cell.pos().equals(source)) throw new IllegalArgumentException("source overlap");
        }
        return List.copyOf(cells);
    }

    /** Translation preserving request order. Source is an absolute protected inventory position. */
    public static List<Cell> move(List<Cell> cells, int dx, int dy, int dz, Pos source) {
        checked(cells, Objects.requireNonNull(source));
        var result = new ArrayList<Cell>(cells.size());
        for (Cell c : cells) result.add(new Cell(Math.addExact(c.x(), dx), Math.addExact(c.y(), dy),
                Math.addExact(c.z(), dz), c.block()));
        return checked(result, source);
    }

    /** Right-hand quarter turns around the Y axis at pivot; signed turns are normalized. */
    public static List<Cell> rotate(List<Cell> cells, Pos pivot, int quarterTurns, Pos source) {
        checked(cells, Objects.requireNonNull(source));
        Objects.requireNonNull(pivot);
        int turns = Math.floorMod(quarterTurns, 4);
        var result = new ArrayList<Cell>(cells.size());
        for (Cell c : cells) {
            long x = (long) c.x() - pivot.x(), z = (long) c.z() - pivot.z();
            for (int i = 0; i < turns; i++) { long old = x; x = -z; z = old; }
            result.add(new Cell(Math.toIntExact(x + pivot.x()), c.y(),
                    Math.toIntExact(z + pivot.z()), c.block()));
        }
        return checked(result, source);
    }

    /** Nearest-neighbor voxel scale: each input becomes factor^3 blocks relative to pivot. */
    public static List<Cell> scale(List<Cell> cells, Pos pivot, int factor, Pos source) {
        checked(cells, Objects.requireNonNull(source));
        Objects.requireNonNull(pivot);
        if (factor < 1 || factor > 4) throw new IllegalArgumentException("scale must be 1..4");
        long count = (long) cells.size() * factor * factor * factor;
        if (count > MAX_CELLS) throw new IllegalArgumentException("cell count");
        var result = new ArrayList<Cell>((int) count);
        for (Cell c : cells) {
            long x = pivot.x() + ((long) c.x() - pivot.x()) * factor;
            long y = pivot.y() + ((long) c.y() - pivot.y()) * factor;
            long z = pivot.z() + ((long) c.z() - pivot.z()) * factor;
            for (int dx = 0; dx < factor; dx++) for (int dy = 0; dy < factor; dy++)
                for (int dz = 0; dz < factor; dz++) result.add(new Cell(Math.toIntExact(x + dx),
                        Math.toIntExact(y + dy), Math.toIntExact(z + dz), c.block()));
        }
        return checked(result, source);
    }
}
