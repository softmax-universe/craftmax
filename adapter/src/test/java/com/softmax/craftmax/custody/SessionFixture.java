package com.softmax.craftmax.custody;

import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;

/** TEST ONLY consumer fixture. Not native binding/writer qualification. */
public final class SessionFixture {
    private final CustodyLedger ledger = new CustodyLedger(()->true,16);
    private final CustodyLedger.Resource resource = new CustodyLedger.Resource("test","helper-inventory");
    private final WriteBoundary boundary = new WriteBoundary(ledger,64);
    private final Object storage = new Object();
    private final AtomicBoolean authorized = new AtomicBoolean(true);
    private final CustodyLedger.Lease lease;
    public final CustodySession session;
    public SessionFixture(Object helper) {
        boundary.bind(storage,List.of(resource));
        lease=ledger.acquire("test-owner",List.of(resource));
        session=new CustodySession(helper,ledger,lease,List.of(resource),authorized::get);
        SessionBindings.install(helper,session);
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
