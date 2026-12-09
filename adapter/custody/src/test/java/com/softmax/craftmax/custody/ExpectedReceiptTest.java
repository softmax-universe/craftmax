package com.softmax.craftmax.custody;

import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

/** Resume-consumer compare-and-commit; never refresh a stale observation. */
class ExpectedReceiptTest {
    private static final CustodyLedger.Resource R = new CustodyLedger.Resource("inventory", "helper");
    private final CustodyLedger ledger = new CustodyLedger(() -> true, 16);
    private final WriteBoundary boundary = new WriteBoundary(ledger, 128);
    private final Object storage = new Object();
    private CustodyLedger.Lease acquire() {
        boundary.bind(storage, List.of(R));
        return ledger.acquire("helper", List.of(R));
    }
    private void write() {
        try (var ignored = boundary.before(storage, null, "test native store")) {}
    }
    @Test void exactExpectedReceiptGrantsAndPriorSequenceCannotBeRefreshed() throws Exception {
        var lease = acquire(); var original = ledger.receipt(lease);
        ledger.helperWrite(lease, original, List.of(R), () -> true, this::write);
        var fresh = ledger.receipt(lease);
        assertTrue(ledger.validate(fresh)); assertFalse(ledger.validate(original));
        assertEquals(original.leaseGeneration(), fresh.leaseGeneration());
        assertEquals(original.resources(), fresh.resources());
        assertTrue(fresh.sequence() > original.sequence());
        AtomicBoolean ran = new AtomicBoolean();
        assertThrows(IllegalStateException.class, () -> ledger.helperWrite(lease, original, List.of(R), () -> true, () -> ran.set(true)));
        assertFalse(ran.get()); assertTrue(ledger.validate(fresh));
    }
    @Test void expectedReceiptMustBelongToTheExactLeaseNotJustResourceAndOwner() throws Exception {
        var oldLease = acquire(); var old = ledger.receipt(oldLease); ledger.release(oldLease);
        var currentLease = ledger.acquire("helper", List.of(R)); var current = ledger.receipt(currentLease);
        AtomicBoolean ran = new AtomicBoolean();
        assertThrows(IllegalStateException.class, () -> ledger.helperWrite(currentLease, old, List.of(R), () -> true, () -> ran.set(true)));
        assertFalse(ran.get()); assertTrue(ledger.validate(current));
        assertThrows(NullPointerException.class, () -> ledger.helperWrite(currentLease, null, List.of(R), () -> true, () -> ran.set(true)));
        assertFalse(ran.get());
    }
    @Test void concurrentForeignWriteBetweenObservationAndCommitCannotBeLaundered() throws Exception {
        var lease = acquire(); var observed = ledger.receipt(lease);
        Thread writer = new Thread(this::write); writer.start(); writer.join(5000);
        assertFalse(writer.isAlive());
        AtomicBoolean ran = new AtomicBoolean();
        assertThrows(IllegalStateException.class, () -> ledger.helperWrite(lease, observed, List.of(R), () -> true, () -> ran.set(true)));
        assertFalse(ran.get()); assertEquals(CustodyLedger.State.LOST, ledger.receipt(lease).state());
    }
    @Test void initiallyUnboundInFlightWriteRefusesExpectedCommitEvenWhenReceiptMatches() throws Exception {
        var lease = acquire(); var observed = ledger.receipt(lease);
        CountDownLatch entered = new CountDownLatch(1), finish = new CountDownLatch(1);
        AtomicReference<Throwable> failure = new AtomicReference<>();
        Thread writer = new Thread(() -> {
            try (var ignored = boundary.before(new Object(), null, "unbound native writer")) {
                entered.countDown(); if (!finish.await(5, TimeUnit.SECONDS)) throw new AssertionError("completion timeout");
            } catch (Throwable e) { failure.set(e); }
        });
        writer.start();
        try {
            assertTrue(entered.await(5, TimeUnit.SECONDS));
            AtomicBoolean ran = new AtomicBoolean();
            assertThrows(IllegalStateException.class, () -> ledger.helperWrite(lease, observed, List.of(R), () -> true, () -> ran.set(true)));
            assertFalse(ran.get());
        } finally { finish.countDown(); writer.join(5000); }
        assertNull(failure.get()); assertFalse(writer.isAlive()); assertTrue(ledger.validate(observed));
    }
}
