package com.softmax.craftmax.custody;

import java.io.*;
import java.lang.reflect.InvocationTargetException;
import java.security.*;
import java.util.*;
import org.junit.jupiter.api.*;
import org.objectweb.asm.*;
import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

class TargetedSemanticTest {
    public static final class Fixture {
        public void equal(Object value, Runnable callback) { callback.run(); }
        public void copyTo(Object destination, Runnable callback) { callback.run(); }
        public static void swap(long padding, Object left, double morePadding, Object right, Runnable callback) { callback.run(); }
        public void caught(Runnable callback) {
            try { throw new IllegalArgumentException(); }
            catch (IllegalArgumentException ignored) { callback.run(); }
        }
        public void fail(RuntimeException exception) { throw exception; }
    }
    public static final class Hooks {
        static WriteBoundary boundary;
        public static Object targetedSemantic(Object[] targets, String site) { return boundary.targetedSemantic(targets, site); }
        public static void after(Object token) { ((Write)token).close(); }
        public static void failed(Object token) { ((Write)token).failed(); }
    }
    private CustodyLedger ledger;
    private WriteBoundary boundary;
    private Class<?> fixture;
    private Object receiver;
    private final Resource one = new Resource("semantic", "one"), two = new Resource("semantic", "two"), three = new Resource("semantic", "three");
    private static byte[] bytes() throws IOException {
        try (InputStream in = Fixture.class.getResourceAsStream("/" + Type.getInternalName(Fixture.class) + ".class")) { return in.readAllBytes(); }
    }
    private Class<?> transform(Map<String,List<Integer>> targets) throws Exception {
        byte[] original = bytes();
        String owner = Type.getInternalName(Fixture.class);
        String hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(original));
        var entry = new PaperSemanticTransformer.Entry(hash, targets.keySet(), targets);
        byte[] transformed = new PaperSemanticTransformer(Map.of(owner, entry)).transform(owner, original, getClass().getClassLoader());
        ClassWriter output = new ClassWriter(0);
        new ClassReader(transformed).accept(new ClassVisitor(Opcodes.ASM9, output) {
            @Override public MethodVisitor visitMethod(int a, String n, String d, String s, String[] e) {
                return new MethodVisitor(Opcodes.ASM9, super.visitMethod(a,n,d,s,e)) {
                    @Override public void visitMethodInsn(int op, String o, String n, String d, boolean iface) {
                        if (o.equals(Type.getInternalName(BoundaryHooks.class))) o = Type.getInternalName(Hooks.class);
                        super.visitMethodInsn(op,o,n,d,iface);
                    }
                };
            }
        },0);
        byte[] result = output.toByteArray();
        return new ClassLoader(getClass().getClassLoader()) {
            Class<?> define() { return defineClass(null,result,0,result.length); }
        }.define();
    }
    @BeforeEach void setup() throws Exception {
        ledger = new CustodyLedger(() -> true, 16); boundary = new WriteBoundary(ledger, 256); Hooks.boundary = boundary;
        fixture = transform(Map.of(
            "equal(Ljava/lang/Object;Ljava/lang/Runnable;)V", List.of(-1),
            "copyTo(Ljava/lang/Object;Ljava/lang/Runnable;)V", List.of(0),
            "swap(JLjava/lang/Object;DLjava/lang/Object;Ljava/lang/Runnable;)V", List.of(1,3),
            "caught(Ljava/lang/Runnable;)V", List.of(-1),
            "fail(Ljava/lang/RuntimeException;)V", List.of(-1)));
        receiver = fixture.getConstructor().newInstance();
    }
    private Lease acquire(Resource resource) { return ledger.acquire("helper", List.of(resource)); }
    private void equal(Object target, Object source, Runnable callback) throws Exception {
        fixture.getMethod("equal",Object.class,Runnable.class).invoke(target,source,callback);
    }
    @Test void identicalAttemptLosesOnlyBoundReceiverBeforeOriginalBody() throws Exception {
        Object input = new Object(); boundary.bind(receiver,List.of(one)); boundary.bind(input,List.of(two));
        Lease a = acquire(one), b = acquire(two); Receipt oldA = ledger.receipt(a), oldB = ledger.receipt(b);
        equal(receiver,input,() -> {
            assertEquals(State.LOST,ledger.receipt(a).state());
            assertEquals(State.HELD,ledger.receipt(b).state());
            assertThrows(IllegalStateException.class,() -> acquire(three));
            assertFalse(ledger.validate(oldB)); // only contention, not loss
        });
        assertFalse(ledger.validate(oldA)); assertTrue(ledger.validate(oldB));
        assertEquals(0,ledger.receipt(b).foreignAttempts());
        Lease fresh = acquire(one); assertNotEquals(oldA.resources(),ledger.receipt(fresh).resources());
    }
    @Test void detachedReceiverDoesNotLoseAnyLease() throws Exception {
        boundary.bind(new Object(),List.of(one)); Lease lease = acquire(one); Receipt old = ledger.receipt(lease);
        equal(receiver,new Object(),() -> assertEquals(State.HELD,ledger.receipt(lease).state()));
        assertTrue(ledger.validate(old)); assertEquals(0,ledger.receipt(lease).sequence());
    }
    @Test void copyTargetsDestinationNotSource() throws Exception {
        Object destination = new Object(); boundary.bind(receiver,List.of(one)); boundary.bind(destination,List.of(two));
        Lease source = acquire(one), dest = acquire(two); Receipt old = ledger.receipt(source);
        fixture.getMethod("copyTo",Object.class,Runnable.class).invoke(receiver,destination,(Runnable) () -> {
            assertEquals(State.HELD,ledger.receipt(source).state()); assertEquals(State.LOST,ledger.receipt(dest).state());
        });
        assertTrue(ledger.validate(old));
    }
    @Test void staticTwoDestinationsRespectWideArgumentLocalSlots() throws Exception {
        Object a = new Object(), b = new Object(); boundary.bind(a,List.of(one)); boundary.bind(b,List.of(two));
        Lease first = acquire(one), second = acquire(two), other = acquire(three); Receipt otherOld = ledger.receipt(other);
        fixture.getMethod("swap",long.class,Object.class,double.class,Object.class,Runnable.class)
            .invoke(null,1L,a,2.0,b,(Runnable) () -> {
                assertEquals(State.LOST,ledger.receipt(first).state()); assertEquals(State.LOST,ledger.receipt(second).state());
                assertEquals(State.HELD,ledger.receipt(other).state());
            });
        assertTrue(ledger.validate(otherOld));
    }
    @Test void duplicateTargetsCountOneForeignAttempt() throws Exception {
        Object target = new Object(); boundary.bind(target,List.of(one)); Lease lease = acquire(one);
        fixture.getMethod("swap",long.class,Object.class,double.class,Object.class,Runnable.class)
            .invoke(null,1L,target,2.0,target,(Runnable) () -> {});
        assertEquals(1,ledger.receipt(lease).foreignAttempts());
    }
    @Test void helperScopeAdvancesOnlyItsResourceAndKeepsOtherReceipt() throws Exception {
        boundary.bind(receiver,List.of(one)); Lease helper = acquire(one), other = acquire(two);
        Receipt before = ledger.receipt(helper), otherOld = ledger.receipt(other);
        ledger.helperWrite(helper,List.of(one),() -> true,() -> equal(receiver,null,() -> {}));
        Receipt current = ledger.receipt(helper);
        assertEquals(State.HELD,current.state()); assertTrue(current.sequence() > before.sequence());
        assertFalse(ledger.validate(before)); assertTrue(ledger.validate(current)); assertTrue(ledger.validate(otherOld));
    }
    @Test void wrongHelperCannotAuthorizeDestinationLease() throws Exception {
        Object destination = new Object(); boundary.bind(destination,List.of(two)); Lease source = acquire(one), dest = acquire(two);
        ledger.helperWrite(source,List.of(one),() -> true,() -> fixture.getMethod("copyTo",Object.class,Runnable.class)
            .invoke(receiver,destination,(Runnable) () -> {}));
        assertEquals(State.HELD,ledger.receipt(source).state()); assertEquals(State.LOST,ledger.receipt(dest).state());
    }
    @Test void applicationCatchRemainsInsideScope() throws Exception {
        fixture.getMethod("caught",Runnable.class).invoke(receiver,(Runnable) () -> assertThrows(IllegalStateException.class,() -> acquire(one)));
        assertTrue(ledger.validate(ledger.receipt(acquire(one))));
    }
    @Test void throwingHelperPreservesThrowableAndClosesScope() throws Exception {
        boundary.bind(receiver,List.of(one)); Lease lease = acquire(one); RuntimeException original = new RuntimeException("original");
        var failure = assertThrows(InvocationTargetException.class,() -> ledger.helperWrite(lease,List.of(one),() -> true,
            () -> fixture.getMethod("fail",RuntimeException.class).invoke(receiver,original)));
        assertSame(original,failure.getCause()); assertEquals(State.LOST,ledger.receipt(lease).state());
        assertTrue(ledger.validate(ledger.receipt(acquire(one))));
    }
    @Test void startupDuplicateTargetsUseOneIdentityCapacitySlot() {
        CustodyLedger small = new CustodyLedger(() -> true, 2);
        WriteBoundary bounded = new WriteBoundary(small,1);
        Object target = new Object();
        Write write = bounded.targetedSemantic(new Object[]{target,target},"duplicate startup");
        assertThrows(IllegalStateException.class,() -> small.acquire("helper",List.of(one)));
        write.close();
        assertTrue(small.validate(small.receipt(small.acquire("helper",List.of(one)))));
    }
    @Test void publicHookTargetArrayCannotChangeCompletionIdentities() {
        Object target = new Object(); Object[] targets = {target};
        Write write = boundary.targetedSemantic(targets,"mutable hook arguments");
        targets[0] = new Object();
        write.close();
        // No dangling pending identities or in-flight scope after close.
        assertTrue(ledger.validate(ledger.receipt(acquire(one))));
    }
    @Test void invalidPrimitiveAndMissingReceiverSelectorsFailClosed() {
        assertThrows(IllegalArgumentException.class,() -> transform(Map.of("swap(JLjava/lang/Object;DLjava/lang/Object;Ljava/lang/Runnable;)V",List.of(0))));
        assertThrows(IllegalArgumentException.class,() -> transform(Map.of("swap(JLjava/lang/Object;DLjava/lang/Object;Ljava/lang/Runnable;)V",List.of(-1))));
        assertThrows(IllegalArgumentException.class,() -> transform(Map.of("equal(Ljava/lang/Object;Ljava/lang/Runnable;)V",List.of(9))));
        assertThrows(IllegalArgumentException.class,() -> transform(Map.of("equal(Ljava/lang/Object;Ljava/lang/Runnable;)V",List.of())));
    }
}
