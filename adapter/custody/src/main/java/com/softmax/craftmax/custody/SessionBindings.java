package com.softmax.craftmax.custody;

import java.lang.ref.*;
import java.util.*;

/** Binder-owned original identity registry. Terminal mappings remain while a
 * helper is reachable, but retired helpers do not exhaust a lifetime capacity.
 * Neither key equality nor a new equal-content object can replace admission.
 * Only an explicit binder new-instruction transition may replace a mapping. */
final class SessionBindings {
    private static final ReferenceQueue<Object> retired = new ReferenceQueue<>();
    private static final Map<Key, CustodySession> sessions = new HashMap<>();
    private static final class Key extends WeakReference<Object> {
        private final int hash;
        Key(Object value, ReferenceQueue<Object> queue) {
            super(Objects.requireNonNull(value),queue); hash=System.identityHashCode(value);
        }
        @Override public int hashCode() { return hash; }
        @Override public boolean equals(Object other) {
            if (this==other) return true;
            Object value=get(); return value!=null && other instanceof Key key && value==key.get();
        }
    }
    private SessionBindings() {}
    private static void clean() {
        List<CustodySession> removed = new ArrayList<>();
        synchronized (sessions) {
            Reference<?> key;
            while ((key=retired.poll())!=null) {
                CustodySession session=sessions.remove(key);
                if (session!=null) removed.add(session);
            }
        }
        // Never acquire a session/ledger lock while holding the registry lock.
        for (CustodySession session:removed) session.retire();
    }
    static void install(Object helper, CustodySession session) {
        Objects.requireNonNull(helper); Objects.requireNonNull(session); clean();
        if (!session.owns(helper)) throw new IllegalArgumentException("session belongs to another helper identity");
        synchronized (sessions) {
            Key lookup=new Key(helper,null);
            if (sessions.containsKey(lookup)) throw new IllegalStateException("helper custody already bound");
            if (sessions.size()>=65_536) throw new IllegalStateException("helper custody registry full");
            sessions.put(new Key(helper,retired),session);
        }
    }
    static CustodySession find(Object helper) {
        Objects.requireNonNull(helper); clean();
        synchronized (sessions) { return sessions.get(new Key(helper,null)); }
    }
    /** Identity-only preflight for a native binding transaction. Unlike find,
     * this MUST NOT retire sessions while its caller holds the ledger lock. */
    static boolean isCurrent(Object helper,CustodySession expected) {
        Objects.requireNonNull(helper);
        synchronized(sessions) { return sessions.get(new Key(helper,null))==expected; }
    }
    /** Compare-and-publish after the trusted binder closes the prior instruction
     * and acquires a COMPLETE successor binding. Failure retains the terminal old
     * mapping; there is never an unleased gap which could enable legacy writes.
     * The caller retains/retires a refused candidate, not the registry. */
    static void advanceInstruction(Object helper, CustodySession previous, CustodySession next) {
        Objects.requireNonNull(helper); Objects.requireNonNull(previous); Objects.requireNonNull(next);
        clean();
        if (!previous.owns(helper) || !next.owns(helper))
            throw new IllegalArgumentException("instruction belongs to another helper identity");
        previous.requireSuccessor(next);
        synchronized (sessions) {
            Key lookup = new Key(helper,null);
            if (sessions.get(lookup) != previous)
                throw new IllegalStateException("previous instruction is no longer current");
            // HashMap retains the original queued weak identity key on replace.
            sessions.replace(lookup,next);
        }
    }
}
