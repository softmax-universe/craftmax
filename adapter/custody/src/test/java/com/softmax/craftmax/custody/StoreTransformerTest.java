package com.softmax.craftmax.custody;

import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;
import java.io.*;
import java.lang.reflect.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.*;
import org.objectweb.asm.*;
import org.objectweb.asm.Type;
import static org.objectweb.asm.Opcodes.*;

/** Real verified bytecode execution, not calls to a mock boundary. */
class StoreTransformerTest {
    private static CustodyLedger ledger;
    private static WriteBoundary boundary;
    private static Class<?> writerClass;
    private static final AtomicInteger ids = new AtomicInteger();
    private Object writer;
    @BeforeAll static void transformAndLoad() throws Exception {
        ledger = new CustodyLedger(() -> true, 512);
        boundary = new WriteBoundary(ledger, 512);
        BoundaryHooks.install(boundary);
        byte[] original;
        try (InputStream in = StoreTransformerTest.class.getResourceAsStream("fixture/StorageWriter.class")) {
            original = Objects.requireNonNull(in).readAllBytes();
        }
        byte[] transformed = new StoreTransformer().transform(original);
        writerClass = new ClassLoader(StoreTransformerTest.class.getClassLoader()) {
            Class<?> loadTransformed() { return defineClass(null, transformed, 0, transformed.length); }
        }.loadTransformed();
    }
    @BeforeEach void createWriter() throws Exception { writer = writerClass.getConstructor().newInstance(); }
    private void call(String name, Class<?>[] arguments, Object... values) throws Exception {
        writerClass.getMethod(name, arguments).invoke(writer, values);
    }
    private Lease bind(Object storage) {
        Resource resource = new Resource("test-storage", Integer.toString(ids.incrementAndGet()));
        boundary.bind(storage, List.of(resource));
        return ledger.acquire("helper", List.of(resource));
    }
    private List<Resource> resources(Lease lease) {
        return ledger.receipt(lease).resources().stream().map(Version::resource).toList();
    }
    private void lost(Lease lease) {
        assertEquals(State.LOST, ledger.receipt(lease).state());
        assertFalse(ledger.validate(ledger.receipt(lease)));
        ledger.release(lease);
    }

