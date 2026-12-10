package com.softmax.craftmax.custody;

import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;
import java.io.*;
import java.lang.reflect.*;
import java.net.*;
import java.nio.file.*;
import java.util.*;
import java.util.function.IntConsumer;
import org.junit.jupiter.api.*;
import org.objectweb.asm.*;
import static org.objectweb.asm.Opcodes.*;

/** Runs the real pinned PDC method bodies with semantic + collection barriers.
 * Only the small adapter anchor is generated: this is a unit writer-path test,
 * NOT a server acceptance test, registered-adapter proof or production grant. */
class PaperInventoryWriterTest {
    private static final String INVENTORY = "com/softmax/craftmax/adapter/paper/HelperInventory";
    private static final String PREPARED = INVENTORY + "$Prepared";
    private static final String PDC = "org/bukkit/craftbukkit/persistence/CraftPersistentDataContainer";
    private static final String KEY = "org/bukkit/NamespacedKey";
    private static final String TYPE = "org/bukkit/persistence/PersistentDataType";
    private static final String SET = "(L" + KEY + ";L" + TYPE + ";Ljava/lang/Object;)V";
    private static final String REMOVE = "(L" + KEY + ";)V";
    private Loader loader;
    private Object oldBoundary, pdc, key, datatype;
    private Class<?> inventoryType, pdcType, keyType, datatypeType;
    private IntConsumer inventory;
    private CustodyLedger ledger;
    private WriteBoundary boundary;
    private Lease lease;
    private Map<?,?> tags;
    private final Resource resource = new Resource("test", "real-paper-pdc-writer");

    /** Dependencies execute as shipped; only PDC is instrumented in this loader.
     * Input provenance is recorded from the actual jar, before transformation. */
    private static class Loader extends URLClassLoader {
        boolean recordPdc = true, alterPdc;
        Loader(URL[] urls) { super(urls, PaperInventoryWriterTest.class.getClassLoader()); }
        Class<?> adapter(String name, byte[] bytes, boolean record) {
            if (record) NativeInputs.record(this, name, bytes);
            return defineClass(name.replace('/', '.'), bytes, 0, bytes.length);
        }
        @Override protected Class<?> findClass(String name) throws ClassNotFoundException {
            if (!name.equals(PDC.replace('/', '.'))) return super.findClass(name);
            try (InputStream in = getResourceAsStream(PDC + ".class")) {
                byte[] input = Objects.requireNonNull(in).readAllBytes();
                if (alterPdc) {
                    ClassWriter changed = new ClassWriter(0);
                    new ClassReader(input).accept(new ClassVisitor(ASM9, changed) {
                        @Override public void visitSource(String source, String debug) { super.visitSource("changed.java", debug); }
                    }, 0);
                    input = changed.toByteArray();
                }
                byte[] output = new StoreTransformer().transform(
                    new PaperSemanticTransformer().transform(PDC, input, this), this);
                if (recordPdc) NativeInputs.record(this, PDC, input);
                return defineClass(name, output, 0, output.length);
            } catch (IOException failure) { throw new ClassNotFoundException(name, failure); }
        }
    }

