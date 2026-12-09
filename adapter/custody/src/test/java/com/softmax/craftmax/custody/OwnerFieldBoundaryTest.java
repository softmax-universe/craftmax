package com.softmax.craftmax.custody;

import java.io.*;
import java.lang.invoke.*;
import java.lang.reflect.*;
import java.util.*;
import org.junit.jupiter.api.*;
import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

/** Actual transformed stores; owner identity is not whole-object custody. */
class OwnerFieldBoundaryTest {
    public static class Owner {
        public Object storage;
        public int tick;
        public long lifecycle;
    }
    public static class Shadow extends Owner { public Object storage; }
    public static class Writer {
        public void storage(Owner o, Object value) { o.storage = value; }
        public void tick(Owner o, int value) { o.tick = value; }
        public void lifecycle(Owner o, long value) { o.lifecycle = value; }
        public void shadow(Shadow o, Object value) { o.storage = value; }
        public void reflect(Field f, Object o, Object value) throws Exception { f.set(o, value); }
        public void reflectLong(Field f, Object o, long value) throws Exception { f.setLong(o, value); }
        public void handle(VarHandle h, Owner o, Object value) { h.set(o, value); }
        public void primitiveHandle(VarHandle h, Owner o, Object value) { h.set(o, value); }
        public void array(int[] array) { array[0] = array[0]; }
    }
    private Object previous, writer;
    private Class<?> type;
    private CustodyLedger ledger;
    private WriteBoundary boundary;
    private NativeGraph graph;
    private final Resource r = new Resource("owner-field", "one");
    @BeforeEach void setup() throws Exception {
        var f = BoundaryHooks.class.getDeclaredField("boundary"); f.setAccessible(true);
        previous = f.get(null); f.set(null, null);
        ledger = new CustodyLedger(() -> true, 32); boundary = new WriteBoundary(ledger, 256);
        BoundaryHooks.install(boundary);
        graph = new NativeGraph(value -> {
            if (value instanceof int[]) return List.of();
            if (value instanceof Object[] array) return Arrays.asList(array);
            throw new IllegalArgumentException("unknown storage " + value.getClass());
        }, 128, 256);
        byte[] bytes;
        try (InputStream in = Writer.class.getResourceAsStream("/" + Writer.class.getName().replace('.', '/') + ".class")) {
            bytes = new StoreTransformer().transform(in.readAllBytes());
        }
        type = new ClassLoader(getClass().getClassLoader()) {
            Class<?> define() { return defineClass(null, bytes, 0, bytes.length); }
        }.define();
        writer = type.getConstructor().newInstance();
    }
    @AfterEach void restore() throws Exception {
        var f = BoundaryHooks.class.getDeclaredField("boundary"); f.setAccessible(true); f.set(null, previous);
    }
    private void call(String name, Class<?>[] args, Object... values) throws Exception {
        type.getMethod(name, args).invoke(writer, values);
    }
    private Lease bind(Owner owner, String name) throws Exception {
        boundary.bindField(owner, Owner.class.getField(name), List.of(r), graph);
        return ledger.acquire("helper", List.of(r));
    }
    private void held(Lease lease) { assertTrue(ledger.validate(ledger.receipt(lease)), () -> ledger.receipt(lease).toString()); }
    private void lost(Lease lease) { assertEquals(State.LOST, ledger.receipt(lease).state()); }