    @Test void putfieldDetectsEqualIntegerLongDoubleAndReferenceStores() throws Exception {
        for (Object[] row : List.of(new Object[]{"integer", int.class, 4},
                new Object[]{"wide", long.class, 9L}, new Object[]{"decimal", double.class, 3.5},
                new Object[]{"reference", Object.class, null})) {
            Lease lease = bind(writer);
            call((String)row[0], new Class<?>[]{(Class<?>)row[1]}, row[2]);
            lost(lease);
        }
    }
    @Test void putstaticDetectsEqualReplacement() throws Exception {
        Lease lease = bind(writerClass);
        call("global", new Class<?>[]{int.class}, 0);
        lost(lease);
    }
    @Test void everyArrayStoreOpcodeAndBooleanArrayVerifyAndDetect() throws Exception {
        Object[][] cases = {
            {new int[]{1}, int.class, 1}, {new long[]{1}, long.class, 1L},
            {new float[]{1}, float.class, 1f}, {new double[]{1}, double.class, 1d},
            {new byte[]{1}, byte.class, (byte)1}, {new boolean[]{true}, boolean.class, true},
            {new char[]{'x'}, char.class, 'x'}, {new short[]{1}, short.class, (short)1},
            {new Object[]{"x"}, Object.class, "x"}
        };
        for (Object[] row : cases) {
            Object array = row[0]; Lease lease = bind(array);
            call("array", new Class<?>[]{array.getClass(), (Class<?>)row[1]}, array, row[2]);
            lost(lease);
        }
    }
    @Test void rawArrayAliasRemainsWatched() throws Exception {
        int[] backing = {1}; int[] oldAlias = backing;
        Lease lease = bind(backing);
        call("array", new Class<?>[]{int[].class, int.class}, oldAlias, 1);
        lost(lease);
    }
    @Test void systemArraycopyAndArraysFillCannotBypassArrayBarrier() throws Exception {
        int[] array = {1}; Lease lease = bind(array);
        call("arraycopy", new Class<?>[]{Object.class, Object.class}, new int[]{1}, array);
        lost(lease);
        lease = bind(array);
        call("fill", new Class<?>[]{int[].class, int.class}, array, 1);
        lost(lease);
    }
    @Test void jdkListMapAndCollectionsWritesAreDetectedEvenIfNoContentChanges() throws Exception {
        List<Object> list = new ArrayList<>(List.of("value"));
        Map<String,Object> map = new HashMap<>(Map.of("key", "value"));
        Lease lease = bind(list);
        call("list", new Class<?>[]{List.class, Object.class}, list, "value"); lost(lease);
        lease = bind(map);
        call("map", new Class<?>[]{Map.class, Object.class}, map, "value"); lost(lease);
        lease = bind(map);
        call("mapNoOp", new Class<?>[]{Map.class}, map); lost(lease);
        lease = bind(list);
        call("copy", new Class<?>[]{List.class, List.class}, list, List.of("value")); lost(lease);
    }
    @Test void directReflectiveFieldWriteAtInstrumentedCallSiteIsDetected() throws Exception {
        Lease lease = bind(writer);
        call("reflective", new Class<?>[]{Object.class, int.class}, writer, 4);
        lost(lease);
    }
    @Test void branchAndExceptionStackMapsRemainValid() throws Exception {
        Lease lease = bind(writer);
        call("branch", new Class<?>[]{boolean.class, int.class}, true, 4); lost(lease);
        lease = bind(writer);
        call("branch", new Class<?>[]{boolean.class, int.class}, false, 9); lost(lease);
    }
    @Test void authorizedNativeCommitPreservesCustodyAndTagsNewAlias() throws Exception {
        Lease lease = bind(writer);
        int[] newlyAssigned = {2};
        ledger.helperWrite(lease, resources(lease), () -> true,
            () -> call("reference", new Class<?>[]{Object.class}, (Object)newlyAssigned));
        assertEquals(State.HELD, ledger.receipt(lease).state());
        assertTrue(ledger.validate(ledger.receipt(lease)));
        // The field assignment hooked before publication; a raw array alias was
        // already associated with the protected resource when it became visible.
        call("array", new Class<?>[]{int[].class, int.class}, newlyAssigned, 2);
        lost(lease);
    }
    // Exact trusted commit anchors: the callback path must not inherit this class's identity.
    private void trustedCommit(boolean callback) throws Exception {
        if (callback) {
            Runnable foreign = () -> {
                try { call("integer", new Class<?>[]{int.class}, 4); }
                catch (Exception e) { throw new AssertionError(e); }
            };
            writerClass.getMethod("callback", Runnable.class).invoke(writer, foreign);
        } else writerClass.getMethod("integer", int.class).invoke(writer, 4);
    }
    @Test void stackProvenanceGrantsNativeCommitButDeniesSameThreadCallback() throws Exception {
        WriterProvenance provenance = new WriterProvenance(StoreTransformerTest.class,
            "trustedCommit", "(Z)V", List.of(writerClass));
        Lease lease = bind(writer);
        ledger.helperWrite(lease, resources(lease), provenance, () -> trustedCommit(false));
        assertEquals(State.HELD, ledger.receipt(lease).state());
        ledger.helperWrite(lease, resources(lease), provenance, () -> trustedCommit(true));
        lost(lease);
    }
    @Test void unboundObjectRemainsWritable() throws Exception {
        Object detached = writerClass.getConstructor().newInstance();
        Lease lease = bind(writer);
        writerClass.getMethod("integer", int.class).invoke(detached, 12);
        assertTrue(ledger.validate(ledger.receipt(lease)));
        ledger.release(lease);
    }
    @Test void legacyClassVersionCanEncodeInjectedClassLiteral() throws Exception {
        org.objectweb.asm.ClassWriter bytes = new org.objectweb.asm.ClassWriter(0);
        bytes.visit(org.objectweb.asm.Opcodes.V1_4, org.objectweb.asm.Opcodes.ACC_PUBLIC,
            "legacy/Storage", null, "java/lang/Object", null);
        bytes.visitField(org.objectweb.asm.Opcodes.ACC_PUBLIC | org.objectweb.asm.Opcodes.ACC_STATIC,
            "value", "I", null, null).visitEnd();
        var method = bytes.visitMethod(org.objectweb.asm.Opcodes.ACC_STATIC, "<clinit>", "()V", null, null);
        method.visitCode(); method.visitInsn(org.objectweb.asm.Opcodes.ICONST_1);
        method.visitFieldInsn(org.objectweb.asm.Opcodes.PUTSTATIC, "legacy/Storage", "value", "I");
        method.visitInsn(org.objectweb.asm.Opcodes.RETURN); method.visitMaxs(1, 0); method.visitEnd(); bytes.visitEnd();
        byte[] transformed = new StoreTransformer().transform(bytes.toByteArray());
        Class<?> legacy = new ClassLoader(StoreTransformerTest.class.getClassLoader()) {
            Class<?> define() { return defineClass(null, transformed, 0, transformed.length); }
        }.define();
        assertEquals(1, legacy.getField("value").get(null));
    }
    @Test void bindingCapacityFailureInvalidatesAllReceipts() {
        CustodyLedger limited = new CustodyLedger(() -> true, 4);
        WriteBoundary small = new WriteBoundary(limited, 1);
        Resource resource = new Resource("test", "bounded");
        small.bind(new Object(), List.of(resource));
        Lease lease = limited.acquire("helper", List.of(resource));
        assertThrows(IllegalStateException.class, () -> small.bind(new Object(), List.of(resource)));
        assertEquals(State.LOST, limited.receipt(lease).state());
    }

