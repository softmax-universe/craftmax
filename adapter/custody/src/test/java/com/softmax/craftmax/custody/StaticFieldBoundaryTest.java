package com.softmax.craftmax.custody;

import java.io.*;
import java.lang.invoke.*;
import java.lang.reflect.*;
import java.util.*;
import org.junit.jupiter.api.*;
import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

/** Actual transformed PUTSTATIC/reflection attempts, not a native coverage grant. */
class StaticFieldBoundaryTest {
    public static class Metadata {
        public static Object active;
        public static long revision;
        public static int unrelated;
    }
    public static class Inherited extends Metadata { }
    public static class Shadow extends Metadata { public static Object active; }
    public static class Late { public static Object active = new int[]{1}; }
    public static class Writer {
        public void active(Object value) { Metadata.active = value; }
        public void inherited(Object value) { Inherited.active = value; }
        public void shadow(Object value) { Shadow.active = value; }
        public void unrelated(int value) { Metadata.unrelated = value; }
        public void revision(long value) { Metadata.revision = value; }
        public void reflected(Field field, Object receiver, Object value) throws Exception { field.set(receiver, value); }
        public void reflectedLong(Field field, long value) throws Exception { field.setLong(null, value); }
        public void handle(VarHandle handle, Object value) { handle.set(value); }
        public void array(int[] value) { value[0] = value[0]; }
    }
    final Resource resource = new Resource("static", "interpretation");
    CustodyLedger ledger;
    WriteBoundary boundary;
    NativeGraph graph = new NativeGraph(value -> {
        if (value.getClass() == int[].class) return List.of();
        if (value.getClass() == Object[].class) return Arrays.asList((Object[])value);
        throw new IllegalArgumentException("unsupported graph");
    }, 64, 128);
    Object previous, writer;
    Class<?> writerType;
    @BeforeEach void setup() throws Exception {
        Metadata.active = new int[]{1}; Metadata.revision = 0; Metadata.unrelated = 0; Shadow.active = null;
        Field installed = BoundaryHooks.class.getDeclaredField("boundary"); installed.setAccessible(true);
        previous = installed.get(null); installed.set(null, null);
        ledger = new CustodyLedger(() -> true, 32); boundary = new WriteBoundary(ledger, 128);
        BoundaryHooks.install(boundary);
        byte[] transformed = new StoreTransformer().transform(bytes(Writer.class));
        writerType = new ClassLoader(getClass().getClassLoader()) {
            Class<?> define() { return defineClass(null, transformed, 0, transformed.length); }
        }.define();
        writer = writerType.getConstructor().newInstance();
    }
    @AfterEach void restore() throws Exception {
        Field installed = BoundaryHooks.class.getDeclaredField("boundary"); installed.setAccessible(true); installed.set(null, previous);
    }
    static byte[] bytes(Class<?> type) throws IOException {
        try (InputStream in = type.getResourceAsStream("/"+type.getName().replace('.', '/')+".class")) { return in.readAllBytes(); }
    }
    void call(String name, Class<?>[] signature, Object... values) throws Exception { writerType.getMethod(name, signature).invoke(writer, values); }
    BindingPlan.Edge edge(Object owner, String name, NativeGraph policy) throws Exception {
        return new BindingPlan.Edge(owner, Metadata.class.getField(name), Set.of(resource), policy);
    }
    Lease fixed(String name) throws Exception {
        return boundary.bindAndAcquire("helper", new BindingPlan(List.of(), List.of(edge(Metadata.class, name, null))));
    }
    void held(Lease lease) { assertTrue(ledger.validate(ledger.receipt(lease)), () -> ledger.receipt(lease).toString()); }
    void lost(Lease lease) { assertEquals(State.LOST, ledger.receipt(lease).state()); }

