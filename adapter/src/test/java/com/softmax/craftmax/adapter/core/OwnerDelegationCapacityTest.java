package com.softmax.craftmax.adapter.core;

import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import static org.junit.jupiter.api.Assertions.*;

class OwnerDelegationCapacityTest {
    @TempDir Path directory;
    @Test void absentRevocationsDoNotScheduleDisabledDiskWork() throws Exception {
        var tasks = new ArrayDeque<Runnable>();
        try (var authority = new OwnerDelegation(directory.resolve("roster"), false, false, tasks::add,
            (p,b) -> { throw new AssertionError("no write needed"); })) {
            UUID owner = UUID.randomUUID();
            for (int i=0;i<10000;i++) assertTrue(authority.change(owner,"minor",UUID.randomUUID(),false).join());
            assertTrue(tasks.isEmpty());
        }
    }
    @Test void duplicateChangesCoalesceAndQueueSaturationNeverDefersRevocation() throws Exception {
        var tasks = new ArrayDeque<Runnable>();
        var writes = new AtomicInteger();
        try (var authority = new OwnerDelegation(directory.resolve("roster"), true, false, tasks::add,
            (p,b) -> { writes.incrementAndGet(); java.nio.file.Files.write(p,b); })) {
            UUID owner = UUID.randomUUID(), friend = UUID.randomUUID();
            var first = authority.change(owner,"adult",friend,true);
            for(int i=0;i<10000;i++) assertSame(first,authority.change(owner,"adult",friend,true));
            // Alternate requests on one key to exercise the global pending cap.
            for(int i=1;i<OwnerDelegation.MAX_PENDING_CHANGES-1;i++) authority.change(owner,"adult",friend,i%2==0);
            authority.change(owner,"adult",UUID.randomUUID(),true);
            assertFalse(authority.change(owner,"adult",UUID.randomUUID(),true).join());
            assertFalse(authority.change(owner,"adult",friend,false).join());
            assertFalse(authority.allowed(owner,"adult",friend));
            assertEquals(1,tasks.size());
            tasks.remove().run();
            assertFalse(first.join());
            assertTrue(writes.get()<=OwnerDelegation.MAX_PENDING_CHANGES*2);
            assertFalse(authority.allowed(owner,"adult",friend));
        }
    }
}