    @Test void acquisitionCannotRaceInFlightForeignMutationOrInitiallyUnleasedMutation() throws Exception {
        for (boolean initiallyLeased : List.of(true, false)) {
            CountDownLatch entered = new CountDownLatch(1), finish = new CountDownLatch(1);
            List<Object> storage = new AbstractList<>() {
                private Object value = "same";
                public int size() { return 1; }
                public Object get(int index) { return value; }
                public Object set(int index, Object next) {
                    entered.countDown();
                    try { if (!finish.await(5, TimeUnit.SECONDS)) throw new AssertionError("test writer timed out"); }
                    catch (InterruptedException e) { throw new AssertionError(e); }
                    Object old = value; value = next; return old;
                }
            };
            Resource resource = new Resource("in-flight", Integer.toString(ids.incrementAndGet()));
            boundary.bind(storage, List.of(resource));
            Lease old = initiallyLeased ? ledger.acquire("helper", List.of(resource)) : null;
            try (ExecutorService workers = Executors.newSingleThreadExecutor()) {
                Future<?> pending = workers.submit(() -> {
                    try { call("list", new Class<?>[]{List.class, Object.class}, storage, "same"); }
                    catch (Exception e) { throw new AssertionError(e); }
                });
                try {
                    assertTrue(entered.await(5, TimeUnit.SECONDS));
                    if (old != null) assertEquals(State.LOST, ledger.receipt(old).state());
                    assertThrows(IllegalStateException.class, () -> ledger.acquire("replacement", List.of(resource)));
                } finally { finish.countDown(); }
                pending.get(5, TimeUnit.SECONDS);
            }
            Lease fresh = ledger.acquire("replacement", List.of(resource));
            assertTrue(ledger.validate(ledger.receipt(fresh)));
            ledger.release(fresh);
        }
    }

