package com.softmax.craftmax.custody;

import static org.junit.jupiter.api.Assertions.*;
import static org.objectweb.asm.Opcodes.*;

import com.softmax.craftmax.custody.CustodyLedger.*;
import java.io.InputStream;
import java.lang.invoke.*;
import java.lang.reflect.Field;
import java.util.List;
import java.util.function.Consumer;
import org.junit.jupiter.api.*;
import org.objectweb.asm.*;

/** Execute actual JVM hidden definitions from an instrumented application factory.
 * In particular, definition before binding/admission must not leave a dormant raw writer. */
class HiddenDefinitionTest {
    @FunctionalInterface public interface Definition {
        MethodHandles.Lookup define(byte[] bytes, boolean initialize, MethodHandles.Lookup.ClassOption... options)
            throws IllegalAccessException;
    }
    @FunctionalInterface public interface DataDefinition {
        MethodHandles.Lookup define(byte[] bytes, Object data, boolean initialize, MethodHandles.Lookup.ClassOption... options)
            throws IllegalAccessException;
    }
    public static class Factory {
        public static MethodHandles.Lookup define(byte[] bytes, boolean initialize, MethodHandles.Lookup.ClassOption[] options)
                throws IllegalAccessException {
            return MethodHandles.lookup().defineHiddenClass(bytes, initialize, options);
        }
        public static MethodHandles.Lookup data(byte[] bytes, Object data, boolean initialize,
                MethodHandles.Lookup.ClassOption[] options) throws IllegalAccessException {
            return MethodHandles.lookup().defineHiddenClassWithClassData(bytes, data, initialize, options);
        }
        public static Definition reference() { return MethodHandles.lookup()::defineHiddenClass; }
        public static DataDefinition dataReference() { return MethodHandles.lookup()::defineHiddenClassWithClassData; }
    }

    private CustodyLedger ledger;
    private WriteBoundary boundary;
    private Field installed;
    private Object previous;
    private Class<?> factory;
    private int ids;

    @BeforeEach void setup() throws Exception {
        ledger = new CustodyLedger(() -> true, 128);
        boundary = new WriteBoundary(ledger, 128);
        installed = BoundaryHooks.class.getDeclaredField("boundary"); installed.setAccessible(true);
        previous = installed.get(null); installed.set(null, boundary);
        byte[] bytes = new StoreTransformer().transform(factoryBytes());
        factory = new ClassLoader(getClass().getClassLoader()) {
            Class<?> define() { return defineClass(null, bytes, 0, bytes.length); }
        }.define();
    }
    @AfterEach void restore() throws Exception { installed.set(null, previous); }

    private static byte[] factoryBytes() throws Exception {
        try (InputStream input = Factory.class.getResourceAsStream("/" + Factory.class.getName().replace('.', '/') + ".class")) {
            return input.readAllBytes();
        }
    }
    private Lease bind(Object storage) {
        Resource resource = new Resource("hidden-definition", Integer.toString(++ids));
        boundary.bind(storage, List.of(resource));
        return ledger.acquire("helper", List.of(resource));
    }
    private MethodHandles.Lookup define(boolean data, byte[] bytes, boolean initialize,
                                         MethodHandles.Lookup.ClassOption... options) throws Exception {
        return (MethodHandles.Lookup)(data
            ? factory.getMethod("data", byte[].class, Object.class, boolean.class, MethodHandles.Lookup.ClassOption[].class)
                .invoke(null, bytes, "class-data", initialize, options)
            : factory.getMethod("define", byte[].class, boolean.class, MethodHandles.Lookup.ClassOption[].class)
                .invoke(null, bytes, initialize, options));
    }
    @SuppressWarnings("unchecked")
    private Consumer<Object> consumer(MethodHandles.Lookup lookup) throws Exception {
        assertTrue(lookup.lookupClass().isHidden());
        return (Consumer<Object>) lookup.lookupClass().getConstructor().newInstance();
    }
    private void equalWriteLoses(Consumer<Object> writer, int[] array, Lease lease) {
        Receipt before = ledger.receipt(lease);
        writer.accept(array);
        assertArrayEquals(new int[]{1}, array, "counterexample must be identical-content, not a diff");
        assertEquals(State.LOST, ledger.receipt(lease).state());
        assertFalse(ledger.validate(before), "the exact pre-write receipt must be revoked");
        ledger.release(lease);
    }

