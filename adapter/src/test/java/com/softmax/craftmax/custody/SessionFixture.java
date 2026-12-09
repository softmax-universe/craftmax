package com.softmax.craftmax.custody;

import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;

/** TEST ONLY consumer fixture. Not native binding/writer qualification. */
public final class SessionFixture {
    private final Object helper;
    private final CustodyLedger ledger;
    private final CustodyLedger.Resource resource = new CustodyLedger.Resource("test","helper-inventory");
    private final WriteBoundary boundary;
    private final Object storage;
    private final AtomicBoolean authorized;
    private final CustodyLedger.Lease lease;
    public final CustodySession session;
    public SessionFixture(Object helper) {
        this(helper,null);
    }
    private SessionFixture(Object helper,SessionFixture previous) {
        this.helper=helper;
        ledger=previous==null?new CustodyLedger(()->true,16):previous.ledger;
        boundary=previous==null?new WriteBoundary(ledger,64):previous.boundary;
        storage=previous==null?new Object():previous.storage;
        authorized=previous==null?new AtomicBoolean(true):previous.authorized;
        boundary.bind(storage,List.of(resource));
        lease=ledger.acquire("test-owner",List.of(resource));
        session=new CustodySession(helper,ledger,lease,List.of(resource),authorized::get);
        try {
            if(previous==null) SessionBindings.install(helper,session);
            else SessionBindings.advanceInstruction(helper,previous.session,session);
        } catch(RuntimeException|Error failure) { session.close(); throw failure; }
    }
    /** Explicit TEST binder lifecycle, never a production grant API. */
    public SessionFixture nextInstruction() {
        session.close(); return new SessionFixture(helper,this);
    }
    public void store() { boundary.before(storage,null,"test/equipment/store").close(); }
    public void foreignIdenticalStore() {
        authorized.set(false);
        try { store(); } finally { authorized.set(true); }
    }
    public void interveningHelperCommit() throws Exception {
        ledger.helperWrite(lease,session.expected(),List.of(resource),authorized::get,this::store);
    }
}