    private static URL[] urls() throws Exception {
        String input = System.getProperty("custody.paperJar", System.getenv("CUSTODY_PAPER_JAR"));
        Assumptions.assumeTrue(input != null, "requires opt-in pinned CUSTODY_PAPER_JAR");
        Path jar = Path.of(input), libraries = jar.getParent().getParent().getParent().resolve("libraries");
        String override = System.getenv("CUSTODY_PAPER_LIBRARIES");
        if (override != null) libraries = Path.of(override);
        assertTrue(Files.isRegularFile(jar), "explicit pinned Paper input must exist: " + jar);
        assertTrue(Files.isDirectory(libraries), "explicit pinned Paper libraries must exist: " + libraries);
        List<URL> urls = new ArrayList<>(List.of(jar.toUri().toURL()));
        try (var files = Files.walk(libraries)) {
            for (Path path : files.filter(p -> p.toString().endsWith(".jar")).sorted().toList())
                urls.add(path.toUri().toURL());
        }
        return urls.toArray(URL[]::new);
    }
    @BeforeEach void setup() throws Exception {
        URL[] urls = urls();
        Field hook = BoundaryHooks.class.getDeclaredField("boundary"); hook.setAccessible(true);
        oldBoundary = hook.get(null); hook.set(null, null);
        loader = new Loader(urls);
        inventoryType = loader.adapter(INVENTORY, new StoreTransformer().transform(anchorBytes(), loader), true);
        loader.adapter(PREPARED, preparedBytes(), true);
        pdcType = Class.forName(PDC.replace('/', '.'), true, loader);
        Class<?> registry = Class.forName("org.bukkit.craftbukkit.persistence.CraftPersistentDataTypeRegistry", true, loader);
        pdc = pdcType.getConstructor(registry).newInstance(registry.getConstructor().newInstance());
        keyType = Class.forName(KEY.replace('/', '.'), true, loader);
        key = keyType.getConstructor(String.class, String.class).newInstance("craftmax", "inventory_1");
        datatypeType = Class.forName(TYPE.replace('/', '.'), true, loader);
        datatype = datatypeType.getField("BYTE_ARRAY").get(null);
        inventory = (IntConsumer)inventoryType.getConstructor().newInstance();
        inventoryType.getField("pdc").set(inventory, pdc);
        inventoryType.getField("key").set(inventory, key);
        inventoryType.getField("type").set(inventory, datatype);
        Field storage = pdcType.getDeclaredField("customDataTags"); storage.setAccessible(true);
        tags = (Map<?,?>)storage.get(pdc);
        ledger = new CustodyLedger(() -> true, 64); // deliberately TEST-only ledger
        boundary = new WriteBoundary(ledger, 64); BoundaryHooks.install(boundary);
        boundary.bind(pdc, List.of(resource)); boundary.bind(tags, List.of(resource));
        lease = ledger.acquire("unit-helper", List.of(resource));
    }
    @AfterEach void cleanup() throws Exception {
        if (loader != null) {
            Field hook = BoundaryHooks.class.getDeclaredField("boundary"); hook.setAccessible(true); hook.set(null, oldBoundary);
            loader.close();
        }
    }
    private PaperInventoryWriter policy() throws Exception { return new PaperInventoryWriter(inventoryType, pdcType); }
    private void run(int mode) throws Exception {
        var writer = policy();
        ledger.helperWrite(lease, ledger.receipt(lease), List.of(resource), writer, () -> inventory.accept(mode));
    }