    private Class<?> loadGenerated(ClassWriter bytes) {
        bytes.visitEnd();
        byte[] transformed = new StoreTransformer().transform(bytes.toByteArray());
        return new ClassLoader(StoreTransformerTest.class.getClassLoader()) {
            Class<?> define() { return defineClass(null, transformed, 0, transformed.length); }
        }.define();
    }
    @Test void constructorArgumentStoresBeforeSuperStillFenceExistingArrayAndObject() throws Exception {
        ClassWriter bytes = new ClassWriter(ClassWriter.COMPUTE_FRAMES);
        bytes.visit(V21, ACC_PUBLIC, "probe/PreSuper", null, "java/lang/Object", null);
        var ctor = bytes.visitMethod(ACC_PUBLIC, "<init>", "([ILjava/util/List;)V", null, null);
        ctor.visitCode();
        ctor.visitVarInsn(ALOAD, 1); ctor.visitInsn(ICONST_0); ctor.visitInsn(ICONST_1); ctor.visitInsn(IASTORE);
        ctor.visitVarInsn(ALOAD, 2); ctor.visitInsn(ICONST_0); ctor.visitLdcInsn("same");
        ctor.visitMethodInsn(INVOKEINTERFACE, "java/util/List", "set", "(ILjava/lang/Object;)Ljava/lang/Object;", true);
        ctor.visitInsn(POP);
        ctor.visitVarInsn(ALOAD, 0); ctor.visitMethodInsn(INVOKESPECIAL, "java/lang/Object", "<init>", "()V", false);
        ctor.visitInsn(RETURN); ctor.visitMaxs(0, 0); ctor.visitEnd();
        Class<?> type = loadGenerated(bytes);
        int[] array = {1}; List<Object> list = new ArrayList<>(List.of("same"));
        Lease arrayLease = bind(array), listLease = bind(list);
        type.getConstructor(int[].class, List.class).newInstance(array, list);
        lost(arrayLease); lost(listLease);
    }
    @Test void inheritedSymbolicStaticOwnerResolvesActualDeclaringStorage() throws Exception {
        String childName = "probe/InheritedStatic";
        ClassWriter bytes = new ClassWriter(ClassWriter.COMPUTE_FRAMES);
        bytes.visit(V21, ACC_PUBLIC, childName, null, Type.getInternalName(writerClass), null);
        var method = bytes.visitMethod(ACC_PUBLIC | ACC_STATIC, "write", "()V", null, null);
        method.visitCode(); method.visitInsn(ICONST_0);
        method.visitFieldInsn(PUTSTATIC, childName, "global", "I");
        method.visitInsn(RETURN); method.visitMaxs(0, 0); method.visitEnd(); bytes.visitEnd();
        byte[] transformed = new StoreTransformer().transform(bytes.toByteArray(), writerClass.getClassLoader());
        Class<?> child = new ClassLoader(writerClass.getClassLoader()) {
            Class<?> define() { return defineClass(null, transformed, 0, transformed.length); }
        }.define();
        Lease lease = bind(writerClass);
        child.getMethod("write").invoke(null);
        lost(lease);
    }
    @Test void reflectiveStaticNullReceiverResolvesDeclaringStorage() throws Exception {
        Lease lease = bind(writerClass);
        call("reflectiveStatic", new Class<?>[]{Class.class, int.class}, writerClass, 0);
        lost(lease);
    }
    private void largeCommit(Class<?> type, int[] array) throws Exception {
        type.getMethod("write", int[].class).invoke(null, array);
    }
    @Test void oversizedArrayMethodIsOutlinedWithoutDroppingAnyBarrier() throws Exception {
        ClassWriter bytes = new ClassWriter(ClassWriter.COMPUTE_FRAMES);
        bytes.visit(V21, ACC_PUBLIC, "probe/OversizedArrays", null, "java/lang/Object", null);
        var method = bytes.visitMethod(ACC_PUBLIC | ACC_STATIC, "write", "([I)V", null, null);
        method.visitCode();
        for (int i = 0; i < 2500; i++) {
            method.visitVarInsn(ALOAD, 0); method.visitInsn(ICONST_0); method.visitInsn(ICONST_1); method.visitInsn(IASTORE);
        }
        method.visitInsn(RETURN); method.visitMaxs(0, 0); method.visitEnd();
        Class<?> type = loadGenerated(bytes);
        int[] array = {1}; Lease lease = bind(array);
        WriterProvenance provenance = new WriterProvenance(StoreTransformerTest.class,
            "largeCommit", "(Ljava/lang/Class;[I)V", List.of(type));
        ledger.helperWrite(lease, resources(lease), provenance, () -> largeCommit(type, array));
        assertTrue(ledger.validate(ledger.receipt(lease)));
        assertEquals(2500, ledger.receipt(lease).helperWrites());
        largeCommit(type, array); lost(lease);
        Lease fresh = bind(array);
        assertTrue(ledger.validate(ledger.receipt(fresh)));
        ledger.release(fresh);
    }
    @Test void outlinedByteAndBooleanStoresPreserveJvmTruncationAndCompleteExceptions() {
        byte[] bytes = {1}; boolean[] booleans = {true};
        Lease byteLease = bind(bytes), boolLease = bind(booleans);
        BoundaryHooks.array84(bytes, 0, 257, "outlined byte");
        BoundaryHooks.array84(booleans, 0, 2, "outlined boolean");
        assertEquals(1, bytes[0]); assertFalse(booleans[0]);
        lost(byteLease); lost(boolLease);
        Lease fresh = bind(bytes);
        assertThrows(ArrayIndexOutOfBoundsException.class, () -> BoundaryHooks.array84(bytes, 1, 1, "out of bounds"));
        lost(fresh);
        Lease after = bind(bytes); ledger.release(after);
    }
    @Test void bootstrapMethodReferencesRetainedBeforeAdmissionStillFenceEqualWrites() throws Exception {
        Map<String,Object> map = new HashMap<>(); map.put("key", "same");
        @SuppressWarnings("unchecked")
        var put = (java.util.function.BiFunction<String,Object,Object>) writerClass
            .getMethod("mapReference", Map.class).invoke(writer, map);
        Lease lease = bind(map);
        assertEquals("same", put.apply("key", "same")); lost(lease);
        @SuppressWarnings("unchecked")
        var fill = (java.util.function.BiConsumer<int[],Integer>) writerClass.getMethod("fillReference").invoke(writer);
        int[] array = {1}; lease = bind(array); fill.accept(array, 1); lost(lease);
        List<Object> list = new ArrayList<>();
        @SuppressWarnings("unchecked")
        var add = (java.util.function.Consumer<Object>) writerClass.getMethod("listReference", List.class).invoke(writer, list);
        lease = bind(list); add.accept("value"); assertEquals(List.of("value"), list); lost(lease);
    }

