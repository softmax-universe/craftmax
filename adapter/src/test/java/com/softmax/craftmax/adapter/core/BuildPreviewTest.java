package com.softmax.craftmax.adapter.core;

import static com.softmax.craftmax.adapter.core.BuildPreview.*;
import static org.junit.jupiter.api.Assertions.*;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicLong;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;

class BuildPreviewTest {
    final AtomicLong now = new AtomicLong(1000);
    final List<String> shown = new ArrayList<>();
    final List<String> removed = new ArrayList<>();
    final Port port = new Port() {
        public void spawn(Preview p) { shown.add(p.id()); }
        public void remove(Preview p) { removed.add(p.id()); }
    };
    final BuildPreview previews = new BuildPreview(port, now::get, 2, 4096);
    final Binding binding = new Binding("body", "owner", "session", "claim-1");
    final Pos source = new Pos(20, 20, 20);
    final List<Cell> cells = List.of(new Cell(1, 2, 3, "stone"));

    Preview show() { return previews.show(binding, source, cells, "r1", "digest", 120_000); }
    Lease lease() {
        Preview p = show();
        Approval a = previews.confirm("owner", p.id()).orElseThrow();
        return previews.consume(a.token(), binding, "digest", 3_600_000).orElseThrow();
    }

    @Test void onlyActualOwnerAndCurrentIdCanConfirm() {
        Preview p = show();
        assertTrue(previews.confirm("intruder", p.id()).isEmpty());
        assertTrue(previews.confirm("owner", "unknown").isEmpty());
        Approval a = previews.confirm("owner", p.id()).orElseThrow();
        assertEquals(binding, a.binding());
        assertEquals("r1", a.revision());
        assertTrue(previews.confirm("owner", p.id()).isEmpty());
        assertTrue(previews.consume("invented", binding, "digest", 100).isEmpty());
        assertTrue(previews.consume(a.token(), binding, "wrong", 100).isEmpty());
        for (Binding foreign : List.of(new Binding("body", "other", "session", "claim-1"),
                new Binding("body", "owner", "other", "claim-1"),
                new Binding("body", "owner", "session", "claim-2"),
                new Binding("other", "owner", "session", "claim-1"))) {
            assertTrue(previews.consume(a.token(), foreign, "digest", 100).isEmpty());
        }
        Lease l = previews.consume(a.token(), binding, "digest", 100).orElseThrow();
        assertTrue(previews.valid(l, binding, "digest"));
        assertTrue(previews.consume(a.token(), binding, "digest", 100).isEmpty());
        assertEquals(List.of(p.id()), removed);
        assertFalse(previews.valid(new Lease("forged", p.id(), binding, "r1", "digest", l.expiresAt()),
                binding, "digest"));
        assertFalse(previews.valid(l, binding, "wrong"));
    }

    @Test void replacementInvalidatesApprovalEvenWithIdenticalRevisionAndDigest() {
        Preview p = show();
        Approval a = previews.confirm("owner", p.id()).orElseThrow();
        Preview replacement = show();
        assertNotEquals(p.id(), replacement.id());
        assertTrue(previews.consume(a.token(), binding, "digest", 1000).isEmpty());
        assertTrue(previews.confirm("owner", p.id()).isEmpty());
        assertEquals(List.of(p.id()), removed);
    }

    @Test void replacementRevokesRunningLease() {
        Lease l = lease();
        show();
        assertFalse(previews.valid(l, binding, "digest"));
    }

    @Test void exactExpiryAndIndependentBuildLifetime() {
        Preview p = show();
        now.set(p.expiresAt());
        assertTrue(previews.confirm("owner", p.id()).isEmpty());
        assertEquals(List.of(p.id()), removed);
        Lease l = lease();
        now.addAndGet(MAX_PREVIEW_MS);
        assertTrue(previews.valid(l, binding, "digest"));
        now.set(l.expiresAt());
        assertFalse(previews.valid(l, binding, "digest"));
        assertTrue(previews.current(binding.body()).isEmpty());
    }

    @Test void confirmedApprovalExpiresWithoutConsumption() {
        Preview p = show();
        Approval a = previews.confirm("owner", p.id()).orElseThrow();
        now.set(a.expiresAt());
        assertTrue(previews.consume(a.token(), binding, "digest", 100).isEmpty());
    }

