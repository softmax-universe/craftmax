package com.softmax.craftmax.custody;

import java.util.*;
import java.util.function.Supplier;
import com.softmax.craftmax.custody.CustodyLedger.*;

/** Binder-side instruction transaction. Not a qualification certificate: the
 * production ledger still independently checks complete native coverage.
 * Readers and writer policies are supplied ONLY by the native binder, never by
 * the public monitor facade. Acquisition publishes the whole native plan once;
 * session publication may only expose that original, still-valid observation. */
final class CustodyAdmission {
    record Resolved(BindingPlan plan, WriterCheck writer) {
        Resolved { Objects.requireNonNull(plan); Objects.requireNonNull(writer); }
    }
    private final CustodyLedger ledger;
    private final WriteBoundary boundary;
    private final Set<Object> admitting=Collections.newSetFromMap(new IdentityHashMap<>());

    CustodyAdmission(CustodyLedger ledger,WriteBoundary boundary) {
        this.ledger=Objects.requireNonNull(ledger);this.boundary=Objects.requireNonNull(boundary);
    }
    /** EXPLICIT new instruction, never a reconnect/receipt refresh. Failure
     * retains the terminal prior mapping; every unpublished candidate is released.
     * Do not hold the ledger lock while closing a session: commit uses the
     * opposite session->ledger order. The short identity gate takes neither. */
    CustodySession beginFirst(Object helper,Supplier<Resolved> reader) { return begin(helper,reader,false); }
    CustodySession begin(Object helper,Supplier<Resolved> reader) { return begin(helper,reader,true); }
    private CustodySession begin(Object helper,Supplier<Resolved> reader,boolean successorAssociated) {
        Objects.requireNonNull(reader);enter(helper);
        Lease lease=null;
        try {
            CustodySession previous=SessionBindings.find(helper);
            if(previous!=null) {
                previous.close();
                if(!successorAssociated) throw new IllegalStateException("successor action/instruction association is unavailable");
            }
            Resolved[] resolved=new Resolved[1];
            lease=boundary.bindAndAcquire("native-helper",()->{
                Resolved value=Objects.requireNonNull(reader.get(),"native admission result");
                // A no-cleanup registry read cannot retire another session while
                // bindAndAcquire holds the ledger lock.
                if(!SessionBindings.isCurrent(helper,previous))
                    throw new IllegalStateException("helper changed during native admission");
                resolved[0]=value;return value.plan();
            });
            Resolved value=resolved[0];
            CustodySession session=new CustodySession(helper,ledger,lease,value.plan().resources(),value.writer());
            if(previous==null) SessionBindings.install(helper,session);
            else SessionBindings.advanceInstruction(helper,previous,session);
            // A foreign attempt between acquisition and installation never gets
            // refreshed into authority. A refused installed mapping stays terminal.
            if(!session.resume(session.expected())) throw new IllegalStateException("custody lost during session publication");
            return session;
        } catch(RuntimeException|Error failure) {
            if(lease!=null) ledger.release(lease);
            throw failure;
        } finally { leave(helper); }
    }
    /** Terminal lifecycle retirement preserves the old registry mapping. */
    void close(Object helper) {
        enter(helper);
        try { CustodySession previous=SessionBindings.find(helper);if(previous!=null) previous.close(); }
        finally { leave(helper); }
    }
    private void enter(Object helper) {
        Objects.requireNonNull(helper);
        synchronized(admitting) {
            if(!admitting.add(helper)) throw new IllegalStateException("reentrant helper admission");
        }
    }
    private void leave(Object helper) { synchronized(admitting) { admitting.remove(helper); } }
}
