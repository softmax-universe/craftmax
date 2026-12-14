package com.softmax.craftmax.custody;

import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;
import com.softmax.craftmax.custody.CustodyLedger.Receipt;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import org.junit.jupiter.api.Test;

class CustodyLedgerTest {
    private static final Resource BLOCK = new Resource("cell", "world:1:77:1");
    private static final Resource INVENTORY = new Resource("container", "world:1:77:1:left");
    private static final Resource HAND = new Resource("equipment", "body-uuid:hand");
    private static final Resource PDC = new Resource("pdc", "body-uuid:reserve");
    private static CustodyLedger ledger() { return new CustodyLedger(() -> true, 64); }

    private static boolean attempt(CustodyLedger ledger, List<Resource> resources, String site) {
        try (CustodyLedger.Write write = ledger.beginWrite(resources, site)) { return write.authorized(); }
    }

    @Test void cannotAcquireWithoutLiveEnforcement() {
        CustodyLedger ledger = new CustodyLedger(() -> false, 64);
        assertThrows(IllegalStateException.class, () -> ledger.acquire("helper", List.of(BLOCK)));
    }
    @Test void grantBindsWholeResourceSetAndReceiptIsImmutable() {
        CustodyLedger ledger = ledger();
        List<Resource> resources = new ArrayList<>(List.of(BLOCK, INVENTORY, HAND, PDC));
        Lease lease = ledger.acquire("helper", resources);
        resources.clear();
        Receipt receipt = ledger.receipt(lease);
        assertEquals(4, receipt.resources().size());
        assertEquals(State.HELD, receipt.state());
        assertTrue(ledger.validate(receipt));
        assertThrows(UnsupportedOperationException.class, () -> receipt.resources().clear());
    }
    @Test void conflictingAcquireIsAtomic() {
        CustodyLedger ledger = ledger();
        ledger.acquire("a", List.of(INVENTORY));
        assertThrows(IllegalStateException.class, () -> ledger.acquire("b", List.of(BLOCK, INVENTORY)));
        assertTrue(ledger.validate(ledger.receipt(ledger.acquire("c", List.of(BLOCK)))));
    }
    @Test void identicalContentReplacementInvalidatesBeforeMutation() {
        CustodyLedger ledger = ledger();
        Lease lease = ledger.acquire("helper", List.of(BLOCK, INVENTORY));
        Receipt before = ledger.receipt(lease);
        String[] world = {"chest[dirt:64]"};
        assertFalse(attempt(ledger, List.of(BLOCK), "modeled same-container replacement"));
        assertFalse(ledger.validate(before));
        world[0] = "chest[dirt:64]"; // equality is deliberately irrelevant
        Receipt after = ledger.receipt(lease);
        assertEquals("chest[dirt:64]", world[0]);
        assertEquals(State.LOST, after.state());
        assertEquals(1, after.foreignAttempts());
        assertFalse(ledger.validate(after));
    }
    @Test void helperWriteAdvancesSequenceWithoutInvalidatingGeneration() throws Exception {
        CustodyLedger ledger = ledger();
        Lease lease = ledger.acquire("helper", List.of(BLOCK, HAND));
        Receipt before = ledger.receipt(lease);
        ledger.helperWrite(lease, List.of(BLOCK, HAND), () -> true, () -> {
            assertTrue(attempt(ledger, List.of(BLOCK), "native block"));
            assertTrue(attempt(ledger, List.of(HAND), "native equipment"));
        });
        Receipt after = ledger.receipt(lease);
        assertEquals(State.HELD, after.state());
        assertEquals(before.resources(), after.resources());
        assertEquals(2, after.helperWrites());
        assertTrue(after.sequence() > before.sequence());
        assertFalse(ledger.validate(before));
        assertTrue(ledger.validate(after));
    }
    @Test void foreignThreadCannotBorrowHelperPermit() throws Exception {
        CustodyLedger ledger = ledger();
        Lease lease = ledger.acquire("helper", List.of(HAND));
        ledger.helperWrite(lease, List.of(HAND), () -> true, () -> {
            try (ExecutorService worker = Executors.newSingleThreadExecutor()) {
                assertFalse(worker.submit(() -> attempt(ledger, List.of(HAND), "foreign async")).get());
            }
        });
        assertEquals(State.LOST, ledger.receipt(lease).state());
    }
    @Test void reentrantProtectionCallbackCannotInheritWriterProvenance() throws Exception {
        CustodyLedger ledger = ledger();
        Lease lease = ledger.acquire("helper", List.of(PDC));
        AtomicBoolean trustedStack = new AtomicBoolean(true);
        ledger.helperWrite(lease, List.of(PDC), trustedStack::get, () -> {
            assertTrue(attempt(ledger, List.of(PDC), "helper"));
            trustedStack.set(false);
            assertFalse(attempt(ledger, List.of(PDC), "protection callback"));
            trustedStack.set(true);
            attempt(ledger, List.of(PDC), "after callback");
        });
        assertEquals(State.LOST, ledger.receipt(lease).state());
    }
    @Test void writerCheckFailureLosesCustody() throws Exception {
        CustodyLedger ledger = ledger();
        Lease lease = ledger.acquire("helper", List.of(BLOCK));
        ledger.helperWrite(lease, List.of(BLOCK), () -> { throw new IllegalStateException("unavailable"); },
            () -> attempt(ledger, List.of(BLOCK), "write"));
        assertEquals(State.LOST, ledger.receipt(lease).state());
    }
    @Test void commitFailurePoisonsWholeLeaseAndClearsPermit() {
        CustodyLedger ledger = ledger();
        Lease lease = ledger.acquire("helper", List.of(BLOCK, HAND));
        assertThrows(Exception.class, () -> ledger.helperWrite(lease, List.of(BLOCK), () -> true, () -> {
            attempt(ledger, List.of(BLOCK), "block committed");
            throw new Exception("equipment commit failed");
        }));
        assertEquals(State.LOST, ledger.receipt(lease).state());
        Lease next = ledger.acquire("helper", List.of(BLOCK, HAND));
        assertFalse(attempt(ledger, List.of(HAND), "outside commit"));
        assertEquals(State.LOST, ledger.receipt(next).state());
    }
    @Test void releaseAndReacquireCannotProduceABA() {
        CustodyLedger ledger = ledger();
        Lease first = ledger.acquire("helper", List.of(BLOCK));
        Receipt old = ledger.receipt(first);
        ledger.release(first);
        Lease next = ledger.acquire("helper", List.of(BLOCK));
        Receipt fresh = ledger.receipt(next);
        assertNotEquals(old.leaseId(), fresh.leaseId());
        assertTrue(fresh.leaseGeneration() > old.leaseGeneration());
        assertTrue(fresh.resources().getFirst().generation() > old.resources().getFirst().generation());
        assertFalse(ledger.validate(old));
        assertTrue(ledger.validate(fresh));
    }
    @Test void restartAndReceiptTamperingAreRejected() {
        CustodyLedger ledger = ledger();
        Receipt old = ledger.receipt(ledger.acquire("helper", List.of(BLOCK)));
        CustodyLedger restarted = ledger();
        restarted.acquire("helper", List.of(BLOCK));
        assertFalse(restarted.validate(old));
        Receipt forged = new Receipt(old.serverEpoch(), old.leaseId(), "another helper",
            old.leaseGeneration(), old.resources(), old.sequence(), old.helperWrites(),
            old.foreignAttempts(), old.state(), old.reason());
        assertFalse(ledger.validate(forged));
    }
    @Test void losingEnforcementIsIrreversibleWithinServerEpoch() {
        AtomicBoolean live = new AtomicBoolean(true);
        CustodyLedger ledger = new CustodyLedger(live::get, 64);
        Lease lease = ledger.acquire("helper", List.of(BLOCK));
        Receipt receipt = ledger.receipt(lease);
        live.set(false);
        assertFalse(ledger.validate(receipt));
        live.set(true);
        assertFalse(ledger.validate(receipt));
        assertEquals(State.LOST, ledger.receipt(lease).state());
        assertThrows(IllegalStateException.class, () -> ledger.acquire("helper", List.of(BLOCK)));
    }
    @Test void invalidScopesAndNestedOrCrossThreadPermitsAreRejected() throws Exception {
        CustodyLedger ledger = ledger();
        Lease lease = ledger.acquire("helper", List.of(BLOCK));
        assertThrows(IllegalStateException.class,
            () -> ledger.helperWrite(lease, List.of(HAND), () -> true, () -> {}));
        ledger.helperWrite(lease, List.of(BLOCK), () -> true, () -> {
            assertThrows(IllegalStateException.class,
                () -> ledger.helperWrite(lease, List.of(BLOCK), () -> true, () -> {}));
        });
        try (ExecutorService worker = Executors.newSingleThreadExecutor()) {
            assertTrue(worker.submit(() -> {
                try { ledger.helperWrite(lease, List.of(BLOCK), () -> true, () -> {}); return false; }
                catch (IllegalStateException expected) { return true; }
                catch (Exception unexpected) { throw new AssertionError(unexpected); }
            }).get());
        }
    }
    @Test void generationCapacityFailsClosedWithoutEvictingOldGenerations() {
        CustodyLedger ledger = new CustodyLedger(() -> true, 1);
        Lease first = ledger.acquire("helper", List.of(BLOCK));
        ledger.release(first);
        assertThrows(IllegalStateException.class, () -> ledger.acquire("helper", List.of(HAND)));
        assertEquals(2, ledger.receipt(ledger.acquire("helper", List.of(BLOCK))).resources().getFirst().generation());
    }
    @Test void concurrentAcquisitionHasOneWinner() throws Exception {
        CustodyLedger ledger = ledger();
        CountDownLatch ready = new CountDownLatch(2), go = new CountDownLatch(1);
        Callable<Boolean> acquire = () -> {
            ready.countDown(); go.await();
            try { ledger.acquire("helper", List.of(BLOCK, HAND)); return true; }
            catch (IllegalStateException expected) { return false; }
        };
        try (ExecutorService workers = Executors.newFixedThreadPool(2)) {
            Future<Boolean> a = workers.submit(acquire), b = workers.submit(acquire);
            assertTrue(ready.await(2, TimeUnit.SECONDS)); go.countDown();
            assertNotEquals(a.get(), b.get());
        }
    }
    @Test void helperCommitRetainsAdmissionFenceAfterReentrantReleaseAndLoss() throws Exception {
        CustodyLedger ledger = ledger();
        Lease old = ledger.acquire("helper", List.of(BLOCK));
        ledger.helperWrite(old, List.of(BLOCK), () -> true, () -> {
            ledger.release(old);
            assertThrows(IllegalStateException.class, () -> ledger.acquire("new", List.of(BLOCK)));
        });
        Lease next = ledger.acquire("new", List.of(BLOCK));
        assertTrue(ledger.validate(ledger.receipt(next)));
    }
    @Test void caughtNativeFailurePoisonsHelperLeaseAndInFlightReceiptCannotValidate() throws Exception {
        CustodyLedger ledger = ledger();
        Lease lease = ledger.acquire("helper", List.of(BLOCK));
        ledger.helperWrite(lease, List.of(BLOCK), () -> true, () -> {
            CustodyLedger.Write write = ledger.beginWrite(List.of(BLOCK), "native commit");
            assertTrue(write.authorized());
            assertFalse(ledger.validate(ledger.receipt(lease)));
            write.failed();
            assertEquals(State.LOST, ledger.receipt(lease).state());
            assertThrows(IllegalStateException.class, () -> ledger.acquire("replacement", List.of(BLOCK)));
        });
        assertNotNull(ledger.acquire("replacement", List.of(BLOCK)));
    }
}
