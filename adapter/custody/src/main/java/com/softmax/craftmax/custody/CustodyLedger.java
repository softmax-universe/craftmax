package com.softmax.craftmax.custody;

import java.util.*;
import java.util.function.BooleanSupplier;
import java.util.function.Predicate;

/**
 * Server-owned custody ledger. A receipt is evidence, never a write capability.
 * All state transitions and receipt validation share the boundary-hook lock.
 * No wall-clock timeout, snapshot comparison or plugin event can create custody.
 */
public final class CustodyLedger {
    public enum State { HELD, LOST, RELEASED }
    public record Resource(String kind, String id) implements Comparable<Resource> {
        public Resource {
            if (kind == null || kind.isBlank() || id == null || id.isBlank())
                throw new IllegalArgumentException("resource must have a kind and immutable identity");
        }
        public int compareTo(Resource other) {
            int c = kind.compareTo(other.kind);
            return c == 0 ? id.compareTo(other.id) : c;
        }
    }
    public record Version(Resource resource, long generation) {}
    public record Receipt(UUID serverEpoch, UUID leaseId, String owner, long leaseGeneration,
                          List<Version> resources, long sequence, long helperWrites,
                          long foreignAttempts, State state, String reason) {
        public Receipt { resources = List.copyOf(resources); }
    }
    /** Kept exclusively by the server binder; never serialized or sent to a helper. */
    public static final class Lease {
        private final CustodyLedger ledger;
        private final UUID id = UUID.randomUUID();
        private final String owner;
        private final long generation;
        private final List<Version> versions;
        private final Thread thread;
        private State state = State.HELD;
        private long sequence, helperWrites, foreignAttempts;
        private String reason = "acquired";
        private Lease(CustodyLedger ledger, String owner, long generation, List<Version> versions) {
            this.ledger = ledger; this.owner = owner; this.generation = generation;
            this.versions = List.copyOf(versions); this.thread = Thread.currentThread();
        }
    }
    @FunctionalInterface public interface Mutation { void run() throws Exception; }
    /** Boundary-specific provenance, not a caller-selected owner string. */
    @FunctionalInterface public interface WriterCheck { boolean authorized(); }
    private record Permit(Lease lease, Set<Resource> resources, WriterCheck writer) {}

    private final UUID epoch = UUID.randomUUID();
    private final BooleanSupplier enforcementLive;
    private final Predicate<Set<Resource>> admissionQualified;
    private final boolean bindingRequired;
    private final int maxResources;
    private final Map<Resource, Long> generations = new HashMap<>();
    private final Map<Resource, Lease> held = new HashMap<>();
    private final Map<UUID, Lease> leases = new HashMap<>();
    private final ThreadLocal<Permit> permit = new ThreadLocal<>();
    private long nextLeaseGeneration;
    // Conservative global admission barrier: also count writes whose destination
    // was not yet bound. Otherwise binding/acquisition can race their late store.
    private long inFlight;
    private long mutationStamp;
    private boolean stopped;
    private String stopReason;

    /* Package-private: production qualification belongs to the boundary runtime,
       not an arbitrary public BooleanSupplier provided by a plugin. */
    CustodyLedger(BooleanSupplier enforcementLive, int maxResources) {
        this(enforcementLive, ignored -> true, maxResources);
    }

    /** Liveness covers installed enforcement for already-bound identities;
     * admission covers COMPLETE binding of the particular requested resources.
     * An unsupported request must not poison the server epoch during startup.
     * This predicate is server-owned and admission-only, NOT a revocation API:
     * coverage/lifecycle loss must still call stop/bindingChanged synchronously. */
    CustodyLedger(BooleanSupplier enforcementLive, Predicate<Set<Resource>> admissionQualified, int maxResources) {
        this(enforcementLive, admissionQualified, maxResources, false);
    }
    /** Production issuance is available only to the package-private atomic
     * native binder. Even a qualified resource set cannot be acquired through
     * the public evidence/consumer facade without binding it atomically. */
    static CustodyLedger production(BooleanSupplier enforcementLive, Predicate<Set<Resource>> admissionQualified, int maxResources) {
        return new CustodyLedger(enforcementLive, admissionQualified, maxResources, true);
    }
    private CustodyLedger(BooleanSupplier enforcementLive, Predicate<Set<Resource>> admissionQualified,
                          int maxResources, boolean bindingRequired) {
        this.enforcementLive = Objects.requireNonNull(enforcementLive);
        this.admissionQualified = Objects.requireNonNull(admissionQualified);
        this.bindingRequired = bindingRequired;
        if (maxResources <= 0) throw new IllegalArgumentException("positive resource bound required");
        this.maxResources = maxResources;
    }

