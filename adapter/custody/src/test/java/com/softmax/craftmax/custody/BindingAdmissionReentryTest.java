package com.softmax.craftmax.custody;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

/** Adversarial trusted-reader initialization, separate from resource qualification. */
class BindingAdmissionReentryTest {
    private final Resource a=new Resource("cell","a"), b=new Resource("cell","b");
    @Test void predicateMutationOfCallerCollectionDoesNotChangeQualifiedSnapshot() {
        List<Resource> caller=new ArrayList<>(List.of(a));
        AtomicReference<Set<Resource>> observed=new AtomicReference<>();
        var ledger=new CustodyLedger(()->true,exact->{observed.set(exact);caller.clear();caller.add(b);return true;},8);
        var receipt=ledger.receipt(ledger.acquire("h",caller));
        assertEquals(List.of(a),receipt.resources().stream().map(Version::resource).toList());
        assertEquals(Set.of(a),observed.get());
        assertThrows(UnsupportedOperationException.class,()->observed.get().add(b));
    }
    @Test void reentrantOverlappingAcquireCannotPublishSecondGrant() {
        AtomicReference<CustodyLedger> ref=new AtomicReference<>(); AtomicReference<Lease> nested=new AtomicReference<>();
        AtomicBoolean first=new AtomicBoolean(true);
        var ledger=new CustodyLedger(()->true,r->{if(first.getAndSet(false))nested.set(ref.get().acquire("inner",r));return true;},8);ref.set(ledger);
        assertThrows(IllegalStateException.class,()->ledger.acquire("outer",List.of(a)));
        assertTrue(ledger.validate(ledger.receipt(nested.get())));
        assertEquals(1,ledger.receipt(nested.get()).leaseGeneration());
    }
    @Test void reentrantDisjointAcquireRechecksGenerationCapacity() {
        AtomicReference<CustodyLedger> ref=new AtomicReference<>(); AtomicBoolean first=new AtomicBoolean(true);
        var ledger=new CustodyLedger(()->true,r->{if(first.getAndSet(false))ref.get().acquire("inner",List.of(b));return true;},1);ref.set(ledger);
        assertEquals("custody generation table full; refusing admission",assertThrows(IllegalStateException.class,()->ledger.acquire("outer",List.of(a))).getMessage());
    }
    @Test void completedInitializationWriteDoesNotPoisonEpoch() {
        AtomicReference<CustodyLedger> ref=new AtomicReference<>();
        var ledger=new CustodyLedger(()->true,r->{try(var write=ref.get().beginWrite(Set.of(),"init")){}return true;},8);ref.set(ledger);
        assertTrue(ledger.validate(ledger.receipt(ledger.acquire("h",List.of(a)))));
    }
    @Test void realEnforcementLossDuringPredicateStillFencesEpoch() {
        AtomicBoolean live=new AtomicBoolean(true);
        var ledger=new CustodyLedger(live::get,r->{live.set(false);return true;},8);
        assertThrows(IllegalStateException.class,()->ledger.acquire("h",List.of(a)));
        live.set(true);assertThrows(IllegalStateException.class,ledger::requireQuiescent);
    }
    @Test void concurrentNativeWriteCannotCrossAdmissionPublication() throws Exception {
        var entered=new CountDownLatch(1);var release=new CountDownLatch(1);var writeAttempted=new CountDownLatch(1);
        var ledger=new CustodyLedger(()->true,r->{
            entered.countDown();
            try { assertTrue(release.await(5,TimeUnit.SECONDS)); }
            catch(InterruptedException e) { Thread.currentThread().interrupt();throw new IllegalStateException(e); }
            return true;
        },8);
        var pool=Executors.newFixedThreadPool(2);
        try {
            var leaseFuture=pool.submit(()->ledger.acquire("h",List.of(a)));
            assertTrue(entered.await(5,TimeUnit.SECONDS));
            var writeFuture=pool.submit(()->{writeAttempted.countDown();try(var w=ledger.beginWrite(Set.of(a),"concurrent")){}return true;});
            assertTrue(writeAttempted.await(5,TimeUnit.SECONDS));assertFalse(writeFuture.isDone());
            release.countDown();var lease=leaseFuture.get(5,TimeUnit.SECONDS);assertTrue(writeFuture.get(5,TimeUnit.SECONDS));
            assertEquals(State.LOST,ledger.receipt(lease).state());
        } finally { release.countDown();pool.shutdownNow(); }
    }
}