    @Test void fixedStaticEdgeSparesUnrelatedAndShadowFieldsButCatchesInheritedSymbolicOwner() throws Exception {
        Lease lease = fixed("active");
        call("unrelated", new Class<?>[]{int.class}, 4); held(lease);
        call("shadow", new Class<?>[]{Object.class}, Metadata.active); held(lease);
        call("inherited", new Class<?>[]{Object.class}, Metadata.active); lost(lease);
    }
    @Test void reflectedEqualStaticWriteUsesExactFieldIgnoringReceiver() throws Exception {
        Lease lease = fixed("active");
        call("reflected", new Class<?>[]{Field.class, Object.class, Object.class}, Metadata.class.getField("unrelated"), new Object(), 4); held(lease);
        call("reflected", new Class<?>[]{Field.class, Object.class, Object.class}, Metadata.class.getField("active"), new Object(), Metadata.active); lost(lease);
    }
    @Test void nullAndPrimitiveEqualAssignmentsLose() throws Exception {
        Metadata.active = null;
        Lease lease = fixed("active"); call("active", new Class<?>[]{Object.class}, (Object)null); lost(lease);
        ledger.release(lease); lease = fixed("revision");
        call("revision", new Class<?>[]{long.class}, 0L); lost(lease);
    }
    @Test void boxedPrimitiveReflectionDoesNotBecomeAStorageReference() throws Exception {
        Lease lease = boundary.bindAndAcquire("helper", new BindingPlan(List.of(), List.of(edge(Metadata.class, "revision", graph))));
        ledger.helperWrite(lease, ledger.receipt(lease), List.of(resource), () -> true,
            () -> call("reflected", new Class<?>[]{Field.class, Object.class, Object.class}, Metadata.class.getField("revision"), null, 5L));
        held(lease); assertEquals(5L, Metadata.revision);
        ledger.helperWrite(lease, ledger.receipt(lease), List.of(resource), () -> true,
            () -> call("reflectedLong", new Class<?>[]{Field.class, long.class}, Metadata.class.getField("revision"), 6L));
        held(lease); assertEquals(6L, Metadata.revision);
    }
    @Test void fixedMetadataCannotBorrowHelperPermitAndOldReceiptCannotResume() throws Exception {
        Lease lease = fixed("active"); Receipt old = ledger.receipt(lease);
        ledger.helperWrite(lease, old, List.of(resource), () -> true, () -> call("active", new Class<?>[]{Object.class}, Metadata.active));
        lost(lease); assertFalse(ledger.validate(old));
        ledger.release(lease); Lease next = fixed("active"); held(next);
        assertTrue(ledger.receipt(next).leaseGeneration() > old.leaseGeneration());
        assertFalse(ledger.validate(old));
    }
    @Test void terminalStaticReplacementPropagatesNewAndRetainsOldAliases() throws Exception {
        for (boolean useOld : List.of(true, false)) {
            int[] old = {1}, next = {2}; Metadata.active = new Object[]{old};
            boundary.bindField(Metadata.class, Metadata.class.getField("active"), List.of(resource), graph);
            Lease lease = ledger.acquire("helper", List.of(resource)); Receipt before = ledger.receipt(lease);
            ledger.helperWrite(lease, before, List.of(resource), () -> true,
                () -> call("active", new Class<?>[]{Object.class}, (Object)new Object[]{next}));
            held(lease); assertFalse(ledger.validate(before));
            call("array", new Class<?>[]{int[].class}, useOld ? old : next); lost(lease); ledger.release(lease);
        }
    }
    @Test void staticHandleWithoutExactCoordinateRemainsOpaque() throws Exception {
        Lease lease = fixed("active");
        VarHandle handle = MethodHandles.lookup().findStaticVarHandle(Metadata.class, "active", Object.class);
        call("handle", new Class<?>[]{VarHandle.class, Object.class}, handle, Metadata.active); lost(lease);
        assertThrows(IllegalStateException.class, () -> fixed("active"));
    }
    @Test void staticOwnerMustBeExactDeclaringClassNotSubclassInstanceOrClassClass() throws Exception {
        for (Object wrong : List.of(Inherited.class, new Metadata(), Class.class)) {
            BindingPlan plan = new BindingPlan(List.of(), List.of(edge(wrong, "active", null)));
            assertThrows(IllegalArgumentException.class, () -> boundary.bindAndAcquire("helper", plan));
            assertThrows(IllegalArgumentException.class, () -> boundary.bindField(wrong, Metadata.class.getField("active"), List.of(resource), graph));
        }
        held(fixed("active"));
    }
    @Test void equalClassNameInAnotherDefiningLoaderCannotRevokeOriginalCoordinate() throws Exception {
        byte[] source = bytes(Metadata.class);
        Class<?> other = new ClassLoader(getClass().getClassLoader()) {
            Class<?> define() { return defineClass(null, source, 0, source.length); }
        }.define();
        other.getField("active").set(null, new int[]{1});
        Lease lease = fixed("active");
        Object token = BoundaryHooks.beforeStatic(other, "active", "Ljava/lang/Object;", null, "other loader");
        BoundaryHooks.after(token); held(lease);
        call("active", new Class<?>[]{Object.class}, Metadata.active); lost(lease);
    }
    @Test void failedGraphAdmissionPublishesNeitherStaticEdgeNorResourceGeneration() throws Exception {
        Metadata.active = new Object();
        BindingPlan plan = new BindingPlan(List.of(), List.of(edge(Metadata.class, "revision", null), edge(Metadata.class, "active", graph)));
        assertThrows(IllegalArgumentException.class, () -> boundary.bindAndAcquire("helper", plan));
        Lease lease = ledger.acquire("control", List.of(resource));
        call("revision", new Class<?>[]{long.class}, 0L); call("active", new Class<?>[]{Object.class}, Metadata.active); held(lease);
        assertEquals(1, ledger.receipt(lease).leaseGeneration()); assertEquals(0, boundary.boundObjects());
    }
    @Test void capacityAndOverlapFailuresPublishNoStaticEdge() throws Exception {
        boundary = new WriteBoundary(ledger, 1);
        Field installed = BoundaryHooks.class.getDeclaredField("boundary"); installed.setAccessible(true);
        installed.set(null, boundary);
        var plan = new BindingPlan(List.of(), List.of(edge(Metadata.class, "active", null), edge(Metadata.class, "revision", null)));
        assertThrows(IllegalStateException.class, () -> boundary.bindAndAcquire("helper", plan));
        Lease lease = ledger.acquire("control", List.of(resource));
        call("active", new Class<?>[]{Object.class}, Metadata.active); held(lease);
        var one = new BindingPlan(List.of(), List.of(edge(Metadata.class, "active", null)));
        assertThrows(IllegalStateException.class, () -> boundary.bindAndAcquire("overlap", one));
        call("active", new Class<?>[]{Object.class}, Metadata.active); held(lease);
        ledger.release(lease); held(boundary.bindAndAcquire("helper", one));
    }
    @Test void legacyWholeClassBindingStillCatchesUnrelatedStaticFieldsWithExactEdgesPresent() throws Exception {
        Lease initial = fixed("active"); ledger.release(initial);
        boundary.bind(Metadata.class, List.of(resource));
        Lease lease = ledger.acquire("helper", List.of(resource));
        call("unrelated", new Class<?>[]{int.class}, 4); lost(lease);
    }
    @Test void inFlightStaticAttemptDeniesAdmissionThenAllowsFreshGeneration() throws Exception {
        Object pending = BoundaryHooks.beforeStatic(Metadata.class, "active", "Ljava/lang/Object;", null, "pending");
        try { assertThrows(IllegalStateException.class, () -> fixed("active")); }
        finally { BoundaryHooks.after(pending); }
        held(fixed("active"));
    }
    @Test void staticInitializationDuringGraphReadRejectsEntireAdmissionWithoutLeakingEarlierEdges() throws Exception {
        byte[] transformed = new StoreTransformer().transform(bytes(Late.class));
        Class<?> late = new ClassLoader(getClass().getClassLoader()) {
            Class<?> define() { return defineClass(null, transformed, 0, transformed.length); }
        }.define();
        var terminal = new BindingPlan.Edge(late, late.getField("active"), Set.of(resource), graph);
        var plan = new BindingPlan(List.of(), List.of(edge(Metadata.class, "active", null), terminal));
        // Reflective static read initializes the actual transformed class. Its
        // completed initial stores change the stamp even with no writes left in flight.
        assertThrows(IllegalStateException.class, () -> boundary.bindAndAcquire("helper", plan));
        assertEquals(0, boundary.boundObjects());
        Lease control = ledger.acquire("control", List.of(resource));
        call("active", new Class<?>[]{Object.class}, Metadata.active); held(control);
        ledger.release(control);
        Lease lease = boundary.bindAndAcquire("helper", plan); held(lease);
        call("array", new Class<?>[]{int[].class}, late.getField("active").get(null)); lost(lease);
    }
}