    @Test void pinnedSetAndRemoveConsumeReceiptWithoutLosingCustody() throws Exception {
        Receipt initial = ledger.receipt(lease);
        run(0);
        assertEquals(1, tags.size());
        Object tag = tags.values().iterator().next();
        assertArrayEquals(new byte[]{7}, (byte[])tag.getClass().getMethod("getAsByteArray").invoke(tag));
        assertEquals(State.HELD, ledger.receipt(lease).state());
        assertTrue(ledger.receipt(lease).helperWrites() > initial.helperWrites());
        assertFalse(ledger.validate(initial));
        run(1);
        assertTrue(tags.isEmpty());
        assertTrue(ledger.validate(ledger.receipt(lease)));
    }
    @Test void sameValueSetAndAbsentRemoveRemainAcknowledgedAttempts() throws Exception {
        run(0); Receipt first = ledger.receipt(lease);
        run(0); assertTrue(ledger.receipt(lease).helperWrites() > first.helperWrites());
        run(1); Receipt empty = ledger.receipt(lease);
        run(1); assertTrue(ledger.receipt(lease).helperWrites() > empty.helperWrites());
        assertTrue(ledger.validate(ledger.receipt(lease)));
    }
    @Test void extraSameClassTrampolineCannotBorrowRemovePath() throws Exception {
        run(2); assertEquals(State.LOST, ledger.receipt(lease).state());
    }
    @Test void otherPrivateAnchorOverloadCannotBorrowRemovePath() throws Exception {
        run(3); assertEquals(State.LOST, ledger.receipt(lease).state());
    }
    @Test void conversionCallbackCannotBorrowOuterSetAnchor() throws Exception {
        Object callbackType = java.lang.reflect.Proxy.newProxyInstance(loader, new Class<?>[]{datatypeType}, (proxy, method, args) -> {
            if (method.getName().equals("toPrimitive")) {
                pdcType.getMethod("remove", keyType).invoke(pdc, key);
                return args[0];
            }
            if (method.getName().equals("getPrimitiveType") || method.getName().equals("getComplexType")) return byte[].class;
            throw new UnsupportedOperationException(method.getName());
        });
        inventoryType.getField("type").set(inventory, callbackType);
        run(0); assertEquals(State.LOST, ledger.receipt(lease).state());
    }
    @Test void reflectedRemoveOutsideAnchorIsExternalEvenInsidePermit() throws Exception {
        var writer = policy();
        ledger.helperWrite(lease, List.of(resource), writer, () -> pdcType.getMethod("remove", keyType).invoke(pdc, key));
        assertEquals(State.LOST, ledger.receipt(lease).state());
    }
    @Test void samePinnedBytesInOtherDefiningLoaderDoNotMatchWriter() throws Exception {
        try (Loader other = new Loader(urls())) {
            Class<?> otherPdc = Class.forName(PDC.replace('/', '.'), true, other);
            var writer = new PaperInventoryWriter(inventoryType, otherPdc);
            ledger.helperWrite(lease, List.of(resource), writer, () -> inventory.accept(1));
            assertEquals(State.LOST, ledger.receipt(lease).state());
        }
    }
    @Test void inheritedResourceWithoutObservedDefinitionCannotQualify() throws Exception {
        try (Loader unseen = new Loader(urls())) {
            unseen.recordPdc = false;
            Class<?> unobserved = Class.forName(PDC.replace('/', '.'), true, unseen);
            assertThrows(IllegalArgumentException.class, () -> new PaperInventoryWriter(inventoryType, unobserved));
        }
    }
    @Test void unobservedAdapterCannotQualify() throws Exception {
        try (Loader unseen = new Loader(urls())) {
            Class<?> unobserved = unseen.adapter(INVENTORY, anchorBytes(), false);
            unseen.adapter(PREPARED, preparedBytes(), false);
            assertThrows(IllegalArgumentException.class, () -> new PaperInventoryWriter(unobserved, pdcType));
        }
    }
    @Test void alteredNativeInputRefusedBeforeDefinition() throws Exception {
        try (Loader altered = new Loader(urls())) {
            altered.alterPdc = true;
            assertThrows(IllegalStateException.class, () -> Class.forName(PDC.replace('/', '.'), true, altered));
        }
    }
    @Test void staleOriginalReceiptCannotRunNativeSetter() throws Exception {
        Receipt original = ledger.receipt(lease);
        run(0);
        Object originalTag = tags.values().iterator().next();
        var writer = policy();
        assertThrows(IllegalStateException.class, () -> ledger.helperWrite(lease, original,
            List.of(resource), writer, () -> inventory.accept(1)));
        assertSame(originalTag, tags.values().iterator().next());
        assertEquals(State.HELD, ledger.receipt(lease).state());
    }
    @Test void missingOriginalReceiptCannotRunNativeSetter() throws Exception {
        run(0);
        var writer = policy();
        assertThrows(NullPointerException.class, () -> ledger.helperWrite(lease, null,
            List.of(resource), writer, () -> inventory.accept(1)));
        assertEquals(1, tags.size());
    }
    @Test void exactPathCannotBorrowAnotherLeasesPdc() throws Exception {
        run(0);
        Resource foreign = new Resource("test", "foreign-pdc");
        Class<?> registry = Class.forName("org.bukkit.craftbukkit.persistence.CraftPersistentDataTypeRegistry", true, loader);
        Object other = pdcType.getConstructor(registry).newInstance(registry.getConstructor().newInstance());
        Field storage = pdcType.getDeclaredField("customDataTags"); storage.setAccessible(true);
        Map<?,?> otherTags = (Map<?,?>)storage.get(other);
        boundary.bind(other, List.of(foreign)); boundary.bind(otherTags, List.of(foreign));
        Lease foreignLease = ledger.acquire("other-helper", List.of(foreign));
        inventoryType.getField("pdc").set(inventory, other);
        run(0);
        assertEquals(State.LOST, ledger.receipt(foreignLease).state());
        // A foreign attempt may execute after synchronous loss. It never consumes
        // the other helper's sequence as an acknowledged helper write.
        assertEquals(0, ledger.receipt(foreignLease).helperWrites());
        assertEquals(1, tags.size());
    }
    @Test void exactPathCannotExpandDeclaredOperationFootprint() throws Exception {
        Resource extra = new Resource("test", "additional-pdc-edge");
        boundary.bind(tags, List.of(extra));
        Lease combined = ledger.acquire("combined", List.of(extra));
        var writer = policy();
        ledger.helperWrite(lease, ledger.receipt(lease), List.of(resource), writer, () -> inventory.accept(0));
        assertEquals(State.LOST, ledger.receipt(combined).state());
        assertEquals(0, ledger.receipt(combined).helperWrites());
    }
    @Test void callbackCannotAcquireDuringNativeSetter() throws Exception {
        Object callbackType = java.lang.reflect.Proxy.newProxyInstance(loader, new Class<?>[]{datatypeType}, (proxy, method, args) -> {
            if (method.getName().equals("toPrimitive")) {
                assertThrows(IllegalStateException.class, () -> ledger.acquire("late-helper",
                    List.of(new Resource("test", "late-admission"))));
                return args[0];
            }
            if (method.getName().equals("getPrimitiveType") || method.getName().equals("getComplexType")) return byte[].class;
            throw new UnsupportedOperationException(method.getName());
        });
        inventoryType.getField("type").set(inventory, callbackType);
        run(0);
        assertEquals(1, tags.size());
        assertEquals(State.HELD, ledger.receipt(lease).state());
    }
    @Test void noBoundaryNeverAuthorizes() throws Exception { assertFalse(policy().authorized()); }

