package com.softmax.craftmax.custody;

import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

/** TEST-ledger lifecycle, not production/native admission qualification. */
class InstructionLifecycleTest {
    private final Object helper = new String("helper");
    private final CustodyLedger ledger = new CustodyLedger(()->true,32);
    private final Resource resource = new Resource("test","instruction");
    private CustodySession session(Object owner, CustodyLedger source, Resource target) {
        Lease lease = source.acquire("owner",List.of(target));
        return new CustodySession(owner,source,lease,List.of(target),()->true);
    }
    private CustodySession original() {
        CustodySession original = session(helper,ledger,resource);
        SessionBindings.install(helper,original); return original;
    }
    private CustodySession next() { return session(helper,ledger,resource); }
    private void unchanged(CustodySession expected) { assertSame(expected,SessionBindings.find(helper)); }

    @Test void explicitClosedInstructionAllowsFreshGenerationWithoutRefreshingOldSession() throws Exception {
        CustodySession old = original(); Receipt receipt = old.expected(); old.close();
        unchanged(old); assertFalse(old.resume(receipt));
        CustodySession next = next(); Receipt fresh = next.expected();
        assertTrue(fresh.leaseGeneration()>receipt.leaseGeneration());
        assertTrue(fresh.resources().getFirst().generation()>receipt.resources().getFirst().generation());
        SessionBindings.advanceInstruction(helper,old,next); unchanged(next);
        assertSame(receipt,old.expected()); assertFalse(old.resume(receipt)); assertFalse(old.resume(fresh));
        assertFalse(next.resume(receipt)); assertTrue(next.resume(fresh));
        assertThrows(IllegalStateException.class,()->old.commit(receipt,()->fail("old mutation ran")));
        next.commit(fresh,()->{}); assertTrue(next.resume(next.expected()));
    }
    @Test void livePriorInstructionCannotBeImplicitlyClosedByPublication() {
        CustodySession old = original(); Receipt receipt = old.expected();
        CustodySession next = session(helper,ledger,new Resource("test","different-region"));
        assertThrows(IllegalStateException.class,()->SessionBindings.advanceInstruction(helper,old,next));
        unchanged(old); assertTrue(old.resume(receipt)); assertTrue(next.resume(next.expected()));
        old.close(); next.close();
    }
    @Test void lostInstructionStillRequiresAnExplicitClose() {
        CustodySession old = original();
        try (var write = ledger.beginWrite(List.of(resource),"foreign-identical")) {}
        CustodySession next = next();
        assertFalse(old.resume(old.expected()));
        assertThrows(IllegalStateException.class,()->SessionBindings.advanceInstruction(helper,old,next));
        unchanged(old); old.close(); SessionBindings.advanceInstruction(helper,old,next); unchanged(next);
        next.close();
    }
    @Test void equalHelperIdentityCannotAdvanceTheOriginalMapping() {
        CustodySession old = original(); old.close(); CustodySession next = next();
        assertThrows(IllegalArgumentException.class,()->SessionBindings.advanceInstruction(new String("helper"),old,next));
        unchanged(old); assertNull(SessionBindings.find(new String("helper"))); next.close();
    }
    @Test void anotherHelperAndAnotherServerNeverBecomeASuccessor() {
        CustodySession old = original(); old.close();
        CustodySession otherHelper = session(new Object(),ledger,resource);
        assertThrows(IllegalArgumentException.class,()->SessionBindings.advanceInstruction(helper,old,otherHelper));
        unchanged(old); otherHelper.close();
        CustodySession otherServer = session(helper,new CustodyLedger(()->true,32),resource);
        assertThrows(IllegalArgumentException.class,()->SessionBindings.advanceInstruction(helper,old,otherServer));
        unchanged(old); otherServer.close();
    }
    @Test void closedOrLostCandidateNeverReplacesTerminalOldMapping() {
        CustodySession old = original(); old.close(); CustodySession next = next(); next.close();
        assertThrows(IllegalStateException.class,()->SessionBindings.advanceInstruction(helper,old,next)); unchanged(old);
        CustodySession lost = next();
        try (var write = ledger.beginWrite(List.of(resource),"foreign-identical")) {}
        assertThrows(IllegalStateException.class,()->SessionBindings.advanceInstruction(helper,old,lost)); unchanged(old);
        lost.close();
    }
    @Test void staleCandidateCannotBlessAnInterveningHelperCommit() throws Exception {
        CustodySession old = original(); old.close();
        Lease lease = ledger.acquire("owner",List.of(resource));
        CustodySession next = new CustodySession(helper,ledger,lease,List.of(resource),()->true);
        ledger.helperWrite(lease,next.expected(),List.of(resource),()->true,()->{});
        assertThrows(IllegalStateException.class,()->SessionBindings.advanceInstruction(helper,old,next)); unchanged(old);
        next.close();
    }
    @Test void selfReplacementAndGenerationRollbackAreDenied() {
        CustodySession old = original(); old.close(); CustodySession next = next();
        assertThrows(IllegalArgumentException.class,()->SessionBindings.advanceInstruction(helper,old,old)); unchanged(old);
        SessionBindings.advanceInstruction(helper,old,next); next.close();
        assertThrows(IllegalStateException.class,()->SessionBindings.advanceInstruction(helper,next,old)); unchanged(next);
    }
    @Test void compareAndPublishRejectsAnObsoletePriorMapping() {
        CustodySession old = original(); old.close(); CustodySession next = next();
        SessionBindings.advanceInstruction(helper,old,next); next.close(); CustodySession third = next();
        assertThrows(IllegalStateException.class,()->SessionBindings.advanceInstruction(helper,old,third)); unchanged(next);
        SessionBindings.advanceInstruction(helper,next,third); unchanged(third); third.close();
    }
    @Test void wrongThreadCannotPublishEvenAnOtherwiseValidFreshCandidate() throws Exception {
        CustodySession old = original(); old.close(); CustodySession next = next();
        AtomicReference<Throwable> failure = new AtomicReference<>();
        Thread worker = new Thread(()->{
            try { SessionBindings.advanceInstruction(helper,old,next); }
            catch (Throwable refused) { failure.set(refused); }
        });
        worker.start(); worker.join(5000); assertFalse(worker.isAlive());
        assertInstanceOf(IllegalStateException.class,failure.get()); unchanged(old);
        SessionBindings.advanceInstruction(helper,old,next); unchanged(next); next.close();
    }
    @Test void unpublishedOrWrongThreadCandidateCannotAdvanceCurrentInstruction() throws Exception {
        CustodySession old = original(); old.close();
        AtomicReference<CustodySession> candidate = new AtomicReference<>();
        Thread worker = new Thread(()->candidate.set(next())); worker.start(); worker.join(5000);
        assertFalse(worker.isAlive());
        assertThrows(IllegalArgumentException.class,()->SessionBindings.advanceInstruction(helper,old,candidate.get()));
        unchanged(old); candidate.get().retire();
        CustodySession unregistered = next(); unregistered.close();
        CustodySession fresh = next();
        assertThrows(IllegalStateException.class,()->SessionBindings.advanceInstruction(helper,unregistered,fresh));
        unchanged(old); fresh.close();
    }
}