    @Test void cancellationDisconnectAndClaimChangesRevokeLeases() {
        Lease first = lease();
        previews.disconnect("unrelated");
        assertTrue(previews.valid(first, binding, "digest"));
        previews.disconnect("session");
        assertFalse(previews.valid(first, binding, "digest"));
        Lease second = lease();
        previews.claimChanged("body");
        assertFalse(previews.valid(second, binding, "digest"));
        Lease third = lease();
        previews.cancel("body");
        assertFalse(previews.valid(third, binding, "digest"));
        show();
        previews.clear();
        assertTrue(previews.current("body").isEmpty());
    }

    @Test void resourceAndLifetimeBoundsAreFailClosed() {
        List<Cell> large = IntStream.range(0, MAX_CELLS).mapToObj(i -> new Cell(i, 0, 0, "stone")).toList();
        Preview p = previews.show(binding, source, large, "r", "d", 1);
        Binding second = new Binding("second", "owner", "session", "claim-1");
        assertThrows(IllegalStateException.class, () -> previews.show(second, source, cells, "r", "d", 1));
        assertEquals(p, previews.current("body").orElseThrow());
        assertThrows(IllegalArgumentException.class, () -> previews.show(binding, source,
                IntStream.range(0, 4097).mapToObj(i -> new Cell(i, 0, 0, "stone")).toList(), "r", "d", 1));
        for (long ttl : new long[] {0, -1, 120_001}) assertThrows(IllegalArgumentException.class,
                () -> previews.show(binding, source, cells, "r", "d", ttl));
        assertThrows(IllegalArgumentException.class, () -> previews.consume("a", binding, "d", 3_600_001));
        now.incrementAndGet();
        previews.tick();
        previews.show(second, source, cells, "r", "d", 1);
        previews.show(binding, source, cells, "r", "d", 1);
        assertThrows(IllegalStateException.class, () -> previews.show(
                new Binding("third", "owner", "s", "c"), source, cells, "r", "d", 1));
    }

    @Test void immutableOrderedCellsAndNoSourceOverlap() {
        var input = new ArrayList<>(cells);
        Preview p = previews.show(binding, source, input, "r", "d", 1);
        input.clear();
        assertEquals(cells, p.cells());
        assertThrows(UnsupportedOperationException.class, () -> p.cells().clear());
        assertThrows(IllegalArgumentException.class, () -> previews.show(binding, source,
                List.of(cells.getFirst(), cells.getFirst()), "r", "d", 1));
        assertThrows(IllegalArgumentException.class, () -> previews.show(binding, source,
                List.of(new Cell(20, 20, 20, "stone")), "r", "d", 1));
    }

    @Test void transformsPreserveOrderAndCheckCapOverlapOverflow() {
        assertEquals(List.of(new Cell(2, 4, 6, "stone")), move(cells, 1, 2, 3, source));
        assertEquals(List.of(new Cell(-3, 2, 1, "stone")), rotate(cells, new Pos(0, 0, 0), 1, source));
        assertEquals(cells, rotate(cells, new Pos(4, 0, 4), 4, source));
        assertEquals(List.of(new Cell(3, 2, -1, "stone")), rotate(cells, new Pos(0, 0, 0), -1, source));
        List<Cell> scaled = scale(cells, new Pos(0, 0, 0), 2, source);
        assertEquals(8, scaled.size());
        assertEquals(new Cell(2, 4, 6, "stone"), scaled.getFirst());
        assertEquals(new Cell(3, 5, 7, "stone"), scaled.getLast());
        assertThrows(IllegalArgumentException.class, () -> scale(cells, source, 5, source));
        assertThrows(IllegalArgumentException.class, () -> move(cells, 19, 18, 17, source));
        assertThrows(IllegalArgumentException.class, () -> scale(cells, new Pos(0, 0, 0), 2, new Pos(2, 4, 6)));
        assertThrows(ArithmeticException.class, () -> move(cells, Integer.MAX_VALUE, 0, 0, source));
        List<Cell> many = IntStream.range(0, 65).mapToObj(i -> new Cell(i, 0, 0, "stone")).toList();
        assertThrows(IllegalArgumentException.class, () -> scale(many, new Pos(0, 0, 0), 4, source));
        assertEquals(cells, List.of(new Cell(1, 2, 3, "stone")));
    }

    @Test void portFailuresRevokeAuthorityAndCleanPartialSpawn() {
        Port broken = new Port() {
            public void spawn(Preview p) { throw new IllegalStateException("spawn"); }
            public void remove(Preview p) { removed.add(p.id()); }
        };
        BuildPreview controller = new BuildPreview(broken, now::get, 1, 1);
        assertThrows(IllegalStateException.class, () -> controller.show(binding, source, cells, "r", "d", 1));
        assertTrue(controller.current("body").isEmpty());
        assertEquals(1, removed.size());
    }
}