    public synchronized Lease acquire(String owner, Collection<Resource> resources) {
        if (bindingRequired) {
            requireLive();
            throw new IllegalStateException("production custody requires atomic native binding");
        }
        return acquireBound(owner, resources, () -> {});
    }

    /** Boundary-owned, callback-free publication after all admission checks. */
    synchronized Lease acquireBound(String owner, Collection<Resource> resources, Runnable publishBindings) {
        requireLive();
        if (inFlight != 0) throw new IllegalStateException("native mutations are still in flight");
        if (owner == null || owner.isBlank()) throw new IllegalArgumentException("owner required");
        TreeSet<Resource> unique = new TreeSet<>(resources);
        if (unique.isEmpty() || unique.size() != resources.size())
            throw new IllegalArgumentException("nonempty, unique resources required");
        boolean qualified;
        try { qualified = admissionQualified.test(Set.copyOf(unique)); }
        catch (RuntimeException | Error failure) {
            throw new IllegalStateException("native resource binding admission failed", failure);
        }
        if (!qualified) throw new IllegalStateException("native resource binding is not qualified");
        // A trusted predicate may initialize native readers. Recheck both guards
        // before publication rather than allowing reentrant work to cross them.
        requireLive();
        if (inFlight != 0) throw new IllegalStateException("native mutations are still in flight");
        // Retain generations after release so release/reacquire cannot produce ABA.
        long newKeys = unique.stream().filter(r -> !generations.containsKey(r)).count();
        if ((long)generations.size() + newKeys > maxResources)
            throw new IllegalStateException("custody generation table full; refusing admission");
        for (Resource resource : unique) if (held.containsKey(resource))
            throw new IllegalStateException("overlapping custody: " + resource);
        long leaseGeneration = increment(nextLeaseGeneration);
        List<Version> versions = new ArrayList<>();
        for (Resource resource : unique)
            versions.add(new Version(resource, increment(generations.getOrDefault(resource, 0L))));
        Lease lease = new Lease(this, owner, leaseGeneration, versions);
        // Nothing is published until the whole set has passed preflight.
        Objects.requireNonNull(publishBindings).run();
        nextLeaseGeneration = leaseGeneration;
        for (Version version : versions) {
            generations.put(version.resource(), version.generation());
            held.put(version.resource(), lease);
        }
        leases.put(lease.id, lease);
        return lease;
    }

    public synchronized Receipt receipt(Lease lease) {
        own(lease);
        refreshLiveness();
        return snapshot(lease);
    }

    /** Exact live receipt validation for resume-authority consumers. */
    public synchronized boolean validate(Receipt receipt) {
        refreshLiveness();
        if (stopped || inFlight != 0 || receipt == null || !epoch.equals(receipt.serverEpoch())) return false;
        Lease lease = leases.get(receipt.leaseId());
        if (lease == null || lease.state != State.HELD || !snapshot(lease).equals(receipt)) return false;
        for (Version version : lease.versions)
            if (held.get(version.resource()) != lease
                || !Objects.equals(generations.get(version.resource()), version.generation())) return false;
        return true;
    }

    /**
     * Open only around an exact native commit, AFTER protection callbacks. The
     * boundary-specific writer check runs again on every attempted mutation.
     * Do not run events, scheduler dispatch or arbitrary callbacks inside here.
     */
    public void helperWrite(Lease lease, Collection<Resource> resources, WriterCheck writer,
                            Mutation mutation) throws Exception {
        commit(lease, null, resources, writer, mutation);
    }

    /** Compare-and-commit for a server resume consumer. The expected receipt is
     * checked under the SAME lock that publishes the native write permit. A
     * separate validate()/helperWrite() pair can silently refresh a stale
     * observation after an intervening helper write. Receipts are not permits. */
    public void helperWrite(Lease lease, Receipt expected, Collection<Resource> resources,
                            WriterCheck writer, Mutation mutation) throws Exception {
        commit(lease, Objects.requireNonNull(expected, "expected receipt required"), resources, writer, mutation);
    }

