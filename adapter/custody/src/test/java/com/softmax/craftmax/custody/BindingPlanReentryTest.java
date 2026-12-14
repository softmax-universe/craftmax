package com.softmax.craftmax.custody;

import java.util.*;
import java.util.concurrent.atomic.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

/** Additional independent-review regressions, retained as ordinary tests. */
class BindingPlanReentryTest {
    final Resource a = new Resource("plan-review","a"), b = new Resource("plan-review","b");
    final NativeGraph graph = new NativeGraph(value -> List.of(),16,16);
    BindingPlan root(Object value,Resource resource) {
        return new BindingPlan(List.of(new BindingPlan.Storage(value,Set.of(resource),graph)),List.of());
    }
    @Test void readerSupplierCompletedMutationIsNotLaundered() {
        var ledger = new CustodyLedger(() -> true,8); var boundary = new WriteBoundary(ledger,8);
        Object target = new Object();
        assertThrows(IllegalStateException.class,() -> boundary.bindAndAcquire("helper",() -> {
            var plan = root(target,a);
            try (var ignored = boundary.before(target,null,"reader mutation")) { }
            return plan;
        }));
        assertEquals(0,boundary.boundObjects());
        var lease = boundary.bindAndAcquire("helper",root(target,a));
        assertEquals(1,ledger.receipt(lease).leaseGeneration()); assertTrue(ledger.validate(ledger.receipt(lease)));
    }
    @Test void fixedStorageCannotBorrowHelperPermitAndDoesNotStopEpoch() throws Exception {
        var ledger = new CustodyLedger(() -> true,8); var boundary = new WriteBoundary(ledger,8);
        Object[] target = {new Object()};
        var plan = new BindingPlan(List.of(),List.of(),List.of(new BindingPlan.FixedStorage(target,Set.of(a))));
        var lease = boundary.bindAndAcquire("helper",plan); var prior = ledger.receipt(lease);
        ledger.helperWrite(lease,prior,List.of(a),() -> true,() -> {
            try (var ignored = boundary.before(target,target[0],"same entry")) { }
        });
        assertEquals(State.LOST,ledger.receipt(lease).state()); assertFalse(ledger.validate(prior));
        var next = boundary.bindAndAcquire("helper",plan); assertTrue(ledger.validate(ledger.receipt(next)));
        assertEquals(0,boundary.boundObjects()); // fixed array is not mutable graph storage
    }
    @Test void fixedCapacityDenialPublishesNothing() {
        var ledger = new CustodyLedger(() -> true,8); var boundary = new WriteBoundary(ledger,1);
        Object x = new Object(), y = new Object();
        var plan = new BindingPlan(List.of(),List.of(),List.of(new BindingPlan.FixedStorage(x,Set.of(a)),
            new BindingPlan.FixedStorage(y,Set.of(a))));
        assertThrows(IllegalStateException.class,() -> boundary.bindAndAcquire("helper",plan));
        var control = ledger.acquire("control",List.of(a));
        try (var ignored = boundary.before(x,null,"not bound")) { }
        assertTrue(ledger.validate(ledger.receipt(control)));
    }
    @Test void ledgerCapacityDenialDoesNotPublishBindingsOrConsumeGeneration() {
        var ledger = new CustodyLedger(() -> true,1); var boundary = new WriteBoundary(ledger,8);
        Object target = new Object(); var lease = ledger.acquire("helper",List.of(a)); ledger.release(lease);
        assertThrows(IllegalStateException.class,() -> boundary.bindAndAcquire("helper",root(target,b)));
        assertEquals(0,boundary.boundObjects());
        var next = ledger.acquire("helper",List.of(a)); assertEquals(2,ledger.receipt(next).leaseGeneration());
        try (var ignored = boundary.before(target,null,"not bound")) { }
        assertTrue(ledger.validate(ledger.receipt(next)));
    }
    @Test void reentrantBindingVersionRejectsStaleOuterPlan() {
        var ledger = new CustodyLedger(() -> true,8); var boundary = new WriteBoundary(ledger,8);
        Object outer = new Object(), inner = new Object(); AtomicBoolean once = new AtomicBoolean();
        var reentrant = new NativeGraph(value -> {
            if (once.compareAndSet(false,true)) boundary.bind(inner,List.of(b));
            return List.of();
        },8,8);
        var plan = new BindingPlan(List.of(new BindingPlan.Storage(outer,Set.of(a),reentrant)),List.of());
        assertThrows(IllegalStateException.class,() -> boundary.bindAndAcquire("helper",plan));
        assertEquals(1,boundary.boundObjects()); // only the separate reentrant operation published
        var control = ledger.acquire("helper",List.of(a));
        try (var ignored = boundary.before(outer,null,"outer not published")) { }
        assertTrue(ledger.validate(ledger.receipt(control)));
    }

    @Test void unexpectedPublicationFailurePermanentlyFencesTheEpoch() throws Exception {
        var ledger = new CustodyLedger(() -> true,8); var boundary = new WriteBoundary(ledger,8);
        var unrelated = ledger.acquire("existing",List.of(b)); var prior = ledger.receipt(unrelated);
        var version = WriteBoundary.class.getDeclaredField("bindingVersion"); version.setAccessible(true);
        version.setLong(boundary,Long.MAX_VALUE);
        var plan = new BindingPlan(List.of(),List.of(),List.of(new BindingPlan.FixedStorage(new Object(),Set.of(a))));
        assertThrows(ArithmeticException.class,() -> boundary.bindAndAcquire("helper",plan));
        assertFalse(ledger.validate(prior)); assertEquals(State.LOST,ledger.receipt(unrelated).state());
        assertThrows(IllegalStateException.class,() -> ledger.acquire("later",List.of(a)));
    }

    @Test void concurrentWriterCannotStoreBetweenPlanReadAndBindingPublication() throws Exception {
        var ledger = new CustodyLedger(() -> true,8); var boundary = new WriteBoundary(ledger,8);
        int[] target = {1}; var ready = new java.util.concurrent.CountDownLatch(1);
        var executor = java.util.concurrent.Executors.newSingleThreadExecutor();
        try {
            java.util.concurrent.Future<?> writer;
            Lease lease; Receipt prior;
            synchronized (ledger) {
                writer = executor.submit(() -> {
                    ready.countDown();
                    try (var ignored = boundary.before(target,null,"concurrent writer")) { target[0]=2; }
                });
                assertTrue(ready.await(2,java.util.concurrent.TimeUnit.SECONDS));
                lease = boundary.bindAndAcquire("helper",() -> root(target,a));
                prior = ledger.receipt(lease); assertTrue(ledger.validate(prior)); assertEquals(1,target[0]);
            }
            writer.get(2,java.util.concurrent.TimeUnit.SECONDS);
            assertEquals(2,target[0]); assertFalse(ledger.validate(prior)); assertEquals(State.LOST,ledger.receipt(lease).state());
        } finally { executor.shutdownNow(); }
    }
}
