package com.softmax.craftmax.custody;

import java.util.*;
import java.lang.ref.WeakReference;
import com.softmax.craftmax.custody.CustodyLedger.*;

/**
 * Server-retained resume authority for ONE original binding. An observation is
 * never refreshed from the live ledger: only a successful exact helper commit
 * advances it. The native binder retains this object; clients receive receipts,
 * not the lease or the writer policy. Construction does not qualify a binding.
 */
public final class CustodySession implements AutoCloseable {
    private final CustodyLedger ledger;
    private final WeakReference<Object> helper;
    private final Lease lease;
    private final Set<Resource> resources;
    private final WriterCheck writer;
    private final Thread thread = Thread.currentThread();
    private Receipt expected;
    private boolean committing, closed;

    // Only the server binder may originate sessions. No caller-selected live
    // predicate, serialized receipt, owner string or replacement root is enough.
    CustodySession(Object helper, CustodyLedger ledger, Lease lease, Collection<Resource> resources, WriterCheck writer) {
        this.helper = new WeakReference<>(Objects.requireNonNull(helper));
        this.ledger = Objects.requireNonNull(ledger);
        this.lease = Objects.requireNonNull(lease);
        this.resources = Set.copyOf(resources);
        this.writer = Objects.requireNonNull(writer);
        expected = ledger.receipt(lease);
        Set<Resource> admitted = new HashSet<>();
        for (Version version : expected.resources()) admitted.add(version.resource());
        if (!admitted.equals(this.resources) || !ledger.validate(expected))
            throw new IllegalArgumentException("session needs the complete live original binding");
    }

    /** Last acknowledged server observation, NOT a refresh/reacquisition. */
    public synchronized Receipt expected() { return expected; }

    /** Fail closed on a missing, stale, foreign-epoch or released receipt. */
    public synchronized boolean resume(Receipt supplied) {
        return helper.get() != null && !closed && !committing && Thread.currentThread() == thread
            && supplied != null && expected.equals(supplied) && ledger.validate(supplied);
    }

    /** Exact compare-and-commit. No validate-then-unrestricted-write TOCTOU gap.
     * The configured native provenance policy is checked at EVERY store; an
     * arbitrary callback cannot inherit this session's authority. Preparation,
     * protection events and packet publication belong outside this operation. */
    public synchronized Receipt commit(Receipt supplied, Runnable mutation) throws Exception {
        if (!resume(supplied)) throw new IllegalStateException("resume custody unavailable or stale");
        Objects.requireNonNull(mutation);
        committing = true;
        try {
            ledger.helperWrite(lease, supplied, resources, writer, mutation::run);
            Receipt current = ledger.receipt(lease);
            if (!ledger.validate(current)) throw new IllegalStateException("native commit lost custody");
            expected = current;
            return current;
        } finally {
            committing = false;
        }
    }

    @Override public synchronized void close() {
        if (Thread.currentThread() != thread || committing)
            throw new IllegalStateException("invalid custody session release");
        if (!closed) { ledger.release(lease); closed = true; }
    }
    boolean owns(Object candidate) { return candidate != null && helper.get() == candidate; }
    /** Binder-only new-instruction preflight. Closing an old instruction never
     * authorizes a successor: it must already have its own complete fresh lease.
     * Do not hold a registry lock while validating/releasing ledger state. */
    synchronized void requireSuccessor(CustodySession next) {
        if (Thread.currentThread() != thread || committing || !closed)
            throw new IllegalStateException("previous instruction must be closed on its server thread");
        if (next == this || next.ledger != ledger || next.thread != thread
                || helper.get() == null || !next.owns(helper.get()))
            throw new IllegalArgumentException("successor must retain server and helper identity");
        Receipt fresh = next.expected();
        if (!fresh.serverEpoch().equals(expected.serverEpoch())
                || fresh.leaseGeneration() <= expected.leaseGeneration() || !next.resume(fresh))
            throw new IllegalStateException("successor needs a fresh live instruction binding");
    }
    /** Registry cleanup revokes unreachable owners; it cannot create authority. */
    synchronized void retire() {
        if (!closed) { ledger.release(lease); closed = true; }
    }
}