    @Test void reflectiveStaticBulkSortLosesBeforeComparatorRunsAndSparesOtherResource() throws Exception {
        List<Object> list = new ArrayList<>(List.of("same", "same"));
        Object[] array = {"same", "same"}, other = {"unrelated"};
        Lease untouched = bind(other); Receipt original = ledger.receipt(untouched);
        Lease lease = bind(list); Lease listLease = lease;
        Comparator<Object> listComparator = (a,b) -> {
            assertEquals(State.LOST, ledger.receipt(listLease).state(), "loss must precede JDK comparator callback");
            return 0;
        };
        call("reflectedSort", new Class<?>[]{List.class, Comparator.class}, list, listComparator);
        lost(lease); assertTrue(ledger.validate(original));
        lease = bind(array); Lease arrayLease = lease;
        Comparator<Object> arrayComparator = (a,b) -> {
            assertEquals(State.LOST, ledger.receipt(arrayLease).state(), "loss must precede JDK comparator callback");
            return 0;
        };
        call("reflectedArraySort", new Class<?>[]{Object[].class, Comparator.class}, array, arrayComparator);
        lost(lease); assertTrue(ledger.validate(original)); ledger.release(untouched);
    }

    @Test void inheritedReceiverReferenceAndReflectedBootstrapWritersAreFenced() throws Exception {
        NavigableMap<String,Object> map = new TreeMap<>(); map.put("key", "same");
        @SuppressWarnings("unchecked")
        var put = (java.util.function.BiFunction<String,Object,Object>) writerClass
            .getMethod("inheritedReference", NavigableMap.class).invoke(writer, map);
        Lease lease = bind(map); assertEquals("same", put.apply("key", "same")); lost(lease);
        lease = bind(map); call("reflectedMap", new Class<?>[]{Map.class}, map); lost(lease);
        int[] integers = {1}; lease = bind(integers);
        call("reflectedFill", new Class<?>[]{int[].class}, integers); lost(lease);
        Object[] array = {"same"}; lease = bind(array);
        call("reflectedCopy", new Class<?>[]{Object[].class}, (Object)array); lost(lease);
        Lease fresh = bind(array); assertTrue(ledger.validate(ledger.receipt(fresh))); ledger.release(fresh);
    }

