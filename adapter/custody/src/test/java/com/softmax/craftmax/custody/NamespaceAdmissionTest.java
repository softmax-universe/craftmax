package com.softmax.craftmax.custody;

import java.util.*;
import org.junit.jupiter.api.*;
import org.objectweb.asm.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.objectweb.asm.Opcodes.*;

/** Foreign namespaces must not impersonate monitor/JDK/ASM trust. */
class NamespaceAdmissionTest {
    private Object previous;
    @BeforeEach void preserveBoundary() throws Exception {
        var f = BoundaryHooks.class.getDeclaredField("boundary"); f.setAccessible(true); previous = f.get(null); f.set(null,null);
    }
    @AfterEach void restoreBoundary() throws Exception {
        var f = BoundaryHooks.class.getDeclaredField("boundary"); f.setAccessible(true); f.set(null,previous);
    }
    static final class Foreign extends ClassLoader {
        Foreign() { super(NamespaceAdmissionTest.class.getClassLoader()); }
        Class<?> writer(String name) throws Exception {
            ClassWriter cw = new ClassWriter(0);
            cw.visit(V21, ACC_PUBLIC, name, null, "java/lang/Object", null);
            MethodVisitor m = cw.visitMethod(ACC_PUBLIC|ACC_STATIC, "replace", "([I)V", null, null);
            m.visitCode(); m.visitVarInsn(ALOAD,0); m.visitInsn(ICONST_0); m.visitInsn(ICONST_1);
            m.visitInsn(IASTORE); m.visitInsn(RETURN); m.visitMaxs(3,1); m.visitEnd(); cw.visitEnd();
            byte[] bytes = cw.toByteArray();
            if (MonitorRuntime.eligible(this,name)) bytes = new StoreTransformer().transform(bytes,this);
            return defineClass(name.replace('/','.'),bytes,0,bytes.length);
        }
    }
    @Test void foreignExcludedNamesStillFenceIdenticalArrayReplacement() throws Exception {
        CustodyLedger ledger = new CustodyLedger(() -> true,32);
        WriteBoundary boundary = new WriteBoundary(ledger,32); BoundaryHooks.install(boundary);
        for (String prefix : List.of("com/softmax/craftmax/custody/", "org/objectweb/asm/", "javax/", "jdk/", "sun/", "com/sun/")) {
            Foreign loader = new Foreign(); String name = prefix+"ForeignArrayWriter";
            int[] storage = {1}; var resource = new CustodyLedger.Resource("namespace",prefix);
            boundary.bind(storage,List.of(resource)); var lease = ledger.acquire("helper",List.of(resource));
            var prior = ledger.receipt(lease); assertTrue(ledger.validate(prior));
            loader.writer(name).getMethod("replace",int[].class).invoke(null,(Object)storage);
            assertEquals(1,storage[0]); assertEquals(CustodyLedger.State.LOST,ledger.receipt(lease).state(),prefix);
            assertFalse(ledger.validate(prior),prefix); ledger.release(lease);
        }
    }
    @Test void actualBootstrapAndPlatformDefinitionsRemainSeparateCoverage() {
        assertFalse(MonitorRuntime.eligible(null,"java/util/ArrayList"));
        assertFalse(MonitorRuntime.eligible(ClassLoader.getPlatformClassLoader(),"javax/sql/DataSource"));
        assertFalse(MonitorRuntime.eligible(getClass().getClassLoader(),null));
        assertTrue(MonitorRuntime.eligible(new Foreign(),"java/ImpersonatedWriter"));
        assertFalse(MonitorRuntime.status().qualified());
    }
    @Test void jdkTrampolineExemptionCannotBeBorrowedByForeignOrUrlLoaders() throws Exception {
        Class<?> unsafeType = Class.forName("sun.misc.Unsafe");
        var f = unsafeType.getDeclaredField("theUnsafe"); f.setAccessible(true);
        // The policy only examines loader identity, so no constructor or
        // protected JDK reflection method needs opening to the test module.
        ClassLoader actual = (ClassLoader) unsafeType.getMethod("allocateInstance",Class.class)
            .invoke(f.get(null),Class.forName("sun.reflect.misc.MethodUtil",false,null));
        assertFalse(MonitorRuntime.eligible(actual,"sun/reflect/misc/Trampoline"));
        assertTrue(MonitorRuntime.eligible(actual,"com/example/NotTheTrampoline"));
        assertTrue(MonitorRuntime.eligible(new Foreign(),"sun/reflect/misc/Trampoline"));
        try (var url = new java.net.URLClassLoader(new java.net.URL[0])) {
            assertTrue(MonitorRuntime.eligible(url,"sun/reflect/misc/Trampoline"));
        }
    }
}
