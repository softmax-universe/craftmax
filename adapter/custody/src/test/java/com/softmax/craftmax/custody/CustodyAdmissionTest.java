package com.softmax.craftmax.custody;

import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

/** Modeled binder transaction tests on a sealed production-mode ledger. These
 * do NOT qualify Paper layouts or MonitorRuntime's refusing production profile. */
class CustodyAdmissionTest {
    final Object helper=new Object();
    final byte[] storage={1};
    final Resource resource=new Resource("modeled-native","region/inventory");
    final CustodyLedger ledger=CustodyLedger.production(()->true,ignored->true,32);
    final WriteBoundary boundary=new WriteBoundary(ledger,128);
    final CustodyAdmission admission=new CustodyAdmission(ledger,boundary);
    final NativeGraph graph=new NativeGraph(value->{
        if(value.getClass()!=byte[].class) throw new IllegalArgumentException("unknown layout");
        return List.of();
    },16,32);
    CustodyAdmission.Resolved read() {
        return new CustodyAdmission.Resolved(new BindingPlan(List.of(
            new BindingPlan.Storage(storage,Set.of(resource),graph)),List.of()),()->true);
    }
    CustodySession begin() { return admission.begin(helper,this::read); }

    @Test void atomicAdmissionInstallsOriginalSessionAndPublicIssuanceStaysSealed() throws Exception {
        assertThrows(IllegalStateException.class,()->ledger.acquire("forged",List.of(resource)));
        CustodySession session=begin();Receipt original=session.expected();
        assertSame(session,SessionBindings.find(helper));assertTrue(session.resume(original));
        session.commit(original,()->{
            try(var write=boundary.before(storage,null,"modeled exact native commit")) { storage[0]=2; }
        });
        assertFalse(session.resume(original));assertTrue(session.resume(session.expected()));
        assertEquals(2,storage[0]);admission.close(helper);
    }
    @Test void foreignIdenticalAttemptLosesBeforeMutationAndNeverRefreshesObservation() {
        CustodySession session=begin();Receipt original=session.expected();
        try(var write=boundary.before(storage,null,"modeled identical replacement")) {
            assertFalse(session.resume(original),"loss must precede the identical assignment");storage[0]=storage[0];
        }
        assertSame(original,session.expected());assertFalse(ledger.validate(original));
        assertThrows(IllegalStateException.class,()->session.commit(original,()->fail("stale mutation ran")));
        admission.close(helper);
    }
    @Test void explicitSuccessorClosesPriorMappingAndAdvancesEveryGeneration() {
        CustodySession old=begin();Receipt original=old.expected();
        CustodySession next=begin();Receipt current=next.expected();
        assertSame(next,SessionBindings.find(helper));assertFalse(old.resume(original));assertFalse(next.resume(original));
        assertTrue(current.leaseGeneration()>original.leaseGeneration());
        assertTrue(current.resources().getFirst().generation()>original.resources().getFirst().generation());
        assertTrue(next.resume(current));admission.close(helper);
    }
    @Test void failedSuccessorRetainsClosedMappingAndDoesNotPublishAnyNewStorage() {
        CustodySession old=begin();Receipt original=old.expected();int objects=boundary.boundObjects();
        assertThrows(IllegalArgumentException.class,()->admission.begin(helper,()->{
            throw new IllegalArgumentException("unsupported ordinary component");
        }));
        assertSame(old,SessionBindings.find(helper));assertFalse(old.resume(original));assertEquals(objects,boundary.boundObjects());
        CustodySession fresh=begin();assertTrue(fresh.resume(fresh.expected()));admission.close(helper);
    }
    @Test void initialReaderFailurePublishesNeitherSessionNorBinding() {
        assertThrows(IllegalArgumentException.class,()->admission.begin(helper,()->{throw new IllegalArgumentException("bad native identity");}));
        assertNull(SessionBindings.find(helper));assertEquals(0,boundary.boundObjects());
        CustodySession valid=begin();assertTrue(valid.resume(valid.expected()));admission.close(helper);
    }
    @Test void unsupportedProductionCoverageCannotBeEnabledByTheOrchestrator() {
        CustodyLedger unqualified=CustodyLedger.production(()->true,ignored->false,32);
        WriteBoundary b=new WriteBoundary(unqualified,128);CustodyAdmission service=new CustodyAdmission(unqualified,b);
        assertThrows(IllegalStateException.class,()->service.begin(helper,this::read));
        assertNull(SessionBindings.find(helper));assertEquals(0,b.boundObjects());
        assertFalse(MonitorRuntime.beginInstruction(new Object()));
    }
    @Test void unsupportedDescendantAndCapacityRefuseWithoutPartialBindings() {
        NativeGraph unsupported=new NativeGraph(value->{throw new IllegalArgumentException("unknown publication");},16,32);
        assertThrows(IllegalArgumentException.class,()->admission.begin(helper,()->new CustodyAdmission.Resolved(
            new BindingPlan(List.of(new BindingPlan.Storage(storage,Set.of(resource),unsupported)),List.of()),()->true)));
        assertNull(SessionBindings.find(helper));assertEquals(0,boundary.boundObjects());
        WriteBoundary tiny=new WriteBoundary(ledger,1);CustodyAdmission small=new CustodyAdmission(ledger,tiny);
        BindingPlan tooLarge=new BindingPlan(List.of(new BindingPlan.Storage(storage,Set.of(resource),graph),
            new BindingPlan.Storage(new byte[]{2},Set.of(resource),graph)),List.of());
        assertThrows(IllegalStateException.class,()->small.begin(helper,()->new CustodyAdmission.Resolved(tooLarge,()->true)));
        assertEquals(0,tiny.boundObjects());assertNull(SessionBindings.find(helper));
    }
    @Test void inflightUnboundWriteCannotBeBlessedByAdmission() {
        try(var write=boundary.before(new byte[]{3},null,"pre-admission alias")) {
            assertThrows(IllegalStateException.class,this::begin);
            assertNull(SessionBindings.find(helper));assertEquals(0,boundary.boundObjects());
        }
        begin();admission.close(helper);
    }
    @Test void completedReentrantWriteRejectsStalePlan() {
        assertThrows(IllegalStateException.class,()->admission.begin(helper,()->{
            try(var write=boundary.before(new byte[]{4},null,"reader side effect")) {}
            return read();
        }));
        assertNull(SessionBindings.find(helper));assertEquals(0,boundary.boundObjects());
    }
    @Test void reentrantSameHelperAdmissionAndCloseAreDeniedAndGateIsReleased() {
        CustodySession session=admission.begin(helper,()->{
            assertThrows(IllegalStateException.class,this::begin);
            assertThrows(IllegalStateException.class,()->admission.close(helper));return read();
        });
        assertTrue(session.resume(session.expected()));begin();admission.close(helper);
    }
    @Test void registryReplacementDuringReadRefusesBeforeBindingAndCandidateLeak() {
        AtomicReference<CustodySession> intruder=new AtomicReference<>();
        Resource other=new Resource("modeled-native","other");
        assertThrows(IllegalStateException.class,()->admission.begin(helper,()->{
            Lease lease=boundary.bindAndAcquire("intruder",new BindingPlan(List.of(
                new BindingPlan.Storage(new byte[]{5},Set.of(other),graph)),List.of()));
            CustodySession session=new CustodySession(helper,ledger,lease,Set.of(other),()->true);
            SessionBindings.install(helper,session);intruder.set(session);return read();
        }));
        assertSame(intruder.get(),SessionBindings.find(helper));assertTrue(intruder.get().resume(intruder.get().expected()));
        admission.close(helper);
        // No candidate lease on resource leaked from the refused outer transaction.
        begin();admission.close(helper);
    }
    @Test void unassociatedSuccessorClosesOldSessionWithoutGrantingDelayedActionsNewAuthority() {
        CustodySession old=admission.beginFirst(helper,this::read);Receipt original=old.expected();
        AtomicInteger reads=new AtomicInteger();
        assertThrows(IllegalStateException.class,()->admission.beginFirst(helper,()->{reads.incrementAndGet();return read();}));
        assertEquals(0,reads.get());assertSame(old,SessionBindings.find(helper));assertFalse(old.resume(original));
        assertThrows(IllegalStateException.class,()->old.commit(original,()->fail("delayed action ran")));
    }
    @Test void unrelatedIdentityWritesDoNotInvalidateOriginalObservation() {
        CustodySession session=begin();Receipt original=session.expected();
        try(var write=boundary.before(new byte[]{8},null,"unrelated write")) {}
        assertTrue(session.resume(original));admission.close(helper);assertSame(session,SessionBindings.find(helper));
    }
    @Test void wrongThreadCannotReplaceOrCloseOriginalSession() throws Exception {
        CustodySession old=begin();Receipt original=old.expected();AtomicReference<Throwable> failure=new AtomicReference<>();
        Thread thread=new Thread(()->{try {begin();}catch(Throwable problem){failure.set(problem);}});
        thread.start();thread.join(5000);assertFalse(thread.isAlive());assertInstanceOf(IllegalStateException.class,failure.get());
        assertSame(old,SessionBindings.find(helper));assertTrue(old.resume(original));admission.close(helper);
    }
}
