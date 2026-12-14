package com.softmax.craftmax.custody;

import java.io.*;
import java.lang.reflect.InvocationTargetException;
import java.security.*;
import java.util.*;
import org.junit.jupiter.api.*;
import org.objectweb.asm.*;
import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

class PaperSemanticTransformerTest {
    public static final class Fixture {
        private static int value;
        public static int set(int replacement, Runnable callback) {
            if (replacement == value) return value;
            callback.run();
            return value = replacement;
        }
        public static void fail(RuntimeException failure) { throw failure; }
        public static void caught(Runnable callback) {
            try { throw new IllegalArgumentException(); }
            catch (IllegalArgumentException e) { callback.run(); }
        }
    }
    public static final class Hooks {
        static CustodyLedger ledger;
        public static Object semantic(String site) { return ledger.beginSemantic(site); }
        public static void after(Object token) { ((Write)token).close(); }
        public static void failed(Object token) { ((Write)token).failed(); }
    }
    private CustodyLedger ledger;
    private Class<?> fixture;
    private static final Resource CELL = new Resource("world", "probe");
    @BeforeEach void setup() throws Exception {
        Hooks.ledger = ledger = new CustodyLedger(() -> true, 16);
        String owner = Type.getInternalName(Fixture.class);
        byte[] original;
        try (InputStream input = Fixture.class.getResourceAsStream("/" + owner + ".class")) { original = input.readAllBytes(); }
        String sha = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(original));
        var entry = new PaperSemanticTransformer.Entry(sha, Set.of(
            "set(ILjava/lang/Runnable;)I", "fail(Ljava/lang/RuntimeException;)V", "caught(Ljava/lang/Runnable;)V"));
        byte[] transformed = new PaperSemanticTransformer(Map.of(owner, entry)).transform(owner, original, getClass().getClassLoader());
        ClassWriter redirected = new ClassWriter(0);
        new ClassReader(transformed).accept(new ClassVisitor(Opcodes.ASM9, redirected) {
            @Override public MethodVisitor visitMethod(int a, String n, String d, String s, String[] e) {
                return new MethodVisitor(Opcodes.ASM9, super.visitMethod(a, n, d, s, e)) {
                    @Override public void visitMethodInsn(int op, String o, String n, String d, boolean i) {
                        if (o.equals(Type.getInternalName(BoundaryHooks.class))) o = Type.getInternalName(Hooks.class);
                        super.visitMethodInsn(op, o, n, d, i);
                    }
                };
            }
        }, 0);
        byte[] output = redirected.toByteArray();
        fixture = new ClassLoader(getClass().getClassLoader()) {
            Class<?> define() { return defineClass(null, output, 0, output.length); }
        }.define();
    }
    private Lease acquire() { return ledger.acquire("helper", List.of(CELL)); }
    private void set(int value, Runnable callback) throws Exception { fixture.getMethod("set", int.class, Runnable.class).invoke(null, value, callback); }
    @Test void identicalNoOpLosesBeforeEarlyReturn() throws Exception {
        Lease lease = acquire(); Receipt old = ledger.receipt(lease);
        set(0, () -> fail("equality shortcut should not call callback"));
        assertEquals(State.LOST, ledger.receipt(lease).state());
        assertFalse(ledger.validate(old)); assertEquals(1, ledger.receipt(lease).foreignAttempts());
        Lease fresh = acquire(); assertNotEquals(old.leaseGeneration(), ledger.receipt(fresh).leaseGeneration());
        assertNotEquals(old.resources(), ledger.receipt(fresh).resources());
        assertTrue(ledger.validate(ledger.receipt(fresh)));
    }
    @Test void invalidationPrecedesOriginalInstructionsAndFencesCallbackAcquisition() throws Exception {
        Lease lease = acquire(); Receipt old = ledger.receipt(lease);
        set(2, () -> {
            assertEquals(State.LOST, ledger.receipt(lease).state());
            assertFalse(ledger.validate(old));
            assertThrows(IllegalStateException.class, this::acquire);
        });
        assertTrue(ledger.validate(ledger.receipt(acquire())));
    }
    @Test void helperPermitAdvancesSequenceAndInvalidatesPriorReceipt() throws Exception {
        Lease lease = acquire(); Receipt old = ledger.receipt(lease);
        ledger.helperWrite(lease, List.of(CELL), () -> true, () -> set(4, () -> {}));
        Receipt fresh = ledger.receipt(lease);
        assertEquals(State.HELD, fresh.state()); assertEquals(1, fresh.helperWrites());
        assertFalse(ledger.validate(old)); assertTrue(ledger.validate(fresh));
    }
    @Test void helperPermitCannotAuthorizeOtherLease() throws Exception {
        Lease helper = acquire(); Lease other = ledger.acquire("other", List.of(new Resource("world", "other")));
        ledger.helperWrite(helper, List.of(CELL), () -> true, () -> set(1, () -> {}));
        assertEquals(State.HELD, ledger.receipt(helper).state());
        assertEquals(State.LOST, ledger.receipt(other).state());
    }
    @Test void throwingHelperWritePoisonsLeaseAndClosesFence() throws Exception {
        Lease lease = acquire(); RuntimeException original = new RuntimeException("original");
        InvocationTargetException failure = assertThrows(InvocationTargetException.class, () ->
            ledger.helperWrite(lease, List.of(CELL), () -> true,
                () -> fixture.getMethod("fail", RuntimeException.class).invoke(null, original)));
        assertSame(original, failure.getCause()); assertEquals(State.LOST, ledger.receipt(lease).state());
        assertTrue(ledger.validate(ledger.receipt(acquire())));
    }
    @Test void originalCatchRunsInsideInFlightScope() throws Exception {
        fixture.getMethod("caught", Runnable.class).invoke(null, (Runnable) () ->
            assertThrows(IllegalStateException.class, this::acquire));
        assertTrue(ledger.validate(ledger.receipt(acquire())));
    }
    @Test void wrongPinnedBytesAndMissingMethodAreRejected() throws Exception {
        String owner = Type.getInternalName(Fixture.class);
        byte[] original;
        try (InputStream in = Fixture.class.getResourceAsStream("/" + owner + ".class")) { original = in.readAllBytes(); }
        var wrong = new PaperSemanticTransformer(Map.of(owner, new PaperSemanticTransformer.Entry("0".repeat(64), Set.of("absent()V"))));
        assertThrows(IllegalStateException.class, () -> wrong.transform(owner, original, getClass().getClassLoader()));
        String sha = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(original));
        var absent = new PaperSemanticTransformer(Map.of(owner, new PaperSemanticTransformer.Entry(sha, Set.of("absent()V"))));
        assertThrows(IllegalStateException.class, () -> absent.transform(owner, original, getClass().getClassLoader()));
    }
    @Test void productionArtifactExcludesGrantingProbeClasses() throws Exception {
        try (var jar = new java.util.jar.JarFile(System.getProperty("custody.agent"))) {
            assertNull(jar.getEntry("com/softmax/craftmax/custody/NativeProbeSupport.class"));
            assertNull(jar.getEntry("com/softmax/craftmax/custody/probe/NativeProbeAgent.class"));
        }
        var owners = new PaperSemanticTransformer().owners();
        assertEquals(12, owners.size());
        assertTrue(owners.containsAll(Set.of("net/minecraft/util/ZeroBitStorage", "net/minecraft/util/SimpleBitStorage")));
        assertFalse(MonitorRuntime.status().qualified());
    }
}