    @Test void bothDefinitionsFenceEqualStoresDuringExistingLease() throws Exception {
        for (boolean data : List.of(false, true)) {
            int[] array = {1}; Lease lease = bind(array);
            equalWriteLoses(consumer(define(data, writerBytes(), true)), array, lease);
        }
    }
    @Test void bothDefinitionsRetainedBeforeBindingAndLeaseFenceEveryLaterAdmission() throws Exception {
        for (boolean data : List.of(false, true)) {
            Consumer<Object> writer = consumer(define(data, writerBytes(), false));
            int[] array = {1};
            for (int i = 0; i < 2; i++) equalWriteLoses(writer, array, bind(array));
        }
    }
    @Test void methodReferencesRetainedBeforeAdmissionTransformBothDefinitionVariants() throws Exception {
        Definition normal = (Definition)factory.getMethod("reference").invoke(null);
        DataDefinition data = (DataDefinition)factory.getMethod("dataReference").invoke(null);
        Consumer<Object> first = consumer(normal.define(writerBytes(), true));
        Consumer<Object> second = consumer(data.define(writerBytes(), "reference-data", true));
        int[] array = {1}; equalWriteLoses(first, array, bind(array));
        equalWriteLoses(second, array, bind(array));
    }
    @Test void ldcDefinitionHandlesRetainedBeforeAdmissionTransformBothVariants() throws Throwable {
        ClassWriter bytes = new ClassWriter(0);
        bytes.visit(V21, ACC_PUBLIC, "com/softmax/craftmax/custody/HiddenHandleFactory", null, "java/lang/Object", null);
        for (boolean data : List.of(false, true)) {
            var method = bytes.visitMethod(ACC_PUBLIC | ACC_STATIC, data ? "data" : "normal",
                "()Ljava/lang/invoke/MethodHandle;", null, null);
            method.visitCode();
            method.visitLdcInsn(new Handle(H_INVOKEVIRTUAL, "java/lang/invoke/MethodHandles$Lookup",
                data ? "defineHiddenClassWithClassData" : "defineHiddenClass",
                data ? "([BLjava/lang/Object;Z[Ljava/lang/invoke/MethodHandles$Lookup$ClassOption;)Ljava/lang/invoke/MethodHandles$Lookup;"
                    : "([BZ[Ljava/lang/invoke/MethodHandles$Lookup$ClassOption;)Ljava/lang/invoke/MethodHandles$Lookup;", false));
            method.visitInsn(ARETURN); method.visitMaxs(1, 0); method.visitEnd();
        }
        bytes.visitEnd();
        byte[] transformed = new StoreTransformer().transform(bytes.toByteArray());
        Class<?> handles = new ClassLoader(getClass().getClassLoader()) {
            Class<?> define() { return defineClass(null, transformed, 0, transformed.length); }
        }.define();
        for (boolean data : List.of(false, true)) {
            MethodHandle handle = (MethodHandle)handles.getMethod(data ? "data" : "normal").invoke(null);
            var options = new MethodHandles.Lookup.ClassOption[0];
            MethodHandles.Lookup lookup = (MethodHandles.Lookup)(data
                ? handle.invokeWithArguments(MethodHandles.lookup(), writerBytes(), "handle-data", true, options)
                : handle.invokeWithArguments(MethodHandles.lookup(), writerBytes(), true, options));
            Consumer<Object> writer = consumer(lookup);
            int[] array = {1}; equalWriteLoses(writer, array, bind(array));
        }
    }

    @Test void lookupPrivilegeOptionsClassDataSelfFramesAndSelfFieldsSurviveTransformation() throws Exception {
        MethodHandles.Lookup lookup = define(true, writerBytes(), false,
            MethodHandles.Lookup.ClassOption.NESTMATE, MethodHandles.Lookup.ClassOption.STRONG);
        Class<?> hidden = lookup.lookupClass();
        assertSame(factory.getNestHost(), hidden.getNestHost());
        assertTrue(lookup.hasFullPrivilegeAccess());
        Object writer = consumer(lookup);
        assertEquals("class-data", hidden.getMethod("data").invoke(null));
        assertSame(writer, hidden.getMethod("selfMerge", boolean.class).invoke(writer, true));
        assertEquals(Object.class, hidden.getMethod("selfMerge", boolean.class).invoke(writer, false).getClass());
        Lease lease = bind(writer); Receipt before = ledger.receipt(lease);
        hidden.getMethod("selfWrite").invoke(writer);
        assertEquals(State.LOST, ledger.receipt(lease).state()); assertFalse(ledger.validate(before));
        ledger.release(lease);
    }
    @Test void hiddenFactoryRecursivelyTransformsItsOwnHiddenDefinitions() throws Exception {
        Class<?> hiddenFactory = define(false, factoryBytes(), true).lookupClass();
        MethodHandles.Lookup writer = (MethodHandles.Lookup)hiddenFactory
            .getMethod("define", byte[].class, boolean.class, MethodHandles.Lookup.ClassOption[].class)
            .invoke(null, writerBytes(), true, new MethodHandles.Lookup.ClassOption[0]);
        int[] array = {1}; equalWriteLoses(consumer(writer), array, bind(array));
    }