    private static ClassWriter basic(String name) {
        ClassWriter out = new ClassWriter(ClassWriter.COMPUTE_FRAMES | ClassWriter.COMPUTE_MAXS);
        out.visit(V21, ACC_PUBLIC, name, null, "java/lang/Object", name.equals(INVENTORY) ? new String[]{"java/util/function/IntConsumer"} : null);
        out.visitInnerClass(PREPARED, INVENTORY, "Prepared", ACC_PUBLIC | ACC_STATIC);
        MethodVisitor m = out.visitMethod(ACC_PUBLIC, "<init>", "()V", null, null);
        m.visitCode(); m.visitVarInsn(ALOAD, 0); m.visitMethodInsn(INVOKESPECIAL, "java/lang/Object", "<init>", "()V", false);
        m.visitInsn(RETURN); m.visitMaxs(0, 0); m.visitEnd();
        return out;
    }
    private static byte[] preparedBytes() {
        ClassWriter out = basic(PREPARED);
        out.visitField(ACC_PUBLIC, "mode", "I", null, null).visitEnd(); out.visitEnd(); return out.toByteArray();
    }
    private static void remove(MethodVisitor m) {
        m.visitVarInsn(ALOAD, 0); m.visitFieldInsn(GETFIELD, INVENTORY, "pdc", "L" + PDC + ";");
        m.visitVarInsn(ALOAD, 0); m.visitFieldInsn(GETFIELD, INVENTORY, "key", "L" + KEY + ";");
        m.visitMethodInsn(INVOKEVIRTUAL, PDC, "remove", REMOVE, false);
    }
    private static byte[] anchorBytes() {
        ClassWriter out = basic(INVENTORY);
        for (String[] f : List.of(new String[]{"pdc", PDC}, new String[]{"key", KEY}, new String[]{"type", TYPE}))
            out.visitField(ACC_PUBLIC, f[0], "L" + f[1] + ";", null, null).visitEnd();
        MethodVisitor m = out.visitMethod(ACC_PUBLIC, "accept", "(I)V", null, null); m.visitCode();
        m.visitTypeInsn(NEW, PREPARED); m.visitInsn(DUP); m.visitMethodInsn(INVOKESPECIAL, PREPARED, "<init>", "()V", false);
        m.visitVarInsn(ASTORE, 2); m.visitVarInsn(ALOAD, 2); m.visitVarInsn(ILOAD, 1); m.visitFieldInsn(PUTFIELD, PREPARED, "mode", "I");
        m.visitVarInsn(ALOAD, 0); m.visitVarInsn(ALOAD, 2); m.visitMethodInsn(INVOKEVIRTUAL, INVENTORY, "applyPrepared", "(L" + PREPARED + ";)V", false);
        m.visitInsn(RETURN); m.visitMaxs(0, 0); m.visitEnd();
        m = out.visitMethod(ACC_PRIVATE, "applyPrepared", "(L" + PREPARED + ";)V", null, null); m.visitCode();
        Label set = new Label(), remove = new Label(), detour = new Label(), overload = new Label(), end = new Label();
        m.visitVarInsn(ALOAD, 1); m.visitFieldInsn(GETFIELD, PREPARED, "mode", "I");
        m.visitTableSwitchInsn(0, 3, end, set, remove, detour, overload);
        m.visitLabel(set);
        m.visitVarInsn(ALOAD, 0); m.visitFieldInsn(GETFIELD, INVENTORY, "pdc", "L" + PDC + ";");
        m.visitVarInsn(ALOAD, 0); m.visitFieldInsn(GETFIELD, INVENTORY, "key", "L" + KEY + ";");
        m.visitVarInsn(ALOAD, 0); m.visitFieldInsn(GETFIELD, INVENTORY, "type", "L" + TYPE + ";");
        m.visitInsn(ICONST_1); m.visitIntInsn(NEWARRAY, T_BYTE); m.visitInsn(DUP); m.visitInsn(ICONST_0); m.visitIntInsn(BIPUSH, 7); m.visitInsn(BASTORE);
        m.visitMethodInsn(INVOKEVIRTUAL, PDC, "set", SET, false); m.visitJumpInsn(GOTO, end);
        m.visitLabel(remove); remove(m); m.visitJumpInsn(GOTO, end);
        m.visitLabel(detour); m.visitVarInsn(ALOAD, 0); m.visitMethodInsn(INVOKEVIRTUAL, INVENTORY, "detour", "()V", false); m.visitJumpInsn(GOTO, end);
        m.visitLabel(overload); m.visitVarInsn(ALOAD, 0); m.visitInsn(ACONST_NULL); m.visitMethodInsn(INVOKEVIRTUAL, INVENTORY, "applyPrepared", "(Ljava/lang/Object;)V", false);
        m.visitLabel(end); m.visitInsn(RETURN); m.visitMaxs(0, 0); m.visitEnd();
        for (String[] method : List.of(new String[]{"detour", "()V"}, new String[]{"applyPrepared", "(Ljava/lang/Object;)V"})) {
            m = out.visitMethod(ACC_PRIVATE, method[0], method[1], null, null); m.visitCode(); remove(m);
            m.visitInsn(RETURN); m.visitMaxs(0, 0); m.visitEnd();
        }
        out.visitEnd(); return out.toByteArray();
    }
}
