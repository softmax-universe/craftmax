package com.softmax.craftmax.adapter.core;

import static com.softmax.craftmax.adapter.core.BuildPreview.*;
import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicLong;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;

class BuildPreviewUploadTest {
    final AtomicLong now = new AtomicLong(1000);
    final List<Preview> rendered = new ArrayList<>();
    final List<Preview> removed = new ArrayList<>();
    final BuildPreview core = new BuildPreview(new Port() {
        public void spawn(Preview p) { rendered.add(p); }
        public void remove(Preview p) { removed.add(p); }
    }, now::get, 2, 4096);
    final Binding binding = new Binding("b", "owner", "session", "claim/world/entity");
    final Pos source = new Pos(-1, 0, 0);
    List<Cell> cells(int start, int count) {
        return IntStream.range(start, start + count).mapToObj(x -> new Cell(x, 0, 0, "minecraft:stone")).toList();
    }
    Upload begin(int count) { return core.begin(binding, source, "r1", count, 120000); }
    @Test void nullableSourceRetainsCustodyAndGeometryChecks() {
        Upload u=core.begin(binding,null,"creative",2,120000);
        core.append(binding,u.id(),0,cells(0,1));
        assertThrows(IllegalArgumentException.class,()->core.append(binding,u.id(),1,cells(0,1)));
        core.append(binding,u.id(),1,cells(1,1));
        Preview p=core.commit(binding,u.id(),cells(0,2),"digest");
        assertNull(p.source());assertEquals(cells(0,2),p.cells());
        Approval grant=core.confirm("owner",p.id()).orElseThrow();
        Lease lease=core.consume(grant.token(),binding,"digest",100).orElseThrow();
        assertTrue(core.valid(lease,binding,"digest"));core.cancel("b");
        assertFalse(core.valid(lease,binding,"digest"));
        assertNull(core.show(binding,null,cells(-1,1),"r","d",100).source());
    }
    @Test void full4096UploadsInSixteenChunksAndRendersOnlyOnCompleteCommit() {
        Upload u = begin(4096);
        assertTrue(core.current("b").isEmpty());
        assertTrue(core.confirm("owner", u.id()).isEmpty());
        for (int offset = 0; offset < 4096; offset += 256) {
            u = core.append(binding, u.id(), offset, cells(offset, 256));
            assertTrue(rendered.isEmpty());
            assertEquals(1000 + 120000, u.expiresAt());
        }
        now.addAndGet(1000);
        Preview p = core.commit(binding, u.id(), u.cells(), "canonical-digest");
        assertEquals(4096, p.cells().size());
        assertEquals(121000, p.expiresAt());
        assertEquals(List.of(p), rendered);
        assertTrue(core.upload("b").isEmpty());
        assertThrows(IllegalStateException.class, () -> core.commit(binding, "stale", p.cells(), "d"));
        assertTrue(core.confirm("owner", p.id()).isPresent());
    }
    @Test void gapsReplayOverrunAndOversizedChunksAreAtomicRefusals() {
        Upload u = begin(300);
        assertThrows(IllegalArgumentException.class, () -> core.append(binding, u.id(), 1, cells(0, 1)));
        assertThrows(IllegalArgumentException.class, () -> core.append(binding, u.id(), 0, cells(0, 257)));
        assertThrows(IllegalArgumentException.class, () -> core.append(binding, u.id(), 0, List.of()));
        core.append(binding, u.id(), 0, cells(0, 256));
        assertThrows(IllegalArgumentException.class, () -> core.append(binding, u.id(), 0, cells(0, 1)));
        assertThrows(IllegalArgumentException.class, () -> core.append(binding, u.id(), 256, cells(256, 45)));
        assertEquals(256, core.upload("b").orElseThrow().cells().size());
        assertTrue(rendered.isEmpty());
    }
    @Test void duplicatesSourceOverlapIncompleteAndChangedCommitNeverRender() {
        Upload u = begin(2);
        core.append(binding, u.id(), 0, cells(0, 1));
        assertThrows(IllegalArgumentException.class, () -> core.append(binding, u.id(), 1, cells(0, 1)));
        assertThrows(IllegalArgumentException.class, () -> core.append(binding, u.id(), 1, cells(-1, 1)));
        assertThrows(IllegalArgumentException.class, () -> core.commit(binding, u.id(), cells(0, 1), "d"));
        core.append(binding, u.id(), 1, cells(1, 1));
        assertThrows(IllegalArgumentException.class, () -> core.commit(binding, u.id(), cells(1, 2), "d"));
        assertTrue(rendered.isEmpty());
    }
    @Test void custodyAndSuccessorIdsCannotBeReused() {
        Upload first = begin(1), next = begin(1);
        for (Binding foreign : List.of(new Binding("b", "other", "session", binding.claimRevision()),
                new Binding("b", "owner", "other", binding.claimRevision()),
                new Binding("b", "owner", "session", "other"),
                new Binding("other", "owner", "session", binding.claimRevision()))) {
            assertThrows(IllegalStateException.class, () -> core.append(foreign, next.id(), 0, cells(0, 1)));
            assertThrows(IllegalStateException.class, () -> core.commit(foreign, next.id(), cells(0, 1), "d"));
        }
        assertThrows(IllegalStateException.class, () -> core.append(binding, first.id(), 0, cells(0, 1)));
        assertEquals(next, core.upload("b").orElseThrow());
    }
    @Test void uploadsReserveFullSharedCellAndEntryBudgetsIncludingLeases() {
        Upload u = begin(4096);
        Binding b2 = new Binding("b2", "owner", "session", "claim");
        assertThrows(IllegalStateException.class, () -> core.begin(b2, source, "r", 1, 1));
        assertThrows(IllegalStateException.class, () -> core.show(b2, source, cells(0, 1), "r", "d", 1));
        assertEquals(u, core.upload("b").orElseThrow());
        core.cancel("b");
        Preview p = core.show(binding, source, cells(0, 4096), "r", "d", 100);
        Approval a = core.confirm("owner", p.id()).orElseThrow();
        core.consume(a.token(), binding, "d", 100);
        assertThrows(IllegalStateException.class, () -> core.begin(b2, source, "r", 1, 1));
        // Same-body replacement retires the consumed lease and uses its capacity.
        begin(1);
        assertEquals(1, removed.size());
        core.begin(b2, source, "r", 1, 1);
        assertThrows(IllegalStateException.class, () -> core.begin(new Binding("b3", "o", "s", "c"), source, "r", 1, 1));
    }
    @Test void exactExpiryDoesNotRefreshOnAppendAndAllCustodyControlsDiscardUploads() {
        Upload u = begin(2);
        now.set(u.expiresAt() - 1);
        core.append(binding, u.id(), 0, cells(0, 2));
        now.incrementAndGet();
        assertThrows(IllegalStateException.class, () -> core.commit(binding, u.id(), cells(0, 2), "d"));
        assertTrue(core.upload("b").isEmpty());
        begin(1); core.disconnect("session"); assertTrue(core.upload("b").isEmpty());
        begin(1); core.claimChanged("b"); assertTrue(core.upload("b").isEmpty());
        begin(1); core.cancel("b"); assertTrue(core.upload("b").isEmpty());
        begin(1); core.clear(); assertTrue(core.upload("b").isEmpty());
        assertTrue(rendered.isEmpty());
    }
    @Test void commitPreservesExactDeadlineEvenWhenClockAdvancesBetweenReads() {
        BuildPreview advancing = new BuildPreview(new Port() {
            public void spawn(Preview p) {}
            public void remove(Preview p) {}
        }, now::getAndIncrement, 2, 4096);
        Upload u = advancing.begin(binding, source, "r", 1, 1000);
        advancing.append(binding, u.id(), 0, cells(0, 1));
        Preview p = advancing.commit(binding, u.id(), cells(0, 1), "d");
        assertEquals(u.expiresAt(), p.expiresAt());
    }
    @Test void beginRevokesOldApprovalAndLeaseAndSmallShowReplacesUpload() {
        Preview p = core.show(binding, source, cells(0, 1), "r", "d", 100);
        Approval a = core.confirm("owner", p.id()).orElseThrow();
        Upload u = begin(1);
        assertTrue(core.consume(a.token(), binding, "d", 100).isEmpty());
        assertEquals(List.of(p), removed);
        core.show(binding, source, cells(0, 1), "r", "d", 100);
        assertThrows(IllegalStateException.class, () -> core.append(binding, u.id(), 0, cells(0, 1)));
        assertTrue(core.upload("b").isEmpty());
    }
}