    private void commit(Lease lease, Receipt expected, Collection<Resource> resources,
                        WriterCheck writer, Mutation mutation) throws Exception {
        Objects.requireNonNull(writer); Objects.requireNonNull(mutation);
        Set<Resource> exact = Set.copyOf(resources);
        synchronized (this) {
            own(lease); requireLive();
            if (expected != null && (!snapshot(lease).equals(expected) || !validate(expected)))
                throw new IllegalStateException("stale custody receipt at helper commit");
            if (Thread.currentThread() != lease.thread) throw new IllegalStateException("wrong writer thread");
            if (lease.state != State.HELD || permit.get() != null || exact.isEmpty())
                throw new IllegalStateException("invalid or nested helper commit");
            for (Resource r : exact) if (held.get(r) != lease)
                throw new IllegalStateException("commit exceeds leased resources");
            permit.set(new Permit(lease, exact, writer));
            inFlight = increment(inFlight);
        }
        boolean completed = false;
        try { mutation.run(); completed = true; }
        catch (Exception | Error failure) {
            synchronized (this) { lose(lease, "helper commit failed"); }
            throw failure;
        } finally {
            synchronized (this) {
                permit.remove(); inFlight--;
                // Even an equal/no-op native transaction consumes its expected
                // observation. Otherwise a prepared proposal with no stores can
                // be replayed indefinitely with the same acknowledged receipt.
                if (completed && lease.state == State.HELD) {
                    lease.sequence = increment(lease.sequence);
                    lease.reason = "helper commit completed";
                }
            }
        }
    }

    /** One admitted operation, including its exceptional and reentrant unwind. */
    static final class Write implements AutoCloseable {
        private final CustodyLedger ledger;
        private Thread thread = Thread.currentThread();
        private final Set<Resource> resources;
        private Runnable completion;
        private boolean closed;
        private boolean authorized;
        private Write(CustodyLedger ledger, Collection<Resource> resources) {
            this.ledger = ledger; this.resources = Set.copyOf(resources);
        }
        boolean authorized() { return authorized; }
        void onCompletion(Runnable action) { completion = Objects.requireNonNull(action); }
        /** Bootstrap-owned generated-array scopes may begin on stream workers
         * but complete only after the initiating terminal call joins them. No
         * permit or write authority is transferred, only cleanup ownership. */
        void completeOn(Thread owner) {
            synchronized (ledger) {
                if (closed || thread != Thread.currentThread()) {
                    ledger.stop("invalid native mutation completion handoff");
                    throw new IllegalStateException("invalid native mutation completion handoff");
                }
                thread = Objects.requireNonNull(owner);
            }
        }
        @Override public void close() { complete(false); }
        void failed() { complete(true); }
        private void complete(boolean failed) {
            synchronized (ledger) {
                if (closed || thread != Thread.currentThread()) {
                    ledger.stop("invalid native mutation completion");
                    throw new IllegalStateException("invalid native mutation completion");
                }
                if (failed) for (Resource resource : resources) {
                    Lease lease = ledger.held.get(resource);
                    if (lease != null) ledger.lose(lease, "native mutation failed");
                }
                closed = true;
                ledger.inFlight--;
                if (completion != null) completion.run();
            }
        }
    }

    synchronized Write beginWrite(Collection<Resource> resources, String site) {
        mutationStamp = increment(mutationStamp);
        Write write = new Write(this, resources);
        inFlight = increment(inFlight);
        try { write.authorized = beforeWrite(resources, site); }
        catch (RuntimeException | Error failure) {
            stop("native write admission failed"); write.close(); throw failure;
        }
        return write;
    }

    /**
     * Conservative boundary for a method that cannot carry individual barriers.
     * Revoke ALL current leases, even inside a helper permit, before any method
     * instruction executes. Global in-flight fencing prevents new admission or
     * validation until the original method has completely returned or unwound.
     * Deliberate over-revocation is safe; silently skipping stores is not.
     */
    synchronized Write beginOpaque(String site) {
        mutationStamp = increment(mutationStamp);
        Write write = new Write(this, Set.of());
        inFlight = increment(inFlight);
        try {
            refreshLiveness();
            for (Lease lease : List.copyOf(leases.values())) {
                if (lease.state != State.HELD) continue;
                lease.foreignAttempts = increment(lease.foreignAttempts);
                lose(lease, "opaque write scope at " + Objects.requireNonNull(site));
            }
        } catch (RuntimeException | Error failure) {
            stop("opaque write admission failed"); write.close(); throw failure;
        }
        return write;
    }

    /** Native attempt entry, before equality checks and callbacks. All held
     * resources are conservatively affected until a native owner binder exists.
     * This scope does not replace the ordinary store barriers in the body. */
    synchronized Write beginSemantic(String site) {
        return beginWrite(Set.copyOf(held.keySet()), site);
    }

