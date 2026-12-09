package com.softmax.craftmax.custody;

import java.util.List;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

/** Deterministic interleaving: a binder attaches an already-held resource after
 * an unbound write passed admission but before its native store completes. */
class FinalReviewBindingRaceTest {
    @Test void lateBindingMustNotRestoreAnUnchangedHeldReceiptAfterForeignStore() {
        CustodyLedger ledger = new CustodyLedger(() -> true, 8);
        WriteBoundary boundary = new WriteBoundary(ledger, 8);
        Resource resource = new Resource("final-review", "late-bound");
        boundary.bind(new Object(), List.of(resource));
        Lease lease = ledger.acquire("helper", List.of(resource));
        Receipt receipt = ledger.receipt(lease);
        int[] lateStorage = {0};

        CustodyLedger.Write pending = boundary.before(lateStorage, null, "foreign late store");
        assertFalse(ledger.validate(receipt), "global barrier hides receipts while in flight");
        boundary.bind(lateStorage, List.of(resource));
        lateStorage[0] = 1; // exact native mutation after its pre-write admission
        pending.close();

        assertEquals(1, lateStorage[0]);
        assertFalse(ledger.validate(receipt),
            "foreign write to storage bound before completion must permanently invalidate custody");
    }
    @Test void helperReferencePropagationCannotLaunderAnAlreadyAdmittedUnboundWrite() throws Exception {
        CustodyLedger ledger = new CustodyLedger(() -> true, 8);
        WriteBoundary boundary = new WriteBoundary(ledger, 8);
        Resource resource = new Resource("final-review", "late-reference");
        Object root = new Object(); int[] alias = {0};
        boundary.bind(root, List.of(resource));
        Lease lease = ledger.acquire("helper", List.of(resource));
        CustodyLedger.Write foreign = boundary.before(alias, null, "already admitted foreign write");
        ledger.helperWrite(lease, List.of(resource), () -> true, () -> {
            try (CustodyLedger.Write assignment = boundary.before(root, alias, "helper publishes alias")) {
                assertEquals(State.LOST, ledger.receipt(lease).state());
            }
        });
        alias[0] = 1; foreign.close();
        assertFalse(ledger.validate(ledger.receipt(lease)));
        assertNotNull(ledger.acquire("next", List.of(resource)));
    }
}
