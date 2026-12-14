package com.softmax.craftmax.custody;

import java.util.*;
import java.util.concurrent.atomic.*;
import org.junit.jupiter.api.*;
import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

/** Transactional multi-root admission, not native lifecycle qualification. */
class BindingPlanTest {
    static class Owner { public Object handle, storage; public int tick; }
    final Resource a = new Resource("plan", "a"), b = new Resource("plan", "b");
    CustodyLedger ledger;
    WriteBoundary boundary;
    NativeGraph graph = new NativeGraph(value -> {
        if (value instanceof int[]) return List.of();
        if (value instanceof Object[] array) return Arrays.asList(array);
        throw new IllegalArgumentException("unknown storage");
    }, 128, 256);
    @BeforeEach void setup() { ledger = new CustodyLedger(() -> true, 32); boundary = new WriteBoundary(ledger, 128); }
    BindingPlan.Storage root(Object value, Resource r) { return new BindingPlan.Storage(value, Set.of(r), graph); }
    BindingPlan.Edge edge(Owner owner, String name, Resource r, NativeGraph policy) throws Exception {
        return new BindingPlan.Edge(owner, Owner.class.getField(name), Set.of(r), policy);
    }
    void held(Lease lease) { assertTrue(ledger.validate(ledger.receipt(lease)), () -> ledger.receipt(lease).toString()); }
    void lost(Lease lease) { assertEquals(State.LOST, ledger.receipt(lease).state()); }
    void write(Owner owner, String name, Object next) throws Exception {
        var field = Owner.class.getField(name);
        try (Write ignored = boundary.beforeField(owner, Owner.class, name, field.getType().descriptorString(), next, "test owner store")) {
            field.set(owner, next);
        }
    }
    @Test void multiRootAndFixedEdgeArePublishedWithTheLease() throws Exception {
        Owner owner = new Owner(); owner.handle = new Object(); owner.storage = new int[]{1};
        int[] other = {2};
        Lease lease = boundary.bindAndAcquire("helper", new BindingPlan(List.of(root(other,b)),
            List.of(edge(owner,"handle",a,null), edge(owner,"storage",a,graph))));
        held(lease); assertEquals(2, ledger.receipt(lease).resources().size());
        assertEquals(2, boundary.boundObjects()); // neither moving owner nor handle is whole-object-bound
        write(owner,"tick",7); held(lease);
        write(owner,"handle",owner.handle); lost(lease);
    }
    @Test void fixedEdgesCannotBorrowTerminalHelperAuthority() throws Exception {
        Owner owner = new Owner(); owner.handle = new Object(); owner.storage = new int[]{1};
        var plan = new BindingPlan(List.of(),List.of(edge(owner,"handle",a,null),edge(owner,"storage",a,graph)));
        Lease lease = boundary.bindAndAcquire("helper",plan); Receipt prior = ledger.receipt(lease);
        ledger.helperWrite(lease,prior,List.of(a),() -> true,() -> write(owner,"handle",owner.handle));
        lost(lease); assertFalse(ledger.validate(prior));
        // This is lease loss, not a gratuitous epoch stop or graph walk of the entity.
        ledger.release(lease); held(boundary.bindAndAcquire("next",plan));
    }
    @Test void terminalReplacementStillPropagatesOldAndNewAliases() throws Exception {
        for (boolean oldAlias : List.of(true,false)) {
            Owner owner = new Owner(); int[] old = {1}, next = {2}; owner.storage = new Object[]{old};
            Lease lease = boundary.bindAndAcquire("helper",new BindingPlan(List.of(),List.of(edge(owner,"storage",a,graph))));
            ledger.helperWrite(lease,ledger.receipt(lease),List.of(a),() -> true,() -> write(owner,"storage",new Object[]{next}));
            held(lease);
            try (Write ignored = boundary.before(oldAlias ? old : next,null,"retained alias")) { lost(lease); }
            ledger.release(lease);
        }
    }
    @Test void lastRootFailurePublishesNothingAndConsumesNoGeneration() throws Exception {
        Owner owner = new Owner(); owner.handle = new Object(); int[] first = {1};
        var broken = new BindingPlan(List.of(root(first,a),root(new Object(),b)),List.of(edge(owner,"handle",a,null)));
        assertThrows(IllegalArgumentException.class,() -> boundary.bindAndAcquire("helper",broken));
        assertEquals(0,boundary.boundObjects());
        Lease lease = ledger.acquire("control",List.of(a,b));
        write(owner,"handle",owner.handle);
        try (Write ignored = boundary.before(first,null,"not published")) { }
        held(lease); assertEquals(1,ledger.receipt(lease).leaseGeneration());
        assertTrue(ledger.receipt(lease).resources().stream().allMatch(v -> v.generation()==1));
    }
    @Test void overlapDenialDoesNotPublishAnyOfTheNewPlan() throws Exception {
        Lease existing = ledger.acquire("first",List.of(a)); int[] first = {1}, second = {2};
        Owner owner = new Owner();
        var plan = new BindingPlan(List.of(root(first,a),root(second,b)),List.of(edge(owner,"handle",a,null)));
        assertThrows(IllegalStateException.class,() -> boundary.bindAndAcquire("second",plan));
        assertEquals(0,boundary.boundObjects());
        write(owner,"handle",null); try (Write ignored = boundary.before(first,null,"not published")) { }
        held(existing); ledger.release(existing);
        Lease lease = boundary.bindAndAcquire("second",plan); held(lease);
        assertEquals(2,ledger.receipt(lease).leaseGeneration());
        assertEquals(1,ledger.receipt(lease).resources().stream().filter(v -> v.resource().equals(b)).findFirst().orElseThrow().generation());
    }
    @Test void unsupportedAdmissionPublishesNothingAndDoesNotPoisonLiveness() {
        ledger = new CustodyLedger(() -> true, ignored -> false,32); boundary = new WriteBoundary(ledger,128);
        var plan = new BindingPlan(List.of(root(new int[]{1},a)),List.of());
        for (int i=0;i<2;i++) assertThrows(IllegalStateException.class,() -> boundary.bindAndAcquire("helper",plan));
        assertEquals(0,boundary.boundObjects()); ledger.requireQuiescent();
    }
    @Test void combinedIdentityAndFieldCapacityIsPreflighted() throws Exception {
        boundary = new WriteBoundary(ledger,1); Owner owner = new Owner();
        assertThrows(IllegalStateException.class,() -> boundary.bindAndAcquire("helper",
            new BindingPlan(List.of(root(new int[]{1},a),root(new int[]{2},b)),List.of())));
        assertEquals(0,boundary.boundObjects());
        var tooManyEdges = new BindingPlan(List.of(),List.of(edge(owner,"handle",a,null),edge(owner,"storage",b,null)));
        assertThrows(IllegalStateException.class,() -> boundary.bindAndAcquire("helper",tooManyEdges));
        Lease lease = ledger.acquire("control",List.of(a,b)); write(owner,"handle",null); held(lease);
    }
    @Test void duplicatesMergeByIdentityWithoutDoubleChargingCapacity() throws Exception {
        boundary = new WriteBoundary(ledger,1); int[] shared = {1}; Owner owner = new Owner();
        var e = edge(owner,"handle",a,null);
        Lease lease = boundary.bindAndAcquire("helper",new BindingPlan(List.of(root(shared,a),root(shared,a)),List.of(e,e)));
        held(lease); assertEquals(1,boundary.boundObjects());
    }
    @Test void conflictingGraphPoliciesAreRejectedBeforePublication() {
        var other = new NativeGraph(value -> List.of(),32,32);
        var plan = new BindingPlan(List.of(root(new int[]{1},a),new BindingPlan.Storage(new int[]{2},Set.of(a),other)),List.of());
        assertThrows(IllegalStateException.class,() -> boundary.bindAndAcquire("helper",plan));
        assertEquals(0,boundary.boundObjects());
    }
    @Test void inFlightInitialMutationCannotCrossPlanPublication() {
        var plan = new BindingPlan(List.of(root(new int[]{1},a)),List.of());
        try (Write ignored = boundary.before(new Object(),null,"initial writer")) {
            assertThrows(IllegalStateException.class,() -> boundary.bindAndAcquire("helper",plan));
        }
        assertEquals(0,boundary.boundObjects()); held(boundary.bindAndAcquire("helper",plan));
    }
    @Test void completedReentrantNativeWriteInvalidatesPreflightObservation() {
        AtomicBoolean once = new AtomicBoolean();
        NativeGraph reentrant = new NativeGraph(value -> {
            if (once.compareAndSet(false,true)) try (Write ignored = boundary.before(new Object(),null,"reader initialized native code")) { }
            return List.of();
        },32,32);
        var plan = new BindingPlan(List.of(new BindingPlan.Storage(new int[]{1},Set.of(a),reentrant)),List.of());
        assertThrows(IllegalStateException.class,() -> boundary.bindAndAcquire("helper",plan));
        assertEquals(0,boundary.boundObjects()); held(boundary.bindAndAcquire("helper",plan));
    }
    @Test void admissionReentryCannotPublishAStalePreflight() {
        AtomicBoolean once = new AtomicBoolean(); AtomicReference<WriteBoundary> ref = new AtomicReference<>();
        ledger = new CustodyLedger(() -> true, ignored -> {
            if (once.compareAndSet(false,true)) try (Write w = ref.get().before(new Object(),null,"admission native initialization")) { }
            return true;
        },32);
        boundary = new WriteBoundary(ledger,128); ref.set(boundary);
        var plan = new BindingPlan(List.of(root(new int[]{1},a)),List.of());
        assertThrows(IllegalStateException.class,() -> boundary.bindAndAcquire("helper",plan));
        assertEquals(0,boundary.boundObjects());
        Lease lease = boundary.bindAndAcquire("helper",plan); held(lease);
        assertEquals(1,ledger.receipt(lease).leaseGeneration());
    }
    @Test void fixedOnlyPlanStillFencesOpaqueMutationsAndVarHandleLikeTargets() throws Exception {
        Owner owner = new Owner(); var plan = new BindingPlan(List.of(),List.of(edge(owner,"handle",a,null)));
        Lease lease = boundary.bindAndAcquire("helper",plan);
        try (Write ignored = boundary.before(owner,null,"unknown field writer")) { lost(lease); }
        ledger.release(lease); lease = boundary.bindAndAcquire("helper",plan);
        try (Write ignored = boundary.opaque("opaque")) { lost(lease); }
        assertThrows(IllegalStateException.class,() -> boundary.bindAndAcquire("helper",plan));
    }
}