    synchronized void requireQuiescent() {
        requireLive();
        if (inFlight != 0) throw new IllegalStateException("native mutations are still in flight");
    }

    synchronized long bindingStamp() { requireQuiescent(); return mutationStamp; }

    synchronized void requireBindingStamp(long expected) {
        requireQuiescent();
        if (mutationStamp != expected) throw new IllegalStateException("native mutation during binding preflight");
    }

    /** Fixed ancestry cannot be changed by a terminal-storage helper permit. */
    synchronized void bindingInvalidated(Collection<Resource> resources, String site) {
        for (Resource resource : resources) {
            Lease lease = held.get(resource);
            if (lease != null) lose(lease, "native owning edge changed at " + site);
        }
    }

    synchronized void bindingChanged(Collection<Resource> resources) {
        if (inFlight == 0) return;
        // A previously unbound operation may already have passed admission.
        // Blocking only new acquisitions is insufficient for a lease that is
        // already HELD: its original receipt must never become valid again.
        for (Resource resource : resources) {
            Lease lease = held.get(resource);
            if (lease != null) lose(lease, "native storage bound during an in-flight mutation");
        }
    }

    /**
     * Called BEFORE a mandatory server write, even for equal replacement values.
     * Returns false after synchronously revoking every affected lease. A monitor
     * can then allow the native write, or deny it at an API transaction boundary.
     */
    private boolean beforeWrite(Collection<Resource> resources, String site) {
        refreshLiveness();
        Set<Lease> affected = Collections.newSetFromMap(new IdentityHashMap<>());
        Permit current = permit.get();
        boolean authorized = current != null && current.lease().state == State.HELD;
        if (authorized) {
            try { authorized = current.writer().authorized(); }
            catch (RuntimeException | Error failure) {
                lose(current.lease(), "writer provenance unavailable");
                authorized = false;
            }
        }
        for (Resource resource : resources) {
            Lease lease = held.get(resource);
            if (lease == null) continue;
            if (authorized && current.lease() == lease && current.resources().contains(resource)) {
                affected.add(lease);
            } else {
                lease.foreignAttempts = increment(lease.foreignAttempts);
                lose(lease, "foreign write at " + Objects.requireNonNull(site));
                affected.add(lease);
            }
        }
        boolean allAuthorized = true;
        for (Lease lease : affected) {
            if (lease.state == State.HELD) {
                lease.helperWrites = increment(lease.helperWrites);
                lease.sequence = increment(lease.sequence);
                lease.reason = "helper write";
            } else allAuthorized = false;
        }
        return allAuthorized;
    }

    public synchronized void release(Lease lease) {
        own(lease);
        if (lease.state == State.HELD) transition(lease, State.RELEASED, "released");
        // The caller may retain Lease for its terminal receipt. The server index
        // need not retain completed leases; old receipts fail lookup validation.
        leases.remove(lease.id);
    }

    public synchronized void stop(String reason) {
        if (stopped) return;
        Objects.requireNonNull(reason);
        stopped = true;
        stopReason = reason;
        for (Lease lease : List.copyOf(leases.values())) lose(lease, reason);
    }

    private static long increment(long value) {
        if (value == Long.MAX_VALUE) throw new IllegalStateException("custody generation exhausted");
        return value + 1;
    }
    private void own(Lease lease) {
        if (lease == null || lease.ledger != this) throw new IllegalArgumentException("foreign lease");
    }
    private void refreshLiveness() {
        if (stopped) return;
        boolean live;
        try { live = enforcementLive.getAsBoolean(); }
        catch (RuntimeException | Error failure) { live = false; }
        if (!live) stop("write-boundary enforcement unavailable");
    }
    private void requireLive() {
        refreshLiveness();
        if (stopped) throw new IllegalStateException("write-boundary enforcement unavailable: " + stopReason);
    }
    private void lose(Lease lease, String reason) {
        if (lease.state == State.HELD) transition(lease, State.LOST, reason);
    }
    private void transition(Lease lease, State state, String reason) {
        lease.state = state; lease.reason = Objects.requireNonNull(reason);
        lease.sequence = increment(lease.sequence);
        for (Version version : lease.versions) held.remove(version.resource(), lease);
        leases.remove(lease.id);
    }
    private Receipt snapshot(Lease lease) {
        return new Receipt(epoch, lease.id, lease.owner, lease.generation, lease.versions,
            lease.sequence, lease.helperWrites, lease.foreignAttempts, lease.state, lease.reason);
    }
}