    @Test void serializableBootstrapWriterReferenceFailsClosedRatherThanBreakingDeserialization() throws Exception {
        try (InputStream input = StoreTransformerTest.class.getResourceAsStream("fixture/SerializableWriter.class")) {
            IllegalStateException failure = assertThrows(IllegalStateException.class,
                () -> new StoreTransformer().transform(input.readAllBytes()));
            assertTrue(failure.getMessage().contains("serializable bootstrap writer"));
        }
    }

    @Test void reflectiveArrayAndVarHandleWritesFenceOnlyTheirDestination() throws Exception {
        Object[] array = {"same"}, unrelated = {"same"};
        Lease lease = bind(array), other = bind(unrelated);
        Receipt untouched = ledger.receipt(other);
        call("reflectiveArray", new Class<?>[]{Object.class}, (Object)array);
        assertEquals("same", array[0]); lost(lease); assertTrue(ledger.validate(untouched));
        lease = bind(array);
        var handle = java.lang.invoke.MethodHandles.arrayElementVarHandle(Object[].class);
        call("varHandleWrite", new Class<?>[]{java.lang.invoke.VarHandle.class, Object[].class}, handle, array);
        lost(lease); assertTrue(ledger.validate(untouched));
        Lease next = bind(array); assertTrue(ledger.validate(ledger.receipt(next)));
        ledger.release(next); ledger.release(other);
    }

    @Test void unknownMethodHandleStopsEpochBeforeSameValueMutation() throws Exception {
        Field installed = BoundaryHooks.class.getDeclaredField("boundary"); installed.setAccessible(true);
        CustodyLedger isolated = new CustodyLedger(() -> true, 16);
        WriteBoundary watched = new WriteBoundary(isolated, 64);
        Map<String,Object> map = new HashMap<>(); map.put("key", "same");
        Resource resource = new Resource("map", "opaque");
        watched.bind(map, List.of(resource)); Lease lease = isolated.acquire("helper", List.of(resource));
        Receipt old = isolated.receipt(lease);
        var handle = java.lang.invoke.MethodHandles.lookup().findVirtual(Map.class, "put",
            java.lang.invoke.MethodType.methodType(Object.class, Object.class, Object.class))
            .asType(java.lang.invoke.MethodType.methodType(void.class, Map.class, String.class, Object.class));
        installed.set(null, watched);
        try {
            call("handleWrite", new Class<?>[]{java.lang.invoke.MethodHandle.class, Map.class}, handle, map);
            assertEquals("same", map.get("key"));
            assertEquals(State.LOST, isolated.receipt(lease).state());
            assertFalse(isolated.validate(old));
            assertThrows(IllegalStateException.class, () -> isolated.acquire("helper", List.of(resource)));
        } finally { installed.set(null, boundary); }
    }

    private void methodReferenceCommit(Runnable callback) throws Exception {
        writerClass.getMethod("callback", Runnable.class).invoke(writer, callback);
    }
    @Test void hiddenMethodReferenceCallbackCannotBorrowNativeWriterIdentity() throws Exception {
        Lease lease = bind(writer);
        Runnable foreign = (Runnable)writerClass.getMethod("referenceCallback").invoke(writer);
        WriterProvenance provenance = new WriterProvenance(StoreTransformerTest.class,
            "methodReferenceCommit", "(Ljava/lang/Runnable;)V", List.of(writerClass));
        ledger.helperWrite(lease, resources(lease), provenance, () -> methodReferenceCommit(foreign));
        lost(lease);
    }
}
