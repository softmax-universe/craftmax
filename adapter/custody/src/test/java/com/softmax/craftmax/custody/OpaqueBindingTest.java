package com.softmax.craftmax.custody;

import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

/** A coarse scope must not launder untracked newly published native aliases. */
class OpaqueBindingTest {
    private final Resource resource = new Resource("native", "root");
    @Test void startupScopeBeforeAnyBindingsCanBeFollowedByInitialGraphAdmission() {
        CustodyLedger ledger = new CustodyLedger(() -> true, 32);
        WriteBoundary boundary = new WriteBoundary(ledger, 128);
        try (var ignored = boundary.opaque("class initializer")) {
            assertThrows(IllegalStateException.class, () -> ledger.acquire("helper", List.of(resource)));
        }
        boundary.bind(new Object(), List.of(resource));
        Lease lease = ledger.acquire("helper", List.of(resource));
        assertTrue(ledger.validate(ledger.receipt(lease)));
    }
    @Test void scopeAfterBindingStopsEpochEvenIfNoLeaseIsCurrentlyHeld() {
        for (boolean held : List.of(false, true)) {
            CustodyLedger ledger = new CustodyLedger(() -> true, 32);
            WriteBoundary boundary = new WriteBoundary(ledger, 128);
            boundary.bind(new Object(), List.of(resource));
            Lease lease = held ? ledger.acquire("helper", List.of(resource)) : null;
            try (var ignored = boundary.opaque("late initializer publishes an untracked alias")) {
                if (lease != null) assertEquals(State.LOST, ledger.receipt(lease).state());
            }
            assertThrows(IllegalStateException.class, () -> ledger.acquire("next", List.of(resource)));
        }
    }
    @Test void bindingDuringInitiallyUnboundOpaqueScopeAlsoStopsEpochOnSuccessOrFailure() {
        for (boolean failed : List.of(false, true)) {
            CustodyLedger ledger = new CustodyLedger(() -> true, 32);
            WriteBoundary boundary = new WriteBoundary(ledger, 128);
            var scope = boundary.opaque("initially unbound writer");
            boundary.bind(new Object(), List.of(resource));
            assertThrows(IllegalStateException.class, () -> ledger.acquire("helper", List.of(resource)));
            if (failed) scope.failed(); else scope.close();
            assertThrows(IllegalStateException.class, () -> ledger.acquire("next", List.of(resource)));
        }
    }
}
