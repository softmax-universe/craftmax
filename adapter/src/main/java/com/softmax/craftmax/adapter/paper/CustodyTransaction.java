package com.softmax.craftmax.adapter.paper;

import java.util.Objects;
import java.util.function.Supplier;

/** One server-thread operation's original observation. Protection, preparation
 * and publication stay outside native commits. Only our own successful commit
 * advances the observation; reading a newer ledger receipt never repairs it. */
final class CustodyTransaction {
    private final Supplier<CustodyGuard> current;
    private final Object owner;
    private final CustodyGuard guard;
    private Object expected;
    private boolean failed;
    private boolean closed;
    CustodyTransaction(Object owner,Supplier<CustodyGuard> current) {
        this.owner=Objects.requireNonNull(owner);
        this.current=Objects.requireNonNull(current);
        guard=current.get(); expected=guard==null?null:guard.expected();
    }
    void requireOwner(Object candidate) {
        if(owner!=candidate) throw new IllegalArgumentException("foreign custody transaction");
    }
    boolean leased() { return guard!=null; }
    boolean valid() {
        return !closed && !failed && current.get()==guard && (guard==null || guard.resume(expected));
    }
    void close() { closed=true; }
    void requireValid() {
        if(!valid()) throw new CustodyGuard.Refused("operation custody unavailable or stale");
    }
    void commit(Runnable nativeMutation) {
        Objects.requireNonNull(nativeMutation);
        requireValid();
        // Consume before entry: setter failure or reentrant calls cannot retry.
        failed=true;
        if(guard==null) nativeMutation.run();
        else guard.commit(expected,nativeMutation);
        expected=guard==null?null:guard.expected();
        failed=false;
    }
}