    @Test void unrelatedTickAndOtherOwnerDoNotRevokeButIdenticalOwnerStoreDoes() throws Exception {
        Owner o = new Owner(); o.storage = new int[]{1}; Lease lease = bind(o, "storage");
        call("tick", new Class<?>[]{Owner.class, int.class}, o, 5); held(lease);
        call("storage", new Class<?>[]{Owner.class, Object.class}, new Owner(), new int[]{1}); held(lease);
        call("storage", new Class<?>[]{Owner.class, Object.class}, o, o.storage); lost(lease);
    }
    @Test void nullAndPrimitiveOwnerEdgesStillDetectIdenticalStores() throws Exception {
        Owner o = new Owner(); Lease lease = bind(o, "storage");
        call("storage", new Class<?>[]{Owner.class, Object.class}, o, null); lost(lease);
        ledger.release(lease); lease = bind(o, "lifecycle");
        call("tick", new Class<?>[]{Owner.class, int.class}, o, 5); held(lease);
        call("lifecycle", new Class<?>[]{Owner.class, long.class}, o, 0L); lost(lease);
    }
    @Test void fieldShadowingDoesNotBorrowTheBaseEdge() throws Exception {
        Shadow o = new Shadow(); ((Owner)o).storage = new int[]{1}; Lease lease = bind(o, "storage");
        call("shadow", new Class<?>[]{Shadow.class, Object.class}, o, new int[]{1}); held(lease);
        call("storage", new Class<?>[]{Owner.class, Object.class}, o, ((Owner)o).storage); lost(lease);
    }
    @Test void reflectionUsesExactDeclaringFieldAndVarHandleConservativelyUsesOwner() throws Exception {
        Owner o = new Owner(); o.storage = new int[]{1}; Lease lease = bind(o, "storage");
        call("reflect", new Class<?>[]{Field.class, Object.class, Object.class}, Owner.class.getField("tick"), o, 3); held(lease);
        call("reflect", new Class<?>[]{Field.class, Object.class, Object.class}, Owner.class.getField("storage"), o, o.storage); lost(lease);
        ledger.release(lease); lease = bind(o, "storage");
        VarHandle h = MethodHandles.lookup().findVarHandle(Owner.class, "storage", Object.class);
        call("handle", new Class<?>[]{VarHandle.class, Owner.class, Object.class}, h, o, o.storage); lost(lease);
    }
    @Test void helperReplacementClosesNewDescendantsAndRetainsOldAlias() throws Exception {
        for (boolean oldAlias : List.of(true, false)) {
            Owner o = new Owner(); int[] old = {1}, next = {2}; o.storage = new Object[]{old};
            Lease lease = bind(o, "storage"); Receipt prior = ledger.receipt(lease);
            ledger.helperWrite(lease, prior, List.of(r), () -> true,
                () -> call("storage", new Class<?>[]{Owner.class, Object.class}, o, new Object[]{next}));
            held(lease); assertFalse(ledger.validate(prior));
            call("array", new Class<?>[]{int[].class}, oldAlias ? old : next); lost(lease); ledger.release(lease);
        }
    }
    @Test void reflectedPrimitiveBoxIsNotPublishedAsANativeReference() throws Exception {
        Owner o = new Owner(); Lease lease = bind(o, "lifecycle");
        call("reflect", new Class<?>[]{Field.class, Object.class, Object.class}, Owner.class.getField("lifecycle"), o, 7L);
        lost(lease); assertEquals(7L, o.lifecycle); ledger.release(lease);
        Lease helper = bind(o, "lifecycle");
        ledger.helperWrite(helper, ledger.receipt(helper), List.of(r), () -> true,
            () -> call("reflect", new Class<?>[]{Field.class, Object.class, Object.class}, Owner.class.getField("lifecycle"), o, 8L));
        held(helper); assertEquals(8L, o.lifecycle);
        ledger.helperWrite(helper, ledger.receipt(helper), List.of(r), () -> true,
            () -> call("reflectLong", new Class<?>[]{Field.class, Object.class, long.class}, Owner.class.getField("lifecycle"), o, 9L));
        held(helper); assertEquals(9L, o.lifecycle);
    }
    @Test void adaptedPrimitiveVarHandleDoesNotPublishBoxedValue() throws Exception {
        Owner o = new Owner(); Lease lease = bind(o, "lifecycle");
        VarHandle h = MethodHandles.lookup().findVarHandle(Owner.class, "lifecycle", long.class);
        call("primitiveHandle", new Class<?>[]{VarHandle.class, Owner.class, Object.class}, h, o, 7L);
        lost(lease); assertEquals(7L, o.lifecycle); ledger.release(lease);
        Lease helper = bind(o, "lifecycle");
        ledger.helperWrite(helper, ledger.receipt(helper), List.of(r), () -> true,
            () -> call("primitiveHandle", new Class<?>[]{VarHandle.class, Owner.class, Object.class}, h, o, 8L));
        held(helper); assertEquals(8L, o.lifecycle);
    }
    @Test void symbolicInheritedOwnerWithMissingOptionalFieldTypeStillExecutes() throws Exception {
        // A valid PUTFIELD need not resolve unrelated field descriptors.
        var cw = new org.objectweb.asm.ClassWriter(0);
        String name = "ownerprobe/OptionalOwner", base = org.objectweb.asm.Type.getInternalName(Owner.class);
        cw.visit(65, 1, name, null, base, null);
        cw.visitField(1, "optional", "Lmissing/OptionalType;", null, null).visitEnd();
        var m = cw.visitMethod(1, "<init>", "()V", null, null); m.visitCode();
        m.visitVarInsn(25, 0); m.visitMethodInsn(183, base, "<init>", "()V", false);
        m.visitInsn(177); m.visitMaxs(1, 1); m.visitEnd();
        m = cw.visitMethod(1, "replace", "(Ljava/lang/Object;)V", null, null); m.visitCode();
        m.visitVarInsn(25, 0); m.visitVarInsn(25, 1); m.visitFieldInsn(181, name, "storage", "Ljava/lang/Object;");
        m.visitInsn(177); m.visitMaxs(2, 2); m.visitEnd(); cw.visitEnd();
        byte[] input = cw.toByteArray();
        Class<?> optional = new ClassLoader(getClass().getClassLoader()) {
            Class<?> define() {
                NativeInputs.record(this, name, input);
                byte[] transformed = new StoreTransformer().transform(input, this);
                return defineClass(null, transformed, 0, transformed.length);
            }
        }.define();
        Owner o = (Owner)optional.getConstructor().newInstance(); o.storage = new int[]{1};
        Lease lease = bind(o, "storage");
        optional.getMethod("replace", Object.class).invoke(o, o.storage);
        lost(lease);
    }
    @Test void closureFailureDoesNotPublishAnEdgeOrGraphPolicy() throws Exception {
        Owner o = new Owner(); o.storage = new Object();
        assertThrows(IllegalArgumentException.class, () -> bind(o, "storage"));
        // If a partial edge had leaked, this otherwise unrelated write would revoke.
        Lease lease = ledger.acquire("helper", List.of(r));
        call("storage", new Class<?>[]{Owner.class, Object.class}, o, null); held(lease);
    }
    @Test void ownerEdgeOnlyBindingsStillStopEpochOnOpaqueMutation() throws Exception {
        Owner o = new Owner(); Lease lease = bind(o, "storage");
        try (Write ignored = boundary.opaque("unknown native writer")) { lost(lease); }
        assertThrows(IllegalStateException.class, () -> ledger.acquire("next", List.of(r)));
    }
    @Test void bindAndAcquireRejectAnAlreadyAdmittedOwnerStore() throws Exception {
        Owner o = new Owner();
        try (Write ignored = boundary.before(o, null, "pending unbound write")) {
            assertThrows(IllegalStateException.class, () -> bind(o, "storage"));
        }
        Lease lease = bind(o, "storage"); held(lease);
    }
}
