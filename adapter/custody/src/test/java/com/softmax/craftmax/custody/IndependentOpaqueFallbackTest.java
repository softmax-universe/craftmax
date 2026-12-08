package com.softmax.craftmax.custody;

import java.lang.reflect.InvocationTargetException;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.objectweb.asm.*;
import static org.objectweb.asm.Opcodes.*;
import static org.junit.jupiter.api.Assertions.*;

/** Independent automatic-fallback review probes; no production modifications. */
public class IndependentOpaqueFallbackTest {
    private static final AtomicInteger ids = new AtomicInteger();
    public static class Hooks {
        static CustodyLedger ledger;
        public static Object opaque(String site) { return ledger.beginOpaque(site); }
        public static void after(Object token) { ((CustodyLedger.Write) token).close(); }
        public static void failed(Object token) { ((CustodyLedger.Write) token).failed(); }
    }
    private ClassWriter source(String owner) {
        ClassWriter w = new ClassWriter(ClassWriter.COMPUTE_FRAMES);
        w.visit(V21, ACC_PUBLIC, owner, null, "java/lang/Object", null);
        w.visitField(ACC_PUBLIC | ACC_STATIC, "value", "I", null, null).visitEnd();
        return w;
    }
    private void stores(MethodVisitor m, String owner) {
        for (int i = 0; i < 2600; i++) {
            m.visitInsn(ICONST_1); m.visitFieldInsn(PUTSTATIC, owner, "value", "I");
        }
    }
    private Class<?> load(byte[] original, int expectedScopes) {
        byte[] transformed = new StoreTransformer().transform(original);
        AtomicInteger scopes = new AtomicInteger();
        ClassWriter redirected = new ClassWriter(0);
        new ClassReader(transformed).accept(new ClassVisitor(ASM9, redirected) {
            @Override public MethodVisitor visitMethod(int a, String n, String d, String s, String[] e) {
                return new MethodVisitor(ASM9, super.visitMethod(a, n, d, s, e)) {
                    @Override public void visitMethodInsn(int op, String owner, String name, String desc, boolean itf) {
                        if (owner.equals(Type.getInternalName(BoundaryHooks.class))) {
                            assertTrue(List.of("opaque", "after", "failed").contains(name));
                            if (name.equals("opaque")) scopes.incrementAndGet();
                            owner = Type.getInternalName(Hooks.class);
                        }
                        super.visitMethodInsn(op, owner, name, desc, itf);
                    }
                };
            }
        }, 0);
        assertEquals(expectedScopes, scopes.get());
        byte[] bytes = redirected.toByteArray();
        return new ClassLoader(getClass().getClassLoader()) {
            Class<?> define() { return defineClass(null, bytes, 0, bytes.length); }
        }.define();
    }
    private CustodyLedger ledger() {
        return Hooks.ledger = new CustodyLedger(() -> true, 32);
    }
    private CustodyLedger.Lease acquire(CustodyLedger ledger, String id) {
        return ledger.acquire("review", List.of(new CustodyLedger.Resource("world", id)));
    }
    @Test void automaticFallbackKeepsFenceThroughOriginalFinallyOnBothExitPaths() throws Exception {
        for (boolean exceptional : List.of(false, true)) {
            CustodyLedger ledger = ledger();
            var a = acquire(ledger, "a"); var b = acquire(ledger, "b");
            var ra = ledger.receipt(a); var rb = ledger.receipt(b);
            String owner = "independent/Opaque" + ids.incrementAndGet();
            ClassWriter w = source(owner);
            MethodVisitor m = w.visitMethod(ACC_PUBLIC | ACC_STATIC, "work", "(Ljava/lang/Runnable;Ljava/lang/Runnable;)J", null, null);
            m.visitCode();
            Label start = new Label(), end = new Label(), handler = new Label();
            m.visitTryCatchBlock(start, end, handler, null);
            m.visitLabel(start);
            m.visitVarInsn(ALOAD, 0);
            m.visitMethodInsn(INVOKEINTERFACE, "java/lang/Runnable", "run", "()V", true);
            stores(m, owner);
            m.visitLabel(end);
            m.visitVarInsn(ALOAD, 1);
            m.visitMethodInsn(INVOKEINTERFACE, "java/lang/Runnable", "run", "()V", true);
            m.visitLdcInsn(Long.MIN_VALUE); m.visitInsn(LRETURN);
            m.visitLabel(handler); m.visitVarInsn(ASTORE, 2);
            m.visitVarInsn(ALOAD, 1);
            m.visitMethodInsn(INVOKEINTERFACE, "java/lang/Runnable", "run", "()V", true);
            m.visitVarInsn(ALOAD, 2); m.visitInsn(ATHROW);
            m.visitMaxs(0, 0); m.visitEnd(); w.visitEnd();
            Class<?> type = load(w.toByteArray(), 1);
            AtomicInteger callbacks = new AtomicInteger();
            Runnable check = () -> {
                callbacks.incrementAndGet();
                assertEquals(CustodyLedger.State.LOST, ledger.receipt(a).state());
                assertEquals(CustodyLedger.State.LOST, ledger.receipt(b).state());
                assertFalse(ledger.validate(ra)); assertFalse(ledger.validate(rb));
                assertThrows(IllegalStateException.class, () -> acquire(ledger, "new"));
            };
            Error original = new LinkageError("identity");
            Runnable first = () -> { check.run(); if (exceptional) throw original; };
            var work = type.getMethod("work", Runnable.class, Runnable.class);
            if (exceptional) {
                var failure = assertThrows(InvocationTargetException.class, () -> work.invoke(null, first, check));
                assertSame(original, failure.getCause());
            } else assertEquals(Long.MIN_VALUE, work.invoke(null, first, check));
            assertEquals(2, callbacks.get());
            var fresh = acquire(ledger, "new"); assertTrue(ledger.validate(ledger.receipt(fresh)));
        }
    }
    @Test void automaticFallbackRetriesMultipleOverloadedOversizedMethods() throws Exception {
        CustodyLedger ledger = ledger();
        String owner = "independent/Opaque" + ids.incrementAndGet();
        ClassWriter w = source(owner);
        for (String desc : List.of("()I", "(I)I")) {
            var m = w.visitMethod(ACC_PUBLIC | ACC_STATIC, "work", desc, null, null);
            m.visitCode(); stores(m, owner); m.visitIntInsn(BIPUSH, 37); m.visitInsn(IRETURN);
            m.visitMaxs(0, 0); m.visitEnd();
        }
        w.visitEnd(); Class<?> type = load(w.toByteArray(), 2);
        for (boolean arg : List.of(false, true)) {
            var lease = acquire(ledger, "a");
            assertEquals(37, arg ? type.getMethod("work", int.class).invoke(null, 1) : type.getMethod("work").invoke(null));
            assertEquals(CustodyLedger.State.LOST, ledger.receipt(lease).state());
        }
    }
    @Test void oversizedConstructorFailsRatherThanInstallingPreSuperBypass() {
        String owner = "independent/Opaque" + ids.incrementAndGet();
        ClassWriter w = source(owner);
        var m = w.visitMethod(ACC_PUBLIC, "<init>", "()V", null, null);
        m.visitCode(); m.visitVarInsn(ALOAD, 0);
        m.visitMethodInsn(INVOKESPECIAL, "java/lang/Object", "<init>", "()V", false);
        stores(m, owner); m.visitInsn(RETURN); m.visitMaxs(0, 0); m.visitEnd(); w.visitEnd();
        var failure = assertThrows(MethodTooLargeException.class, () -> new StoreTransformer().transform(w.toByteArray()));
        assertEquals("<init>", failure.getMethodName());
    }
}
