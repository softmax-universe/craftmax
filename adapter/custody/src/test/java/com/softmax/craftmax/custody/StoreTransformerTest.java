package com.softmax.craftmax.custody;

import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;
import java.io.*;
import java.lang.reflect.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.*;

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
}
