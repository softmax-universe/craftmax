package com.softmax.craftmax.custody;

import org.junit.jupiter.api.Test;
import org.objectweb.asm.*;
import java.util.*;
import java.lang.reflect.InvocationTargetException;
import static org.junit.jupiter.api.Assertions.*;
import static org.objectweb.asm.Opcodes.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

/** Independent generated verified-bytecode probes. Only hook owner is redirected
 * to keep the one-install production hook singleton isolated from other tests. */
public class IndependentBoundaryTest {
    public static class Hooks {
        static CustodyLedger ledger;
        static WriteBoundary boundary;
        public static Object before(Object storage, Object reference, String site) {
            return boundary.before(storage, reference, site);
        }
        public static Object beforeField(Object storage, Class<?> owner, String name, String desc, Object reference, String site) {
            return boundary.beforeField(storage, owner, name, desc, reference, site);
        }
        public static void after(Object token) { if (token != null) ((CustodyLedger.Write) token).close(); }
        public static void failed(Object token) { if (token != null) ((CustodyLedger.Write) token).failed(); }
        public static Object beforeStatic(Class<?> owner, String name, String desc, Object reference, String site) {
            try {
                var declaring = BoundaryHooks.class.getDeclaredMethod("declaring", Class.class, String.class, String.class);
                declaring.setAccessible(true);
                return before(declaring.invoke(null, owner, name, desc), reference, site);
            } catch (ReflectiveOperationException failure) { throw new AssertionError(failure); }
        }
    }
    private Resource setup(Object storage) {
        Hooks.ledger = new CustodyLedger(() -> true, 128);
        Hooks.boundary = new WriteBoundary(Hooks.ledger, 128);
        Resource r = new Resource("independent", "root");
        Hooks.boundary.bind(storage, List.of(r));
        return r;
    }
    private Class<?> load(ClassWriter source) {
        source.visitEnd();
        byte[] transformed = new StoreTransformer().transform(source.toByteArray());
        ClassWriter redirected = new ClassWriter(0);
        new ClassReader(transformed).accept(new ClassVisitor(ASM9, redirected) {
            @Override public MethodVisitor visitMethod(int access, String name, String desc, String signature, String[] exceptions) {
                return new MethodVisitor(ASM9, super.visitMethod(access, name, desc, signature, exceptions)) {
                    @Override public void visitMethodInsn(int opcode, String owner, String method, String descriptor, boolean itf) {
                        super.visitMethodInsn(opcode, owner.equals(Type.getInternalName(BoundaryHooks.class)) ? Type.getInternalName(Hooks.class) : owner, method, descriptor, itf);
                    }
                };
            }
        }, 0);
        byte[] bytes = redirected.toByteArray();
        return new ClassLoader(getClass().getClassLoader()) {
            Class<?> define() { return defineClass(null, bytes, 0, bytes.length); }
        }.define();
    }
    public static class Target { public int value; }
    @Test void preSuperExistingPutfieldWithUninitializedThisOnOperandStackVerifies() throws Exception {
        ClassWriter source = new ClassWriter(ClassWriter.COMPUTE_FRAMES);
        source.visit(V21, ACC_PUBLIC, "independent/PreSuperStack", null, "java/lang/Object", null);
        var m = source.visitMethod(ACC_PUBLIC, "<init>", "(L" + Type.getInternalName(Target.class) + ";)V", null, null);
        m.visitCode();
        m.visitVarInsn(ALOAD, 0); // normal super-argument evaluation leaves this on the stack
        m.visitVarInsn(ALOAD, 1); m.visitInsn(ICONST_0);
        m.visitFieldInsn(PUTFIELD, Type.getInternalName(Target.class), "value", "I");
        m.visitMethodInsn(INVOKESPECIAL, "java/lang/Object", "<init>", "()V", false);
        m.visitInsn(RETURN); m.visitMaxs(0, 0); m.visitEnd();
        Target target = new Target(); Resource r = setup(target);
        Lease lease = Hooks.ledger.acquire("helper", List.of(r));
        load(source).getConstructor(Target.class).newInstance(target);
        assertEquals(State.LOST, Hooks.ledger.receipt(lease).state());
        assertNotNull(Hooks.ledger.acquire("next", List.of(r)));
    }
    @Test void failingStoreRunsCompletionBeforeOriginalCatchAndReentrantAcquisition() throws Exception {
        ClassWriter source = new ClassWriter(ClassWriter.COMPUTE_FRAMES);
        source.visit(V21, ACC_PUBLIC, "independent/CaughtStore", null, "java/lang/Object", null);
        var m = source.visitMethod(ACC_PUBLIC | ACC_STATIC, "write", "([ILjava/lang/Runnable;)V", null, null);
        m.visitCode(); Label start = new Label(), end = new Label(), handler = new Label(), done = new Label();
        m.visitTryCatchBlock(start, end, handler, "java/lang/ArrayIndexOutOfBoundsException");
        m.visitLabel(start); m.visitVarInsn(ALOAD, 0); m.visitInsn(ICONST_1); m.visitInsn(ICONST_0); m.visitInsn(IASTORE);
        m.visitLabel(end); m.visitJumpInsn(GOTO, done);
        m.visitLabel(handler); m.visitInsn(POP); m.visitVarInsn(ALOAD, 1);
        m.visitMethodInsn(INVOKEINTERFACE, "java/lang/Runnable", "run", "()V", true);
        m.visitLabel(done); m.visitInsn(RETURN); m.visitMaxs(0, 0); m.visitEnd();
        int[] array = {0}; Resource r = setup(array);
        Lease old = Hooks.ledger.acquire("old", List.of(r));
        boolean[] called = {false};
        Runnable callback = () -> {
            called[0] = true;
            assertEquals(State.LOST, Hooks.ledger.receipt(old).state());
        };
        load(source).getMethod("write", int[].class, Runnable.class).invoke(null, array, callback);
        assertTrue(called[0]);
        // The original catch swallowed the store exception and the entire method
        // returned. There can be no legitimate operation left in flight now.
        Lease fresh = Hooks.ledger.acquire("next", List.of(r));
        assertTrue(Hooks.ledger.validate(Hooks.ledger.receipt(fresh)));
    }
    public static class StaticBase { public static int shared; }
    public static class StaticChild extends StaticBase { public static String shared; }
    @Test void staticResolutionUsesDescriptorRatherThanHiddenSameNameField() throws Exception {
        ClassWriter source = new ClassWriter(ClassWriter.COMPUTE_FRAMES);
        source.visit(V21, ACC_PUBLIC, "independent/StaticDescriptor", null, "java/lang/Object", null);
        var m = source.visitMethod(ACC_PUBLIC | ACC_STATIC, "write", "()V", null, null);
        m.visitCode(); m.visitInsn(ICONST_0);
        m.visitFieldInsn(PUTSTATIC, Type.getInternalName(StaticChild.class), "shared", "I");
        m.visitInsn(RETURN); m.visitMaxs(0, 0); m.visitEnd();
        Resource r = setup(StaticBase.class);
        Lease lease = Hooks.ledger.acquire("helper", List.of(r));
        load(source).getMethod("write").invoke(null);
        assertEquals(State.LOST, Hooks.ledger.receipt(lease).state());
        assertNotNull(Hooks.ledger.acquire("next", List.of(r)));
    }
    @Test void initiallyUnboundMutationBlocksBindingAndAcquisitionUntilCompletion() {
        Object target = new Object(); Resource r = setup(new Object());
        CustodyLedger.Write token = Hooks.boundary.before(target, null, "unbound");
        Hooks.boundary.bind(target, List.of(r));
        assertThrows(IllegalStateException.class, () -> Hooks.ledger.acquire("helper", List.of(r)));
        token.close();
        assertNotNull(Hooks.ledger.acquire("helper", List.of(r)));
    }
}