    @Test void definitionBeforeBoundaryInstallationStillCarriesFutureWriteBarriers() throws Exception {
        installed.set(null, null);
        Consumer<Object> writer;
        try { writer = consumer(define(false, writerBytes(), true)); }
        finally { installed.set(null, boundary); }
        int[] array = {1}; equalWriteLoses(writer, array, bind(array));
    }
    @Test void unsupportedInputIsRejectedWithoutDefiningOriginalWriterOrPoisoningOrdinaryAdmission() throws Exception {
        byte[] original;
        try (InputStream input = getClass().getResourceAsStream("fixture/SerializableWriter.class")) {
            original = input.readAllBytes();
        }
        for (boolean data : List.of(false, true)) {
            var failure = assertThrows(java.lang.reflect.InvocationTargetException.class,
                () -> define(data, original, true));
            assertInstanceOf(IllegalStateException.class, failure.getCause());
            assertTrue(failure.getCause().getMessage().contains("serializable bootstrap writer"));
        }
        int[] array = {1}; Lease lease = bind(array);
        assertTrue(ledger.validate(ledger.receipt(lease))); ledger.release(lease);
    }
    @Test void suppliedBytesAreNotMutatedAndLookupAccessChecksAreNotElevated() throws Exception {
        byte[] original = writerBytes(), snapshot = original.clone();
        define(false, original, true); assertArrayEquals(snapshot, original);
        for (boolean data : List.of(false, true)) {
            assertThrows(IllegalAccessException.class, () -> {
                if (data) BoundaryHooks.defineHiddenClassWithClassData(MethodHandles.publicLookup(), original,
                    "data", true, new MethodHandles.Lookup.ClassOption[0]);
                else BoundaryHooks.defineHiddenClass(MethodHandles.publicLookup(), original,
                    true, new MethodHandles.Lookup.ClassOption[0]);
            });
        }
    }
    @Test void realBootstrapAgentTransformsHiddenDefinitionsAndKeepsProductionAdmissionDisabled() throws Exception {
        var directory = java.nio.file.Path.of(System.getenv("TMPDIR"));
        var input = java.nio.file.Files.createTempFile(directory, "hidden-writer-", ".class");
        var output = java.nio.file.Files.createTempFile(directory, "hidden-agent-", ".log");
        java.nio.file.Files.write(input, writerBytes("custodyprobe/GeneratedHiddenWriter"));
        var classes = java.nio.file.Path.of(getClass().getProtectionDomain().getCodeSource().getLocation().toURI());
        Process process = new ProcessBuilder(java.nio.file.Path.of(System.getProperty("java.home"), "bin", "java").toString(),
            "-XX:-CreateCoredumpOnCrash", "-Xverify:all", "-javaagent:" + System.getProperty("custody.agent"),
            "-cp", classes.toString(), "custodyprobe.HiddenDefinitionAgentProbe", input.toString())
            .redirectErrorStream(true).redirectOutput(output.toFile()).start();
        try {
            assertTrue(process.waitFor(30, java.util.concurrent.TimeUnit.SECONDS));
            String result = java.nio.file.Files.readString(output);
            assertEquals(0, process.exitValue(), result);
            assertTrue(result.contains("HIDDEN_BOOTSTRAP_TRANSFORM_OK"), result);
            assertTrue(result.contains("transformationFailures=0"), result);
        } finally {
            if (process.isAlive()) process.destroyForcibly().waitFor();
            java.nio.file.Files.deleteIfExists(input); java.nio.file.Files.deleteIfExists(output);
        }
    }

    @Test void earlierAgentRetainedHiddenWriterDeniesStartupRatherThanClaimingCoverage() throws Exception {
        var directory = java.nio.file.Path.of(System.getenv("TMPDIR"));
        var input = java.nio.file.Files.createTempFile(directory, "early-hidden-", ".class");
        var agent = java.nio.file.Files.createTempFile(directory, "early-agent-", ".jar");
        var output = java.nio.file.Files.createTempFile(directory, "early-hidden-", ".log");
        java.nio.file.Files.write(input, writerBytes("custodyprobe/GeneratedEarlyWriter"));
        var manifest = new java.util.jar.Manifest();
        manifest.getMainAttributes().putValue("Manifest-Version", "1.0");
        manifest.getMainAttributes().putValue("Premain-Class", "custodyprobe.EarlyHiddenAgent");
        try (var jar = new java.util.jar.JarOutputStream(java.nio.file.Files.newOutputStream(agent), manifest);
                var source = getClass().getResourceAsStream("/custodyprobe/EarlyHiddenAgent.class")) {
            jar.putNextEntry(new java.util.jar.JarEntry("custodyprobe/EarlyHiddenAgent.class"));
            source.transferTo(jar); jar.closeEntry();
        }
        var classes = java.nio.file.Path.of(getClass().getProtectionDomain().getCodeSource().getLocation().toURI());
        Process process = new ProcessBuilder(java.nio.file.Path.of(System.getProperty("java.home"), "bin", "java").toString(),
            "-XX:-CreateCoredumpOnCrash", "-Xverify:all", "-javaagent:" + agent + "=" + input,
            "-javaagent:" + System.getProperty("custody.agent"), "-cp", classes.toString(),
            "custodyprobe.HiddenDefinitionAgentProbe", input.toString())
            .redirectErrorStream(true).redirectOutput(output.toFile()).start();
        try {
            assertTrue(process.waitFor(30, java.util.concurrent.TimeUnit.SECONDS));
            String result = java.nio.file.Files.readString(output);
            assertTrue(result.contains("EARLY_HIDDEN_RETAINED=true"), result);
            assertNotEquals(0, process.exitValue(), result);
            assertTrue(result.contains("application code predates write-boundary installation"), result);
            assertFalse(result.contains("HIDDEN_BOOTSTRAP_TRANSFORM_OK"), result);
        } finally {
            if (process.isAlive()) process.destroyForcibly().waitFor();
            java.nio.file.Files.deleteIfExists(input); java.nio.file.Files.deleteIfExists(agent); java.nio.file.Files.deleteIfExists(output);
        }
    }

