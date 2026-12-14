package com.softmax.craftmax.custody;

import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;
import java.util.*;
import java.util.concurrent.atomic.*;
import org.junit.jupiter.api.Test;

/** Admission completeness is not enforcement liveness or a revocation API. */
class BindingAdmissionTest {
    private static final Resource CELL=new Resource("cell","world:0:70:0");
    private static final Resource HAND=new Resource("equipment","helper:hand");
    @Test void unqualifiedStartupAttemptsDoNotPoisonEnforcementOrConsumeGenerations() {
        AtomicBoolean qualified=new AtomicBoolean(false);
        CustodyLedger ledger=new CustodyLedger(()->true,ignored->qualified.get(),1);
        try(var write=ledger.beginWrite(Set.of(),"ordinary startup store")) {}
        assertEquals("native resource binding is not qualified",assertThrows(IllegalStateException.class,
            ()->ledger.acquire("helper",List.of(HAND))).getMessage());
        ledger.requireQuiescent(); // enforcement is still live
        qualified.set(true);
        Lease lease=ledger.acquire("helper",List.of(CELL));
        Receipt receipt=ledger.receipt(lease);
        assertEquals(1,receipt.leaseGeneration()); assertEquals(1,receipt.resources().getFirst().generation());
        assertTrue(ledger.validate(receipt));
    }
    @Test void qualificationSeesAnImmutableWholeResourceSetUnderTheLedgerLock() {
        Set<Resource> complete=Set.of(CELL,HAND);
        AtomicReference<CustodyLedger> ref=new AtomicReference<>();
        CustodyLedger ledger=new CustodyLedger(()->true,resources->{
            assertTrue(Thread.holdsLock(ref.get()));
            assertThrows(UnsupportedOperationException.class,resources::clear);
            return resources.equals(complete);
        },8); ref.set(ledger);
        assertThrows(IllegalStateException.class,()->ledger.acquire("helper",List.of(CELL)));
        assertThrows(IllegalStateException.class,()->ledger.acquire("helper",List.of(HAND)));
        Lease lease=ledger.acquire("helper",List.of(HAND,CELL));
        assertEquals(2,ledger.receipt(lease).resources().size());
        assertTrue(ledger.validate(ledger.receipt(lease)));
    }
    @Test void qualificationExceptionsDenyWithoutPublishingAnything() {
        AtomicBoolean fail=new AtomicBoolean(true);
        RuntimeException failure=new IllegalArgumentException("native root unsupported");
        CustodyLedger ledger=new CustodyLedger(()->true,resources->{if(fail.get())throw failure;return true;},1);
        assertSame(failure,assertThrows(IllegalStateException.class,()->ledger.acquire("helper",List.of(HAND))).getCause());
        ledger.requireQuiescent(); fail.set(false);
        Receipt receipt=ledger.receipt(ledger.acquire("helper",List.of(CELL)));
        assertEquals(1,receipt.leaseGeneration()); assertTrue(ledger.validate(receipt));
    }
    @Test void qualificationErrorAlsoCannotPublishAGrant() {
        AtomicBoolean fail=new AtomicBoolean(true);
        CustodyLedger ledger=new CustodyLedger(()->true,resources->{if(fail.get())throw new AssertionError("layout");return true;},1);
        assertInstanceOf(AssertionError.class,assertThrows(IllegalStateException.class,()->ledger.acquire("helper",List.of(CELL))).getCause());
        fail.set(false); assertTrue(ledger.validate(ledger.receipt(ledger.acquire("helper",List.of(CELL)))));
    }
    @Test void lossOfActualEnforcementStillPermanentlyFencesTheEpoch() {
        AtomicBoolean live=new AtomicBoolean(true);
        CustodyLedger ledger=new CustodyLedger(live::get,ignored->true,8);
        Lease lease=ledger.acquire("helper",List.of(CELL)); Receipt receipt=ledger.receipt(lease);
        live.set(false); assertFalse(ledger.validate(receipt));
        assertEquals(State.LOST,ledger.receipt(lease).state());
        live.set(true);
        assertThrows(IllegalStateException.class,()->ledger.acquire("helper",List.of(CELL)));
        assertFalse(ledger.validate(receipt));
    }
    @Test void admissionPredicateIsNotAnExistingLeaseRevocationSwitch() {
        AtomicBoolean qualified=new AtomicBoolean(true);
        CustodyLedger ledger=new CustodyLedger(()->true,ignored->qualified.get(),8);
        Lease lease=ledger.acquire("helper",List.of(CELL)); Receipt receipt=ledger.receipt(lease);
        qualified.set(false);
        assertThrows(IllegalStateException.class,()->ledger.acquire("other",List.of(HAND)));
        assertTrue(ledger.validate(receipt));
        ledger.stop("binding coverage lost"); // mandatory synchronous revocation path
        assertFalse(ledger.validate(receipt));
    }
    @Test void reentrantQualificationCannotPublishAcrossAStartedNativeWrite() {
        AtomicReference<CustodyLedger> ref=new AtomicReference<>();
        AtomicReference<CustodyLedger.Write> pending=new AtomicReference<>();
        AtomicBoolean start=new AtomicBoolean(true);
        CustodyLedger ledger=new CustodyLedger(()->true,resources->{
            if(start.getAndSet(false))pending.set(ref.get().beginWrite(Set.of(),"reader initialization"));
            return true;
        },8); ref.set(ledger);
        assertThrows(IllegalStateException.class,()->ledger.acquire("helper",List.of(CELL)));
        pending.get().close();
        Receipt receipt=ledger.receipt(ledger.acquire("helper",List.of(CELL)));
        assertEquals(1,receipt.leaseGeneration()); assertTrue(ledger.validate(receipt));
    }
    @Test void reentrantQualificationCannotPublishAfterStoppingEnforcement() {
        AtomicReference<CustodyLedger> ref=new AtomicReference<>();
        CustodyLedger ledger=new CustodyLedger(()->true,resources->{ref.get().stop("native initialization failed");return true;},8);
        ref.set(ledger);
        assertThrows(IllegalStateException.class,()->ledger.acquire("helper",List.of(CELL)));
        assertThrows(IllegalStateException.class,ledger::requireQuiescent);
    }
}
