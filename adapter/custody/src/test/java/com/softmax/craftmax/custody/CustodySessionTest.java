package com.softmax.craftmax.custody;

import java.util.*;
import java.util.concurrent.atomic.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

class CustodySessionTest {
    private final AtomicBoolean healthy = new AtomicBoolean(true), writer = new AtomicBoolean(true);
    private final CustodyLedger ledger = new CustodyLedger(healthy::get, 16);
    private final Resource resource = new Resource("inventory", "original-helper");
    private final WriteBoundary boundary = new WriteBoundary(ledger, 32);
    private final Object storage = new Object();
    private Lease lease;
    private final Object helper = new String("helper");
    private CustodySession open() {
        boundary.bind(storage, List.of(resource));
        lease = ledger.acquire("original-owner", List.of(resource));
        return new CustodySession(helper, ledger, lease, List.of(resource), writer::get);
    }
    private void store() { boundary.before(storage, null, "identical/native/store").close(); }

    @Test void exactObservationResumesAndPrivateCommitAdvancesIt() throws Exception {
        CustodySession session=open(); Receipt original=session.expected();
        assertTrue(session.resume(original)); assertFalse(session.resume(null));
        Receipt next=session.commit(original,this::store);
        assertTrue(next.sequence()>original.sequence()); assertEquals(1,next.helperWrites());
        assertTrue(session.resume(next)); assertFalse(session.resume(original));
        assertThrows(IllegalStateException.class,()->session.commit(original,()->fail("stale mutation ran")));
        assertTrue(session.resume(next));
    }
    @Test void noOpCompletionAlsoConsumesTheObservation() throws Exception {
        CustodySession session=open(); Receipt original=session.expected();
        Receipt next=session.commit(original,()->{});
        assertEquals(0,next.helperWrites()); assertTrue(next.sequence()>original.sequence());
        assertFalse(session.resume(original)); assertTrue(session.resume(next));
    }
    @Test void identicalForeignWritePermanentlyLosesOriginalObservation() {
        CustodySession session=open(); Receipt original=session.expected(); store();
        assertFalse(session.resume(original)); assertSame(original,session.expected());
        assertThrows(IllegalStateException.class,()->session.commit(original,()->fail("lost mutation ran")));
        assertEquals(State.LOST,ledger.receipt(lease).state());
    }
    @Test void callbackCannotInheritTheConfiguredNativeWriter() {
        CustodySession session=open(); Receipt original=session.expected(); writer.set(false);
        assertThrows(IllegalStateException.class,()->session.commit(original,this::store));
        assertFalse(session.resume(original)); assertEquals(1,ledger.receipt(lease).foreignAttempts());
    }
    @Test void cannotRefreshFromAnInterveningWriterEvenWithItsFreshReceipt() throws Exception {
        CustodySession session=open(); Receipt original=session.expected();
        ledger.helperWrite(lease,original,List.of(resource),writer::get,this::store);
        Receipt latest=ledger.receipt(lease); assertTrue(ledger.validate(latest));
        assertFalse(session.resume(original)); assertFalse(session.resume(latest));
        assertSame(original,session.expected());
    }
    @Test void restartAndGenerationReacquisitionDoNotRefreshASession() {
        CustodySession session=open(); Receipt old=session.expected(); session.close();
        Lease replacement=ledger.acquire("original-owner",List.of(resource));
        Receipt next=ledger.receipt(replacement);
        assertTrue(next.leaseGeneration()>old.leaseGeneration());
        assertFalse(session.resume(old)); assertFalse(session.resume(next));
        CustodyLedger other=new CustodyLedger(()->true,16);
        Receipt foreign=other.receipt(other.acquire("original-owner",List.of(resource)));
        assertFalse(session.resume(foreign));
    }
    @Test void failureConsumesWithoutRefreshingOrRetrying() {
        CustodySession session=open(); Receipt original=session.expected();
        assertThrows(IllegalArgumentException.class,()->session.commit(original,()->{throw new IllegalArgumentException("native failure");}));
        assertSame(original,session.expected()); assertFalse(session.resume(original));
        assertEquals(State.LOST,ledger.receipt(lease).state());
    }
    @Test void reentrantResumeAndCommitAreDeniedBeforeNestedMutation() throws Exception {
        CustodySession session=open(); Receipt original=session.expected();
        session.commit(original,()->{
            assertFalse(session.resume(original));
            assertThrows(IllegalStateException.class,()->session.commit(original,()->fail("reentrant mutation ran")));
            store();
        });
        assertTrue(session.resume(session.expected()));
    }
    @Test void wrongThreadAndCoverageLossDenyResume() throws Exception {
        CustodySession session=open(); Receipt original=session.expected(); AtomicBoolean allowed=new AtomicBoolean(true);
        Thread foreign=new Thread(()->allowed.set(session.resume(original))); foreign.start(); foreign.join();
        assertFalse(allowed.get()); assertTrue(session.resume(original));
        healthy.set(false); assertFalse(session.resume(original));
    }
    @Test void sessionRequiresTheCompleteLeaseResourceSet() {
        open();
        assertThrows(IllegalArgumentException.class,()->new CustodySession(helper,ledger,lease,List.of(),writer::get));
        assertThrows(IllegalArgumentException.class,()->new CustodySession(helper,ledger,lease,List.of(new Resource("other","other")),writer::get));
    }
    @Test void originalIdentityBindingCannotBeReplacedByAnEqualObject() {
        Object equal=new String("helper");
        CustodySession session=open(); SessionBindings.install(helper,session);
        assertSame(session,MonitorRuntime.session(helper)); assertNull(MonitorRuntime.session(equal));
        assertThrows(IllegalStateException.class,()->SessionBindings.install(helper,session));
        session.close(); assertFalse(MonitorRuntime.session(helper).resume(session.expected()));
    }
    @Test void sessionCannotBeInstalledForAnotherHelper() {
        CustodySession session=open();
        assertThrows(IllegalArgumentException.class,()->SessionBindings.install(new String("helper"),session));
        SessionBindings.install(helper,session);
        assertThrows(IllegalArgumentException.class,()->SessionBindings.install(new Object(),session));
        assertSame(session,SessionBindings.find(helper));
    }
    @Test void enqueuedRetiredIdentityReleasesItsLeaseWithoutAllowingEqualIdentityRebinding() throws Exception {
        CustodySession session=open(); Receipt original=session.expected(); SessionBindings.install(helper,session);
        var field=SessionBindings.class.getDeclaredField("sessions"); field.setAccessible(true);
        Map<?,?> map=(Map<?,?>)field.get(null);
        java.lang.ref.Reference<?> originalKey;
        synchronized(map) {
            originalKey=(java.lang.ref.Reference<?>)map.keySet().stream()
                .filter(k->((java.lang.ref.Reference<?>)k).get()==helper).findFirst().orElseThrow();
        }
        // Deterministically exercise queue cleanup; do not depend on GC timing.
        originalKey.clear(); assertTrue(originalKey.enqueue());
        assertNull(SessionBindings.find(new Object()));
        assertEquals(State.RELEASED,ledger.receipt(lease).state());
        assertFalse(session.resume(original));
        assertThrows(IllegalArgumentException.class,()->SessionBindings.install(new String("helper"),session));
    }
}