    private static byte[] writerBytes() {
        return writerBytes("com/softmax/craftmax/custody/GeneratedHiddenWriter");
    }
    private static byte[] writerBytes(String owner) {
        // The self type has no class-loader resource. The transformer's hierarchy
        // must use the supplied class bytes when recomputing the self/Object join.
        ClassWriter bytes = new ClassWriter(ClassWriter.COMPUTE_FRAMES) {
            @Override protected String getCommonSuperClass(String a, String b) { return "java/lang/Object"; }
        };
        bytes.visit(V21, ACC_PUBLIC, owner, null, "java/lang/Object", new String[]{"java/util/function/Consumer"});
        bytes.visitField(ACC_PUBLIC, "value", "I", null, null).visitEnd();
        var m = bytes.visitMethod(ACC_PUBLIC, "<init>", "()V", null, null);
        m.visitCode(); m.visitVarInsn(ALOAD, 0); m.visitMethodInsn(INVOKESPECIAL, "java/lang/Object", "<init>", "()V", false);
        m.visitInsn(RETURN); m.visitMaxs(0, 0); m.visitEnd();
        m = bytes.visitMethod(ACC_PUBLIC, "accept", "(Ljava/lang/Object;)V", null, null);
        m.visitCode(); m.visitVarInsn(ALOAD, 1); m.visitTypeInsn(CHECKCAST, "[I");
        m.visitInsn(ICONST_0); m.visitInsn(ICONST_1); m.visitInsn(IASTORE);
        m.visitInsn(RETURN); m.visitMaxs(0, 0); m.visitEnd();
        m = bytes.visitMethod(ACC_PUBLIC, "selfWrite", "()V", null, null);
        m.visitCode(); m.visitVarInsn(ALOAD, 0); m.visitInsn(ICONST_0); m.visitFieldInsn(PUTFIELD, owner, "value", "I");
        m.visitInsn(RETURN); m.visitMaxs(0, 0); m.visitEnd();
        m = bytes.visitMethod(ACC_PUBLIC, "selfMerge", "(Z)Ljava/lang/Object;", null, null);
        m.visitCode(); Label other = new Label(), done = new Label();
        m.visitVarInsn(ILOAD, 1); m.visitJumpInsn(IFEQ, other); m.visitVarInsn(ALOAD, 0); m.visitJumpInsn(GOTO, done);
        m.visitLabel(other); m.visitTypeInsn(NEW, "java/lang/Object"); m.visitInsn(DUP);
        m.visitMethodInsn(INVOKESPECIAL, "java/lang/Object", "<init>", "()V", false);
        m.visitLabel(done); m.visitInsn(ARETURN); m.visitMaxs(0, 0); m.visitEnd();
        m = bytes.visitMethod(ACC_PUBLIC | ACC_STATIC, "data", "()Ljava/lang/Object;", null, null);
        m.visitCode(); m.visitMethodInsn(INVOKESTATIC, "java/lang/invoke/MethodHandles", "lookup", "()Ljava/lang/invoke/MethodHandles$Lookup;", false);
        m.visitLdcInsn("_"); m.visitLdcInsn(Type.getType(Object.class));
        m.visitMethodInsn(INVOKESTATIC, "java/lang/invoke/MethodHandles", "classData",
            "(Ljava/lang/invoke/MethodHandles$Lookup;Ljava/lang/String;Ljava/lang/Class;)Ljava/lang/Object;", false);
        m.visitInsn(ARETURN); m.visitMaxs(0, 0); m.visitEnd();
        bytes.visitEnd(); return bytes.toByteArray();
    }
}
